#import "MizarCameraPolicy.h"
#import <ImageIO/ImageIO.h>
#include <CoreFoundation/CoreFoundation.h>
#include <math.h>
#include <fcntl.h>
#include <unistd.h>
#include <sys/stat.h>
#include <errno.h>

static BOOL MizarCameraID(id value) { return [value isKindOfClass:NSString.class] && [value length] > 0 && [value length] <= 160 && [value rangeOfString:@"^[A-Za-z0-9._:-]+$" options:NSRegularExpressionSearch].location != NSNotFound; }
NSArray<NSString *> *MizarCameraActions(void) { return @[@"startCameraPreview", @"stopCameraPreview", @"takeCameraPhoto", @"getCameraControls", @"switchCameraPreview", @"setCameraZoom", @"setCameraFlash", @"focusCamera", @"startCameraRecording", @"stopCameraRecording", @"sampleCameraFrame"]; }
static BOOL CameraNumber(id value, double minimum, double maximum, BOOL integer) { return [value isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)value) != CFBooleanGetTypeID() && isfinite([value doubleValue]) && [value doubleValue] >= minimum && [value doubleValue] <= maximum && (!integer || [value doubleValue] == floor([value doubleValue])); }
BOOL MizarCameraArgumentsValid(NSString *action, id args) {
  if (![args isKindOfClass:NSDictionary.class] || !MizarCameraID(args[@"viewId"]) || (![action isEqual:@"getCameraControls"] && !MizarCameraID(args[@"sessionId"])) || (args[@"sessionId"] && !MizarCameraID(args[@"sessionId"]))) return NO;
  NSArray *keys;
  if ([action isEqual:@"startCameraPreview"]) {
    keys = @[@"viewId", @"sessionId", @"devicePosition", @"timeout"];
    if (![@[@"back", @"front"] containsObject:args[@"devicePosition"]]) return NO;
  } else if ([action isEqual:@"takeCameraPhoto"]) {
    keys = @[@"viewId", @"sessionId", @"requestId", @"timeout"];
    if (!MizarCameraID(args[@"requestId"])) return NO;
  } else if ([action isEqual:@"stopCameraPreview"]) keys = @[@"viewId", @"sessionId"];
  else if ([MizarCameraActions() containsObject:action]) {
    if (!MizarCameraID(args[@"requestId"])) return NO;
    NSMutableArray *allowed = [@[@"viewId", @"sessionId", @"requestId", @"timeout"] mutableCopy];
    if ([action isEqual:@"switchCameraPreview"]) { [allowed addObject:@"devicePosition"]; if (![@[@"back", @"front"] containsObject:args[@"devicePosition"]]) return NO; }
    if ([action isEqual:@"setCameraZoom"]) { [allowed addObject:@"zoom"]; if (!CameraNumber(args[@"zoom"], 0.01, 1000, NO)) return NO; }
    if ([action isEqual:@"setCameraFlash"]) { [allowed addObject:@"mode"]; if (![@[@"off", @"on", @"auto", @"torch"] containsObject:args[@"mode"]]) return NO; }
    if ([action isEqual:@"focusCamera"]) { [allowed addObjectsFromArray:@[@"x", @"y"]]; if (!CameraNumber(args[@"x"], 0, 1, NO) || !CameraNumber(args[@"y"], 0, 1, NO)) return NO; }
    if ([action isEqual:@"startCameraRecording"]) { [allowed addObject:@"maxDuration"]; if (!CameraNumber(args[@"maxDuration"], 3, 60, YES)) return NO; }
    if ([action isEqual:@"sampleCameraFrame"]) { [allowed addObjectsFromArray:@[@"maxWidth", @"maxHeight", @"quality"]]; if (!CameraNumber(args[@"maxWidth"], 16, 1024, YES) || !CameraNumber(args[@"maxHeight"], 16, 1024, YES) || !CameraNumber(args[@"quality"], 1, 100, YES)) return NO; }
    keys = allowed;
  } else return NO;
  for (id key in args) if (![keys containsObject:key]) return NO;
  if (![action isEqual:@"stopCameraPreview"]) {
    id timeout = args[@"timeout"];
    if (![timeout isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)timeout) == CFBooleanGetTypeID() || !isfinite([timeout doubleValue]) || [timeout doubleValue] != floor([timeout doubleValue]) || [timeout doubleValue] < 1 || [timeout doubleValue] > 600000) return NO;
  }
  return YES;
}
@implementation MizarCameraLifecycle
- (BOOL)canBeginStop { return self.closing && !self.authorizationPending && !self.sessionPending && !self.photoDelegatePending && !self.ioPending && !self.recordDelegatePending && !self.recordIOPending && !self.sessionStopped; }
- (BOOL)canFinishStop { return self.closing && self.sessionStopped && !self.authorizationPending && !self.sessionPending && !self.photoDelegatePending && !self.ioPending && !self.recordDelegatePending && !self.recordIOPending; }
@end

@implementation MizarCameraPhotoFile
+ (NSDictionary *)writeJPEG:(NSData *)data directory:(NSURL *)directory cancelled:(BOOL (^)(void))cancelled {
  return [self writeJPEG:data directory:directory cancelled:cancelled filesystem:(id<MizarCaptureCleanupFilesystem>)NSFileManager.defaultManager];
}
+ (NSDictionary *)writeJPEG:(NSData *)data directory:(NSURL *)directory cancelled:(BOOL (^)(void))cancelled filesystem:(id<MizarCaptureCleanupFilesystem>)filesystem {
  return [self writeJPEG:data directory:directory identifier:NSUUID.UUID.UUIDString cancelled:cancelled filesystem:filesystem];
}
+ (NSDictionary *)writeJPEG:(NSData *)data directory:(NSURL *)directory identifier:(NSString *)identifier cancelled:(BOOL (^)(void))cancelled {
  return [self writeJPEG:data directory:directory identifier:identifier cancelled:cancelled filesystem:(id<MizarCaptureCleanupFilesystem>)NSFileManager.defaultManager];
}
+ (NSDictionary *)writeJPEG:(NSData *)data directory:(NSURL *)directory identifier:(NSString *)identifier cancelled:(BOOL (^)(void))cancelled filesystem:(id<MizarCaptureCleanupFilesystem>)filesystem {
  const uint64_t limit = 50ULL * 1024 * 1024;
  if (![data isKindOfClass:NSData.class] || data.length < 4 || data.length > limit || !directory.isFileURL) return @{@"error":@"MEDIA_ERROR"};
  const unsigned char *bytes = data.bytes;
  if (bytes[0] != 0xff || bytes[1] != 0xd8 || bytes[data.length - 2] != 0xff || bytes[data.length - 1] != 0xd9) return @{@"error":@"MEDIA_ERROR"};
  if (cancelled()) return @{@"error":@"CANCELLED"};
  // Inspect the system's encoded photo without allocating decoded full pixels.
  CGImageSourceRef source = CGImageSourceCreateWithData((__bridge CFDataRef)data, (__bridge CFDictionaryRef)@{(id)kCGImageSourceShouldCache:@NO});
  CFStringRef type = source ? CGImageSourceGetType(source) : NULL;
  BOOL isJPEG = type && CFEqual(type, CFSTR("public.jpeg")) && CGImageSourceGetCount(source) == 1;
  NSDictionary *properties = source ? CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex(source, 0, NULL)) : nil;
  NSNumber *width = properties[(id)kCGImagePropertyPixelWidth], *height = properties[(id)kCGImagePropertyPixelHeight];
  BOOL numbers = [width isKindOfClass:NSNumber.class] && [height isKindOfClass:NSNumber.class];
  uint64_t w = numbers ? width.unsignedLongLongValue : 0, h = numbers ? height.unsignedLongLongValue : 0;
  // Encoded JPEG pixels can be stored sideways. Public dimensions describe
  // the actual EXIF-oriented image, not the requested camera viewport.
  NSNumber *orientation = properties[(id)kCGImagePropertyOrientation];
  NSInteger direction = [orientation isKindOfClass:NSNumber.class] ? orientation.integerValue : 1;
  NSNumber *displayWidth = direction >= 5 && direction <= 8 ? height : width;
  NSNumber *displayHeight = direction >= 5 && direction <= 8 ? width : height;
  if (source) CFRelease(source);
  if (!isJPEG || !numbers || w == 0 || h == 0 || w > 8192 || h > 8192 || w * h > 24000000) return @{@"error":@"MEDIA_ERROR"};
  NSString *resource = [[NSUUID alloc] initWithUUIDString:identifier].UUIDString;
  if (!resource) return @{@"error":@"MEDIA_ERROR"};
  NSURL *destination = [directory URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-camera-%@.jpg", resource]];
  int fd = open(destination.fileSystemRepresentation, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0600);
  if (fd < 0) return @{@"error":@"MEDIA_ERROR"};
  BOOL valid = YES; NSUInteger offset = 0;
  while (offset < data.length) {
    if (cancelled()) { valid = NO; break; }
    size_t count = MIN((NSUInteger)(64 * 1024), data.length - offset);
    ssize_t written = write(fd, bytes + offset, count);
    if (written < 0 && errno == EINTR) continue;
    if (written <= 0) { valid = NO; break; }
    offset += (NSUInteger)written;
  }
  struct stat status;
  if (valid && (fstat(fd, &status) != 0 || !S_ISREG(status.st_mode) || (uint64_t)status.st_size != data.length || fsync(fd) != 0)) valid = NO;
  if (close(fd) != 0) valid = NO;
  BOOL wasCancelled = cancelled();
  if (valid && !wasCancelled) return @{@"ownedURL":destination, @"size":@(data.length), @"width":displayWidth, @"height":displayHeight};
  NSMutableDictionary *result = [@{@"error":wasCancelled ? @"CANCELLED" : @"MEDIA_ERROR"} mutableCopy];
  NSArray *retained = [MizarCaptureVideo cleanupFiles:@[destination] filesystem:filesystem];
  if (retained.count) result[@"cleanupURLs"] = retained;
  return result;
}
@end
