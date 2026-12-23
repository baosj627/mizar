// Copyright 2026 Mizar. All rights reserved.
// Vision + bounded image-geometry blocks adapted from the existing
// MizarFaceCaptureEngineView / Mizar mizar-face-capture. Mizar separates
// owned-image detection from camera permission, liveness and identity logic.
#import "MizarFaceDetector.h"
#import <Vision/Vision.h>
#import <ImageIO/ImageIO.h>
#include <CoreFoundation/CoreFoundation.h>
#include <math.h>
#include <fcntl.h>
#include <unistd.h>
#include <sys/stat.h>
#include <errno.h>
static BOOL FaceID(id v, NSUInteger limit) { return [v isKindOfClass:NSString.class] && [v length] > 0 && [v length] <= limit; }
static BOOL FaceInteger(id v, NSInteger a, NSInteger b) { return [v isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)v) != CFBooleanGetTypeID() && isfinite([v doubleValue]) && [v doubleValue] == floor([v doubleValue]) && [v integerValue] >= a && [v integerValue] <= b; }
BOOL MizarFaceArgumentsValid(NSString *action, id args) {
  if (![args isKindOfClass:NSDictionary.class] || !FaceID(args[@"requestId"], 160)) return NO;
  NSArray *keys = [action isEqual:@"cancelFaceDetection"] ? @[@"requestId"] : @[@"requestId", @"fileId", @"maxFaces", @"timeout"];
  for (id key in args) if (![keys containsObject:key]) return NO;
  return [action isEqual:@"cancelFaceDetection"] || ([action isEqual:@"detectFaces"] && FaceID(args[@"fileId"], 256) && FaceInteger(args[@"maxFaces"], 1, 32) && FaceInteger(args[@"timeout"], 1, 600000));
}
NSDictionary *MizarFaceBox(double x, double y, double width, double height) {
  if (!isfinite(x) || !isfinite(y) || !isfinite(width) || !isfinite(height) || x < 0 || y < 0 || width <= 0 || height <= 0 || x + width > 1 || y + height > 1) return nil;
  return @{@"x":@(x), @"y":@(1 - y - height), @"width":@(width), @"height":@(height)};
}
NSDictionary *MizarFacePoint(NSDictionary *box, double x, double y) {
  if (!box || !isfinite(x) || !isfinite(y) || x < 0 || y < 0 || x > 1 || y > 1) return nil;
  return @{@"x":@([box[@"x"] doubleValue] + x * [box[@"width"] doubleValue]), @"y":@([box[@"y"] doubleValue] + (1 - y) * [box[@"height"] doubleValue])};
}
NSNumber *MizarFaceDegrees(id radians) { return [radians isKindOfClass:NSNumber.class] && isfinite([radians doubleValue]) && fabs([radians doubleValue]) <= 2 * M_PI ? @([radians doubleValue] * 180 / M_PI) : nil; }
static NSDictionary *FaceFailure(NSString *code) { return @{@"data":NSNull.null, @"error":@{@"code":code, @"message":@"Face geometry detection could not complete."}}; }
@interface MizarFaceJob : NSObject
@property(nonatomic, copy) NSString *identifier;
@property(nonatomic, copy) NSString *fileId;
@property(nonatomic, strong) id<MizarImageFiles> files;
@property(nonatomic, strong) NSURL *source;
@property(nonatomic, copy) void (^reply)(NSDictionary *);
@property(nonatomic, strong) NSTimer *timer;
@property(atomic, assign) BOOL cancelled;
@property(atomic, strong) VNDetectFaceLandmarksRequest *request;
@end
@implementation MizarFaceJob @end
@interface MizarFaceDetector ()
@property(nonatomic, weak) id<MizarImageFiles> files;
@property(nonatomic, strong) MizarFaceJob *job;
@property(nonatomic, assign) BOOL disposed;
@end
@implementation MizarFaceDetector
- (instancetype)initWithFiles:(id<MizarImageFiles>)files { if ((self = [super init])) self.files = files; return self; }
- (void)cancel:(MizarFaceJob *)job code:(NSString *)code {
  if (!job || job.cancelled) return;
  job.cancelled = YES; [job.request cancel]; [job.timer invalidate]; job.timer = nil;
  void (^reply)(NSDictionary *) = job.reply; job.reply = nil; if (reply) reply(FaceFailure(code));
  // The true Vision job and file lease remain until perform/decoder finally.
}
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply {
  if (!MizarFaceArgumentsValid(action, args)) { reply(FaceFailure(@"INVALID_ARGUMENT")); return; }
  if ([action isEqual:@"cancelFaceDetection"]) { if ([self.job.identifier isEqual:args[@"requestId"]]) [self cancel:self.job code:@"CANCELLED"]; reply(@{@"data":NSNull.null}); return; }
  if (self.disposed) { reply(FaceFailure(@"CANCELLED")); return; }
  if (self.job) { reply(FaceFailure(@"RESOURCE_EXHAUSTED")); return; }
  id<MizarImageFiles> files = self.files; NSURL *source = [files imageAcquireFile:args[@"fileId"]];
  if (!source) { reply(FaceFailure(@"INVALID_ARGUMENT")); return; }
  MizarFaceJob *job = [MizarFaceJob new]; job.identifier = args[@"requestId"]; job.fileId = args[@"fileId"]; job.files = files; job.source = source; job.reply = reply; self.job = job;
  __weak typeof(self) weakSelf = self;
  job.timer = [NSTimer scheduledTimerWithTimeInterval:[args[@"timeout"] doubleValue] / 1000 repeats:NO block:^(NSTimer *timer) { [weakSelf cancel:job code:@"TIMEOUT"]; }];
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSDictionary *result;
    @autoreleasepool { @try { result = [self perform:job maximum:[args[@"maxFaces"] unsignedIntegerValue]]; } @catch (NSException *exception) { result = FaceFailure(@"MEDIA_ERROR"); } }
    dispatch_async(dispatch_get_main_queue(), ^{
      [job.timer invalidate]; job.timer = nil;
      // Release only the exact acquired input, even after cancellation/disposal.
      [job.files imageReleaseFile:job.fileId]; job.files = nil; job.source = nil; job.request = nil;
      if (self.job == job) self.job = nil;
      void (^complete)(NSDictionary *) = job.reply; job.reply = nil;
      if (complete) complete(job.cancelled || self.disposed ? FaceFailure(@"CANCELLED") : result);
    });
  });
}
- (NSDictionary *)perform:(MizarFaceJob *)job maximum:(NSUInteger)maximum {
  int fd = open(job.source.fileSystemRepresentation, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
  if (fd < 0) return FaceFailure(@"MEDIA_ERROR");
  CGImageSourceRef source = NULL; CGImageRef thumbnail = NULL;
  @try {
    struct stat status;
    if (fstat(fd, &status) != 0 || !S_ISREG(status.st_mode) || status.st_size <= 0 || (uint64_t)status.st_size > 50ULL * 1024 * 1024) return FaceFailure(@"RESOURCE_EXHAUSTED");
    NSMutableData *encoded = [NSMutableData dataWithLength:(NSUInteger)status.st_size]; NSUInteger offset = 0;
    while (offset < encoded.length && !job.cancelled) { ssize_t n = read(fd, (unsigned char *)encoded.mutableBytes + offset, MIN((NSUInteger)65536, encoded.length - offset)); if (n < 0 && errno == EINTR) continue; if (n <= 0) return FaceFailure(@"MEDIA_ERROR"); offset += (NSUInteger)n; }
    if (job.cancelled) return FaceFailure(@"CANCELLED");
    source = CGImageSourceCreateWithData((__bridge CFDataRef)encoded, (__bridge CFDictionaryRef)@{(id)kCGImageSourceShouldCache:@NO});
    CFStringRef type = source ? CGImageSourceGetType(source) : NULL;
    if (!type || (!CFEqual(type, CFSTR("public.jpeg")) && !CFEqual(type, CFSTR("public.png"))) || CGImageSourceGetCount(source) != 1) return FaceFailure(@"MEDIA_ERROR");
    NSDictionary *props = CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex(source, 0, NULL));
    NSUInteger width = [props[(id)kCGImagePropertyPixelWidth] unsignedIntegerValue], height = [props[(id)kCGImagePropertyPixelHeight] unsignedIntegerValue];
    NSInteger orientation = [props[(id)kCGImagePropertyOrientation] integerValue];
    if (!width || !height || width > 8192 || height > 8192 || width > 24000000 / height) return FaceFailure(@"RESOURCE_EXHAUSTED");
    if (orientation >= 5 && orientation <= 8) { NSUInteger old = width; width = height; height = old; }
    thumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, (__bridge CFDictionaryRef)@{(id)kCGImageSourceCreateThumbnailFromImageAlways:@YES, (id)kCGImageSourceCreateThumbnailWithTransform:@YES, (id)kCGImageSourceThumbnailMaxPixelSize:@640, (id)kCGImageSourceShouldCacheImmediately:@YES});
    if (!thumbnail || CGImageGetWidth(thumbnail) > 640 || CGImageGetHeight(thumbnail) > 640 || job.cancelled) return FaceFailure(job.cancelled ? @"CANCELLED" : @"MEDIA_ERROR");
    VNDetectFaceLandmarksRequest *request = [VNDetectFaceLandmarksRequest new]; job.request = request;
    if (job.cancelled) { [request cancel]; return FaceFailure(@"CANCELLED"); }
    VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithCGImage:thumbnail orientation:kCGImagePropertyOrientationUp options:@{}];
    NSError *error = nil;
    if (![handler performRequests:@[request] error:&error] || job.cancelled) return FaceFailure(job.cancelled ? @"CANCELLED" : @"MEDIA_ERROR");
    NSMutableArray *faces = [NSMutableArray new];
    for (VNFaceObservation *face in request.results) {
      if (faces.count >= maximum) break;
      CGRect raw = face.boundingBox; NSDictionary *box = MizarFaceBox(raw.origin.x, raw.origin.y, raw.size.width, raw.size.height); if (!box) continue;
      NSMutableDictionary *item = [@{@"box":box} mutableCopy];
      if (isfinite(face.confidence) && face.confidence >= 0 && face.confidence <= 1) item[@"confidence"] = @(face.confidence);
      VNFaceLandmarkRegion2D *region = face.landmarks.allPoints; NSMutableArray *points = [NSMutableArray new];
      for (NSUInteger i = 0; i < MIN(region.pointCount, (NSUInteger)512); i++) { CGPoint p = region.normalizedPoints[i]; NSDictionary *point = MizarFacePoint(box, p.x, p.y); if (point) [points addObject:point]; }
      if (points.count) item[@"points"] = points;
      NSMutableDictionary *pose = [NSMutableDictionary new];
      NSDictionary *angles = @{@"pitch":face.pitch ?: NSNull.null, @"yaw":face.yaw ?: NSNull.null, @"roll":face.roll ?: NSNull.null};
      for (NSString *key in angles) { NSNumber *angle = MizarFaceDegrees(angles[key]); if (angle) pose[key] = angle; }
      if (pose.count) { pose[@"unit"] = @"degrees"; item[@"pose"] = pose; }
      [faces addObject:item];
    }
    return @{@"data":@{@"faces":faces, @"image":@{@"width":@(width), @"height":@(height)}, @"coordinateSpace":@"image-normalized", @"backend":@"vision"}};
  } @finally { if (thumbnail) CGImageRelease(thumbnail); if (source) CFRelease(source); close(fd); }
}
- (void)dispose { self.disposed = YES; [self cancel:self.job code:@"CANCELLED"]; }
@end
