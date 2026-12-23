#import <Foundation/Foundation.h>

// Only Debug accepts a file copied into this app's own cache by the CLI.
// Release contains neither the filename protocol nor the file reader.
#if DEBUG
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#include <errno.h>
#import <CommonCrypto/CommonDigest.h>

static const NSUInteger MizarDevelopmentBundleMaximum = 64 * 1024 * 1024;
static const char *MizarDevelopmentCacheName = "confirmed.bundle";
static inline NSString *MizarDevelopmentHash(NSData *data) {
  unsigned char hash[CC_SHA256_DIGEST_LENGTH]; CC_SHA256(data.bytes, (CC_LONG)data.length, hash);
  NSMutableString *result = [NSMutableString new];
  for (NSUInteger i = 0; i < sizeof(hash); i++) [result appendFormat:@"%02x", hash[i]];
  return result;
}
static inline BOOL MizarDevelopmentOrdinary(const struct stat *value) {
  return S_ISREG(value->st_mode) && value->st_nlink == 1 && value->st_uid == getuid();
}
static inline BOOL MizarDevelopmentReadExactly(int file, void *bytes, NSUInteger length) {
  NSUInteger offset = 0;
  while (offset < length) {
    ssize_t count = read(file, (uint8_t *)bytes + offset, length - offset);
    if (count < 0 && errno == EINTR) continue;
    if (count <= 0) return NO;
    offset += (NSUInteger)count;
  }
  return YES;
}
static inline BOOL MizarDevelopmentWriteExactly(int file, NSData *data) {
  NSUInteger offset = 0;
  while (offset < data.length) {
    ssize_t count = write(file, (const uint8_t *)data.bytes + offset, data.length - offset);
    if (count < 0 && errno == EINTR) continue;
    if (count <= 0) return NO;
    offset += (NSUInteger)count;
  }
  return YES;
}
static inline int MizarDevelopmentOpenCache(NSString *directory) {
  if (![directory isKindOfClass:NSString.class] || !directory.length) return -1;
  int folder = open(directory.fileSystemRepresentation, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
  struct stat value;
  if (folder >= 0 && (fstat(folder, &value) != 0 || !S_ISDIR(value.st_mode) || value.st_uid != getuid())) { close(folder); return -1; }
  return folder;
}
// A single atomic envelope keeps identity, digest and payload in the same
// generation. No server address, connection token or app data is persisted.
static inline NSData *MizarReadConfirmedDevelopmentBundle(NSString *directory, NSDictionary *identity, NSString *profile) {
  if (!identity || !profile) return nil;
  int folder = MizarDevelopmentOpenCache(directory); if (folder < 0) return nil;
  int file = openat(folder, MizarDevelopmentCacheName, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC);
  close(folder); if (file < 0) return nil;
  struct stat before = {0}, after = {0}; uint8_t header[4];
  BOOL valid = fstat(file, &before) == 0 && MizarDevelopmentOrdinary(&before) && before.st_size > 4
    && before.st_size <= (off_t)(MizarDevelopmentBundleMaximum + 4100) && MizarDevelopmentReadExactly(file, header, sizeof(header));
  NSUInteger length = valid ? ((NSUInteger)header[0] << 24 | (NSUInteger)header[1] << 16 | (NSUInteger)header[2] << 8 | header[3]) : 0;
  valid = valid && length > 0 && length <= 4096 && before.st_size > (off_t)(length + 4);
  NSMutableData *metadata = valid ? [NSMutableData dataWithLength:length] : nil;
  valid = valid && MizarDevelopmentReadExactly(file, metadata.mutableBytes, length);
  id record = valid ? [NSJSONSerialization JSONObjectWithData:metadata options:0 error:nil] : nil;
  NSUInteger size = valid ? (NSUInteger)before.st_size - length - 4 : 0;
  valid = valid && [record isKindOfClass:NSDictionary.class] && [record[@"schema"] isEqual:@1]
    && [record[@"identity"] isEqual:identity] && [record[@"profile"] isEqual:profile]
    && [record[@"size"] isEqual:@(size)] && size > 0 && size <= MizarDevelopmentBundleMaximum;
  NSMutableData *data = valid ? [NSMutableData dataWithLength:size] : nil;
  valid = valid && MizarDevelopmentReadExactly(file, data.mutableBytes, size) && fstat(file, &after) == 0
    && MizarDevelopmentOrdinary(&after) && before.st_ino == after.st_ino && before.st_dev == after.st_dev
    && before.st_size == after.st_size && before.st_mtimespec.tv_sec == after.st_mtimespec.tv_sec
    && before.st_mtimespec.tv_nsec == after.st_mtimespec.tv_nsec && [record[@"sha256"] isEqual:MizarDevelopmentHash(data)];
  close(file); return valid ? data : nil;
}
static inline BOOL MizarWriteConfirmedDevelopmentBundle(NSString *directory, NSDictionary *identity, NSString *profile, NSData *data) {
  if (!identity || !profile || !data.length || data.length > MizarDevelopmentBundleMaximum) return NO;
  NSDictionary *record = @{@"schema":@1, @"identity":identity, @"profile":profile, @"size":@(data.length), @"sha256":MizarDevelopmentHash(data)};
  NSData *metadata = [NSJSONSerialization dataWithJSONObject:record options:0 error:nil];
  if (!metadata.length || metadata.length > 4096) return NO;
  int folder = MizarDevelopmentOpenCache(directory); if (folder < 0) return NO;
  struct stat previous;
  if (fstatat(folder, MizarDevelopmentCacheName, &previous, AT_SYMLINK_NOFOLLOW) == 0 ? !MizarDevelopmentOrdinary(&previous) : errno != ENOENT) { close(folder); return NO; }
  NSString *name = [@"pending-" stringByAppendingString:NSUUID.UUID.UUIDString.lowercaseString];
  int file = openat(folder, name.UTF8String, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, S_IRUSR | S_IWUSR);
  if (file < 0) { close(folder); return NO; }
  NSUInteger length = metadata.length;
  uint8_t header[4] = {(uint8_t)(length >> 24), (uint8_t)(length >> 16), (uint8_t)(length >> 8), (uint8_t)length};
  BOOL success = MizarDevelopmentWriteExactly(file, [NSData dataWithBytes:header length:4])
    && MizarDevelopmentWriteExactly(file, metadata) && MizarDevelopmentWriteExactly(file, data) && fsync(file) == 0;
  if (close(file) != 0) success = NO;
  if (success && (fstatat(folder, MizarDevelopmentCacheName, &previous, AT_SYMLINK_NOFOLLOW) == 0 ? !MizarDevelopmentOrdinary(&previous) : errno != ENOENT)) success = NO;
  if (success) success = renameat(folder, name.UTF8String, folder, MizarDevelopmentCacheName) == 0;
  if (!success) unlinkat(folder, name.UTF8String, 0);
  else fsync(folder);
  close(folder); return success;
}
static inline void MizarDiscardConfirmedDevelopmentBundle(NSString *directory, NSDictionary *identity, NSString *profile, NSData *expected) {
  int folder = MizarDevelopmentOpenCache(directory); if (folder < 0) return;
  struct stat before, after;
  if (fstatat(folder, MizarDevelopmentCacheName, &before, AT_SYMLINK_NOFOLLOW) == 0 && MizarDevelopmentOrdinary(&before)
      && [MizarReadConfirmedDevelopmentBundle(directory, identity, profile) isEqualToData:expected]
      && fstatat(folder, MizarDevelopmentCacheName, &after, AT_SYMLINK_NOFOLLOW) == 0 && MizarDevelopmentOrdinary(&after)
      && before.st_dev == after.st_dev && before.st_ino == after.st_ino && before.st_size == after.st_size
      && before.st_mtimespec.tv_sec == after.st_mtimespec.tv_sec && before.st_mtimespec.tv_nsec == after.st_mtimespec.tv_nsec)
    unlinkat(folder, MizarDevelopmentCacheName, 0);
  close(folder);
}

static inline BOOL MizarDevelopmentBundleNameValid(NSString *name) {
  if (![name isKindOfClass:NSString.class] || name.length != 58) return NO;
  return [name rangeOfString:@"^mizar-cli-[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}\\.lynx\\.bundle$"
                    options:NSRegularExpressionSearch].location != NSNotFound;
}

static inline NSData *MizarReadDevelopmentBundle(NSString *directory, NSString *name) {
  if (!MizarDevelopmentBundleNameValid(name) || ![directory isKindOfClass:NSString.class]) return nil;
  int folder = open(directory.fileSystemRepresentation, O_RDONLY | O_DIRECTORY | O_NOFOLLOW);
  if (folder < 0) return nil;
  int file = openat(folder, name.fileSystemRepresentation, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
  if (file < 0) { close(folder); return nil; }
  struct stat original, current;
  BOOL valid = fstat(file, &original) == 0 && S_ISREG(original.st_mode)
    && original.st_size > 0 && original.st_size <= (off_t)MizarDevelopmentBundleMaximum;
  NSMutableData *bytes = valid ? [NSMutableData dataWithLength:(NSUInteger)original.st_size] : nil;
  NSUInteger count = 0;
  while (valid && count < bytes.length) {
    ssize_t amount = read(file, (char *)bytes.mutableBytes + count, bytes.length - count);
    if (amount < 0 && errno == EINTR) continue;
    if (amount <= 0) { valid = NO; break; }
    count += (NSUInteger)amount;
  }
  valid = valid && count == bytes.length && fstat(file, &current) == 0
    && current.st_dev == original.st_dev && current.st_ino == original.st_ino
    && current.st_size == original.st_size;
  close(file);
  // Consume only the exact file opened above, never a replacement/symlink.
  // No directory removal, stale-session scan or business-data cleanup.
  if (valid && fstatat(folder, name.fileSystemRepresentation, &current, AT_SYMLINK_NOFOLLOW) == 0
      && S_ISREG(current.st_mode) && current.st_dev == original.st_dev && current.st_ino == original.st_ino)
    unlinkat(folder, name.fileSystemRepresentation, 0);
  close(folder);
  return valid ? [bytes copy] : nil;
}
#endif
