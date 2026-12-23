// Camera media adoption complements the AVFoundation flow in the existing
// Mizar mizar-camera implementation. Mizar uses UIKit's picker UI and adds
// bounded, request-owned streaming adoption instead of returning its raw path.
#import "MizarCaptureVideo.h"
#include <errno.h>
#include <fcntl.h>
#include <math.h>
#include <stdint.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

static const uint64_t MizarCameraVideoByteLimit = 50ULL * 1024 * 1024;
BOOL MizarCaptureCanFinalize(BOOL terminal, BOOL completed, BOOL authorizationPending, BOOL workPending, BOOL presentationPending, BOOL uiClosed) {
  return terminal && !completed && !authorizationPending && !workPending && !presentationPending && uiClosed;
}
BOOL MizarRemoveOwnedFile(NSURL *url, id<MizarCaptureCleanupFilesystem> filesystem) {
  if (![url isKindOfClass:NSURL.class] || !url.isFileURL || !filesystem) return NO;
  @try {
    NSError *error = nil;
    if ([filesystem removeItemAtURL:url error:&error]) return YES;
    return [error.domain isEqual:NSCocoaErrorDomain] && (error.code == NSFileNoSuchFileError || error.code == NSFileReadNoSuchFileError);
  } @catch (NSException *exception) { return NO; }
}
@implementation MizarCaptureCleanup
+ (NSMutableSet<id<MizarCaptureCleanupOwner>> *)owners {
  // Process-lifetime retention only. This is the actual runtime-owner ledger,
  // not persisted cache recovery; restart/crash residual budgeting is separate.
  static NSMutableSet *owners; static dispatch_once_t once;
  dispatch_once(&once, ^{ owners = [NSMutableSet new]; }); return owners;
}
+ (void)updateOwner:(id<MizarCaptureCleanupOwner>)owner {
  if (!owner) return;
  MizarCaptureCleanupUsage usage = [owner captureCleanupUsage];
  @synchronized(self) { if (usage.count) [[self owners] addObject:owner]; else [[self owners] removeObject:owner]; }
}
+ (NSArray<id<MizarCaptureCleanupOwner>> *)snapshot {
  @synchronized(self) { return [self owners].allObjects; }
}
+ (void)retryOwnersExcept:(id<MizarCaptureCleanupOwner>)owner {
  for (id<MizarCaptureCleanupOwner> pending in [self snapshot]) if (pending != owner) {
    @try { [pending retryCaptureCleanup]; [self updateOwner:pending]; }
    @catch (NSException *exception) { /* A failed retry keeps its actual owner and ledger. */ }
  }
}
+ (MizarCaptureCleanupUsage)usageExcept:(id<MizarCaptureCleanupOwner>)owner {
  MizarCaptureCleanupUsage total = {0, 0};
  for (id<MizarCaptureCleanupOwner> pending in [self snapshot]) if (pending != owner) {
    MizarCaptureCleanupUsage usage = [pending captureCleanupUsage];
    total.count = usage.count > NSUIntegerMax - total.count ? NSUIntegerMax : total.count + usage.count;
    total.bytes = usage.bytes > UINT64_MAX - total.bytes ? UINT64_MAX : total.bytes + usage.bytes;
  }
  return total;
}
+ (BOOL)canReserveBytes:(uint64_t)bytes ownedCount:(NSUInteger)count ownedBytes:(uint64_t)owned exceptOwner:(id<MizarCaptureCleanupOwner>)owner {
  const uint64_t limit = 256ULL * 1024 * 1024;
  MizarCaptureCleanupUsage pending = [self usageExcept:owner];
  return count < 128 && pending.count < 128 - count && owned <= limit && pending.bytes <= limit - owned && bytes <= limit - owned - pending.bytes;
}
@end
static NSDictionary *MizarCaptureVideoFailure(NSString *code) {
  return @{@"error":@{@"code":code, @"message":[code isEqual:@"CANCELLED"] ? @"Video adoption was cancelled." : [code isEqual:@"RESOURCE_EXHAUSTED"] ? @"Camera video exceeds its byte budget." : @"Camera video could not be retained safely."}};
}
static uint32_t MizarCaptureVideoU32(const unsigned char *bytes) {
  return ((uint32_t)bytes[0] << 24) | ((uint32_t)bytes[1] << 16) | ((uint32_t)bytes[2] << 8) | bytes[3];
}
static uint64_t MizarCaptureVideoU64(const unsigned char *bytes) {
  return ((uint64_t)MizarCaptureVideoU32(bytes) << 32) | MizarCaptureVideoU32(bytes + 4);
}
// Camera MOV/MP4 files may start with a small free/wide atom. Inspect only a
// bounded header, never trust the extension supplied by the system callback.
static NSString *MizarCaptureVideoContainer(const unsigned char *bytes, size_t length, uint64_t fileSize) {
  size_t offset = 0;
  for (NSUInteger atom = 0; atom < 16 && length - offset >= 8; atom++) {
    uint64_t size = MizarCaptureVideoU32(bytes + offset); size_t header = 8;
    if (size == 1) { if (length - offset < 16) return nil; size = MizarCaptureVideoU64(bytes + offset + 8); header = 16; }
    if (!size || size < header || size > fileSize - offset || size > length - offset) return nil;
    const unsigned char *type = bytes + offset + 4;
    if (!memcmp(type, "ftyp", 4)) {
      if (size < header + 8 || (size - header - 8) % 4) return nil;
      BOOL quickTime = NO, mp4 = NO;
      for (size_t brand = offset + header; brand + 4 <= offset + size; brand += 4) {
        if (brand == offset + header + 4) continue; // minor version, not a brand
        const unsigned char *value = bytes + brand;
        if (!memcmp(value, "qt  ", 4)) quickTime = YES;
        if (!memcmp(value, "isom", 4) || !memcmp(value, "iso2", 4) || !memcmp(value, "mp41", 4) || !memcmp(value, "mp42", 4) || !memcmp(value, "avc1", 4) || !memcmp(value, "M4V ", 4)) mp4 = YES;
      }
      return quickTime ? @"mov" : mp4 ? @"mp4" : nil;
    }
    if (memcmp(type, "free", 4) && memcmp(type, "wide", 4) && memcmp(type, "skip", 4)) return nil;
    offset += (size_t)size;
  }
  return nil;
}

@implementation MizarCaptureVideo
+ (NSDictionary *)inspectOwnedContainer:(NSURL *)url {
  if (!url.isFileURL) return nil;
  int input = open(url.fileSystemRepresentation, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
  if (input < 0) return nil;
  struct stat attributes; unsigned char header[4096]; ssize_t count;
  BOOL regular = fstat(input, &attributes) == 0 && S_ISREG(attributes.st_mode) && attributes.st_size > 0;
  if (regular && (uint64_t)attributes.st_size > 50ULL * 1024 * 1024) { close(input); return @{@"error":@"RESOURCE_EXHAUSTED"}; }
  do { count = regular ? read(input, header, sizeof(header)) : -1; } while (count < 0 && errno == EINTR);
  close(input);
  NSString *container = count > 0 ? MizarCaptureVideoContainer(header, (size_t)count, (uint64_t)attributes.st_size) : nil;
  return container ? @{@"size":@((uint64_t)attributes.st_size), @"mimeType":[container isEqual:@"mov"] ? @"video/quicktime" : @"video/mp4"} : nil;
}
+ (NSArray<NSURL *> *)cleanupFiles:(NSArray<NSURL *> *)urls filesystem:(id<MizarCaptureCleanupFilesystem>)filesystem {
  NSMutableArray *retained = [NSMutableArray new];
  for (NSURL *url in urls) if (![retained containsObject:url] && !MizarRemoveOwnedFile(url, filesystem)) [retained addObject:url];
  return retained;
}
+ (NSDictionary *)metadataDuration:(double)duration width:(double)width height:(double)height maximum:(double)maximum hasVideo:(BOOL)video hasAudio:(BOOL)audio {
  if (!video || !audio || !isfinite(duration) || duration <= 0 || !isfinite(maximum) || maximum != floor(maximum) || maximum < 3 || maximum > 60 || duration > maximum + 1 || !isfinite(width) || !isfinite(height) || width < 1 || height < 1 || width > 8192 || height > 8192) return MizarCaptureVideoFailure(@"MEDIA_ERROR");
  double pixelsWide = round(width), pixelsHigh = round(height);
  if (fabs(width - pixelsWide) > 0.001 || fabs(height - pixelsHigh) > 0.001 || pixelsWide * pixelsHigh > 24000000) return MizarCaptureVideoFailure(@"MEDIA_ERROR");
  return @{@"data":@{@"duration":@(duration), @"width":@((NSInteger)pixelsWide), @"height":@((NSInteger)pixelsHigh)}};
}
+ (NSDictionary *)copySource:(NSURL *)source intoDirectory:(NSURL *)directory cancelled:(BOOL (^)(void))cancelled {
  return [self copySource:source intoDirectory:directory cancelled:cancelled cleanupFilesystem:(id<MizarCaptureCleanupFilesystem>)NSFileManager.defaultManager];
}
+ (NSDictionary *)copySource:(NSURL *)source intoDirectory:(NSURL *)directory cancelled:(BOOL (^)(void))cancelled cleanupFilesystem:(id<MizarCaptureCleanupFilesystem>)filesystem {
  return [self copySource:source intoDirectory:directory identifier:NSUUID.UUID.UUIDString cancelled:cancelled cleanupFilesystem:filesystem];
}
+ (NSDictionary *)copySource:(NSURL *)source intoDirectory:(NSURL *)directory identifier:(NSString *)identifier cancelled:(BOOL (^)(void))cancelled {
  return [self copySource:source intoDirectory:directory identifier:identifier cancelled:cancelled cleanupFilesystem:(id<MizarCaptureCleanupFilesystem>)NSFileManager.defaultManager];
}
+ (NSDictionary *)copySource:(NSURL *)source intoDirectory:(NSURL *)directory identifier:(NSString *)resource cancelled:(BOOL (^)(void))cancelled cleanupFilesystem:(id<MizarCaptureCleanupFilesystem>)filesystem {
  return [self copySource:source intoDirectory:directory identifier:resource maximum:MizarCameraVideoByteLimit cancelled:cancelled cleanupFilesystem:filesystem];
}
+ (NSDictionary *)copySource:(NSURL *)source intoDirectory:(NSURL *)directory identifier:(NSString *)resource maximum:(uint64_t)maximum cancelled:(BOOL (^)(void))cancelled cleanupFilesystem:(id<MizarCaptureCleanupFilesystem>)filesystem {
  if (!maximum || maximum>100ULL*1024*1024) return @{@"error":@{@"code":@"INVALID_ARGUMENT", @"message":@"Invalid video budget."}};
  int input = -1, output = -1; BOOL createdTemp = NO, promoted = NO;
  NSURL *temporary = nil, *destination = nil; NSString *failure = nil, *extension = nil, *identifier = nil;
  @try {
    if (![source isKindOfClass:NSURL.class] || !source.isFileURL || ![directory isKindOfClass:NSURL.class] || !directory.isFileURL || !cancelled) return MizarCaptureVideoFailure(@"MEDIA_ERROR");
    if (cancelled()) return MizarCaptureVideoFailure(@"CANCELLED");
    input = open(source.fileSystemRepresentation, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    struct stat before = {0};
    if (input < 0 || fstat(input, &before) != 0 || !S_ISREG(before.st_mode) || before.st_size <= 0) { failure = @"MEDIA_ERROR"; goto cleanup; }
    if ((uint64_t)before.st_size > maximum) { failure = @"RESOURCE_EXHAUSTED"; goto cleanup; }
    unsigned char header[4096]; ssize_t headerLength;
    do { headerLength = pread(input, header, sizeof(header), 0); } while (headerLength < 0 && errno == EINTR);
    extension = headerLength > 0 ? MizarCaptureVideoContainer(header, (size_t)headerLength, (uint64_t)before.st_size) : nil;
    if (!extension) { failure = @"MEDIA_ERROR"; goto cleanup; }
    identifier = [[NSUUID alloc] initWithUUIDString:resource].UUIDString;
    if (!identifier) { failure = @"MEDIA_ERROR"; goto cleanup; }
    temporary = [directory URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-camera-video-%@.partial", identifier]];
    destination = [directory URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-camera-video-%@.%@", identifier, extension]];
    output = open(temporary.fileSystemRepresentation, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0600);
    if (output < 0) { failure = @"MEDIA_ERROR"; goto cleanup; }
    createdTemp = YES;
    uint64_t total = 0; unsigned char buffer[64 * 1024];
    while (YES) {
      if (cancelled()) { failure = @"CANCELLED"; goto cleanup; }
      ssize_t count = read(input, buffer, sizeof(buffer));
      if (count < 0 && errno == EINTR) continue;
      if (count < 0) { failure = @"MEDIA_ERROR"; goto cleanup; }
      if (!count) break;
      if ((uint64_t)count > maximum - total) { failure = @"RESOURCE_EXHAUSTED"; goto cleanup; }
      size_t written = 0;
      while (written < (size_t)count) {
        if (cancelled()) { failure = @"CANCELLED"; goto cleanup; }
        ssize_t part = write(output, buffer + written, (size_t)count - written);
        if (part < 0 && errno == EINTR) continue;
        if (part <= 0) { failure = @"MEDIA_ERROR"; goto cleanup; }
        written += (size_t)part;
      }
      total += (uint64_t)count;
    }
    struct stat after = {0}, copied = {0};
    if (cancelled()) { failure = @"CANCELLED"; goto cleanup; }
    if (fstat(input, &after) || fstat(output, &copied) || after.st_size != before.st_size || after.st_mtimespec.tv_sec != before.st_mtimespec.tv_sec || after.st_mtimespec.tv_nsec != before.st_mtimespec.tv_nsec || total != (uint64_t)before.st_size || copied.st_size != before.st_size) { failure = @"MEDIA_ERROR"; goto cleanup; }
    if (close(output)) { output = -1; failure = @"MEDIA_ERROR"; goto cleanup; } output = -1;
    if (![NSFileManager.defaultManager moveItemAtURL:temporary toURL:destination error:NULL]) { failure = @"MEDIA_ERROR"; goto cleanup; }
    promoted = YES;
    if (cancelled()) { failure = @"CANCELLED"; goto cleanup; }
    close(input); input = -1;
    return @{@"ownedURL":destination, @"size":@(total), @"extension":extension, @"mimeType":[extension isEqual:@"mov"] ? @"video/quicktime" : @"video/mp4"};
  cleanup:
    if (input >= 0) { close(input); input = -1; }
    if (output >= 0) { close(output); output = -1; }
    NSMutableArray *owned = [NSMutableArray new]; if (createdTemp) [owned addObject:temporary]; if (promoted) [owned addObject:destination];
    NSArray *retained = [self cleanupFiles:owned filesystem:filesystem];
    NSMutableDictionary *result = [MizarCaptureVideoFailure(failure ?: @"MEDIA_ERROR") mutableCopy];
    if (retained.count) result[@"cleanupURLs"] = retained;
    return result;
  } @catch (NSException *exception) {
    if (input >= 0) close(input);
    if (output >= 0) close(output);
    NSMutableArray *owned = [NSMutableArray new]; if (createdTemp) [owned addObject:temporary]; if (promoted) [owned addObject:destination];
    NSArray *retained = [self cleanupFiles:owned filesystem:filesystem];
    NSMutableDictionary *result = [MizarCaptureVideoFailure(@"MEDIA_ERROR") mutableCopy];
    if (retained.count) result[@"cleanupURLs"] = retained;
    return result;
  }
}
@end
