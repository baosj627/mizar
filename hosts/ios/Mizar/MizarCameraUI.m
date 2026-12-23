// Copyright 2026 Mizar. All rights reserved.
// AVFoundation preview/input/photo blocks adapted from the original
// MizarCameraUI / MizarCameraEngineView and
// Mizar/uni_modules/mizar-camera. Mizar changes add runtime-owned files,
// explicit permission entry, shared capture lease, and acknowledged teardown.
#import "MizarCameraUI.h"
#import "../MizarModules.h"
#if MIZAR_MODULE_CAMERA
#import "MizarCameraPolicy.h"
#import "MizarCaptureService.h"
#import "MizarSceneLifecycle.h"
#import <AVFoundation/AVFoundation.h>
#import <CoreImage/CoreImage.h>
#import <ImageIO/ImageIO.h>
#include <sys/stat.h>
#import <Lynx/LynxPropsProcessor.h>
#import <Lynx/LynxUIContext.h>
#import <Lynx/LynxEventEmitter.h>
#import <Lynx/LynxEvent.h>
#endif

static NSDictionary *MizarCameraFailure(NSString *code, NSString *message) { return @{@"data":NSNull.null, @"error":@{@"code":code, @"message":message}}; }
typedef void (^MizarCameraReply)(NSDictionary *);
@class MizarCameraPreview;
@interface MizarCameraPorts ()
#if MIZAR_MODULE_CAMERA
@property(nonatomic, strong) NSMapTable<NSString *, MizarCameraPreview *> *views;
- (BOOL)registerView:(MizarCameraPreview *)view token:(NSString *)token;
- (void)removeView:(MizarCameraPreview *)view token:(NSString *)token;
#endif
@property(nonatomic, assign) BOOL disposed;
@end

#if MIZAR_MODULE_CAMERA
@interface MizarCameraPreview : UIView <AVCapturePhotoCaptureDelegate, AVCaptureVideoDataOutputSampleBufferDelegate, AVCaptureFileOutputRecordingDelegate>
@property(nonatomic, weak) MizarCameraPorts *ports;
@property(nonatomic, copy) NSString *token;
@property(nonatomic, copy) void (^event)(NSDictionary *);
@property(nonatomic, strong) AVCaptureSession *session;
@property(nonatomic, strong) AVCapturePhotoOutput *photoOutput;
@property(nonatomic, strong) AVCaptureVideoDataOutput *videoOutput;
@property(nonatomic, strong) AVCaptureMovieFileOutput *movieOutput;
@property(nonatomic, strong) AVCaptureDeviceInput *audioInput;
@property(nonatomic, strong) CIContext *imageContext;
@property(nonatomic, strong) dispatch_queue_t frameQueue;
@property(nonatomic, assign) CVPixelBufferRef latestFrame;
@property(atomic, assign) AVCaptureFlashMode flashMode;
@property(nonatomic, strong) AVCaptureVideoPreviewLayer *preview;
@property(nonatomic, strong) dispatch_queue_t queue;
@property(atomic, strong) MizarCameraLifecycle *life;
@property(nonatomic, strong) id<MizarCameraFiles> files;
@property(nonatomic, copy) MizarCameraReply startReply;
@property(nonatomic, copy) MizarCameraReply photoReply;
@property(nonatomic, strong) NSMutableArray<MizarCameraReply> *stopReplies;
@property(nonatomic, strong) NSTimer *startTimer;
@property(nonatomic, strong) NSTimer *photoTimer;
@property(nonatomic, copy) MizarCameraReply controlReply;
@property(nonatomic, strong) NSTimer *controlTimer;
@property(nonatomic, copy) MizarCameraReply recordStartReply;
@property(nonatomic, copy) MizarCameraReply recordStopReply;
@property(nonatomic, strong) NSTimer *recordTimer;
@property(nonatomic, strong) NSTimer *recordWaitTimer;
@property(nonatomic, copy) NSString *recordResource;
@property(atomic, strong) NSURL *recordURL;
@property(nonatomic, strong) NSDictionary *recordResult;
@property(nonatomic, copy) NSString *recordCode;
@property(nonatomic, assign) double recordMaximum;
@property(nonatomic, assign) BOOL recordStarted;
@property(atomic, assign) BOOL recordFinalized;
@property(nonatomic, strong) AVURLAsset *recordAsset;
@property(nonatomic, copy) NSString *closeCode;
@property(nonatomic, copy) NSString *closeMessage;
@property(nonatomic, copy) NSString *photoCode;
@property(nonatomic, copy) NSString *photoResourceId;
@property(nonatomic, strong) NSDictionary *photoResult;
@property(nonatomic, assign) BOOL photoSettled;
@property(atomic, assign) int64_t photoUniqueId;
@property(atomic, assign) BOOL processingDelivered;
@property(atomic, assign) BOOL captureFinishedDelivered;
@property(atomic, assign) AVCaptureVideoOrientation orientation;
@property(nonatomic, assign) BOOL attached;
@property(nonatomic, assign) BOOL removedFromUI;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(MizarCameraReply)reply;
- (void)close:(NSString *)code message:(NSString *)message;
- (void)removed;
- (void)progressStop;
- (void)finishPhotoIfReady;
@end
#endif

@implementation MizarCameraPorts
#if MIZAR_MODULE_CAMERA
- (instancetype)init { if ((self = [super init])) self.views = [NSMapTable strongToWeakObjectsMapTable]; return self; }
- (BOOL)registerView:(MizarCameraPreview *)view token:(NSString *)token {
  if (self.disposed || !token.length || token.length > 160 || [token rangeOfString:@"^[A-Za-z0-9._:-]+$" options:NSRegularExpressionSearch].location == NSNotFound) return NO;
  MizarCameraPreview *existing = [self.views objectForKey:token];
  if (existing && existing != view) return NO;
  [self.views setObject:view forKey:token]; return YES;
}
- (void)removeView:(MizarCameraPreview *)view token:(NSString *)token { if ([self.views objectForKey:token] == view) [self.views removeObjectForKey:token]; }
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(MizarCameraReply)reply {
  if (!MizarCameraArgumentsValid(action, args)) { reply(MizarCameraFailure(@"INVALID_ARGUMENT", @"Invalid embedded camera arguments.")); return; }
  BOOL stopping = [action isEqual:@"stopCameraPreview"];
  if (!stopping && (self.disposed || !self.files)) { reply(MizarCameraFailure(@"CANCELLED", @"Camera runtime is unavailable.")); return; }
  MizarCameraPreview *view = [self.views objectForKey:args[@"viewId"]];
  if (!view) { reply(stopping ? @{@"data":@{@"stopped":@YES}} : MizarCameraFailure(@"CANCELLED", @"Camera view is not mounted in this runtime.")); return; }
  [view invoke:action args:args reply:reply];
}
- (void)closeForHostHidden { for (MizarCameraPreview *view in self.views.objectEnumerator.allObjects) [view close:@"CANCELLED" message:@"Camera host became hidden."]; }
#else
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(MizarCameraReply)reply { reply(MizarCameraFailure(@"UNSUPPORTED", @"Camera module is not included in this build.")); }
- (void)closeForHostHidden {}
#endif
- (void)dispose { self.disposed = YES; [self closeForHostHidden]; }
@end

#if MIZAR_MODULE_CAMERA
@implementation MizarCameraPreview
- (instancetype)initWithFrame:(CGRect)frame {
  if ((self = [super initWithFrame:frame])) {
    self.backgroundColor = UIColor.blackColor; self.clipsToBounds = YES;
    self.session = [AVCaptureSession new]; self.photoOutput = [AVCapturePhotoOutput new];
    self.videoOutput = [AVCaptureVideoDataOutput new]; self.imageContext = [CIContext contextWithOptions:nil];
    self.frameQueue = dispatch_queue_create("org.mizar.camera.frame", DISPATCH_QUEUE_SERIAL);
    self.queue = dispatch_queue_create("org.mizar.camera.preview", DISPATCH_QUEUE_SERIAL);
    self.preview = [AVCaptureVideoPreviewLayer layerWithSession:self.session]; self.preview.videoGravity = AVLayerVideoGravityResizeAspect;
    [self.layer addSublayer:self.preview]; self.stopReplies = [NSMutableArray new]; self.orientation = AVCaptureVideoOrientationPortrait;
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(background:) name:UISceneDidEnterBackgroundNotification object:nil];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(sessionFailed:) name:AVCaptureSessionRuntimeErrorNotification object:self.session];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(sessionFailed:) name:AVCaptureSessionWasInterruptedNotification object:self.session];
  }
  return self;
}
- (void)layoutSubviews {
  [super layoutSubviews]; self.preview.frame = self.bounds;
  UIInterfaceOrientation direction = self.window.windowScene.interfaceOrientation;
  switch (direction) {
    case UIInterfaceOrientationLandscapeLeft: self.orientation = AVCaptureVideoOrientationLandscapeLeft; break;
    case UIInterfaceOrientationLandscapeRight: self.orientation = AVCaptureVideoOrientationLandscapeRight; break;
    case UIInterfaceOrientationPortraitUpsideDown: self.orientation = AVCaptureVideoOrientationPortraitUpsideDown; break;
    default: self.orientation = AVCaptureVideoOrientationPortrait; break;
  }
  if (self.preview.connection.isVideoOrientationSupported) self.preview.connection.videoOrientation = self.orientation;
  AVCaptureVideoOrientation orientation = self.orientation;
  dispatch_async(self.queue, ^{ AVCaptureConnection *connection = [self.videoOutput connectionWithMediaType:AVMediaTypeVideo]; if (connection.isVideoOrientationSupported) connection.videoOrientation = orientation; });
}
- (void)didMoveToWindow { [super didMoveToWindow]; if (self.window) self.attached = YES; else if (self.attached) [self close:@"CANCELLED" message:@"Camera view was detached."]; }
- (void)emit:(NSString *)state error:(NSDictionary *)error {
  NSMutableDictionary *detail = [@{@"state":state} mutableCopy];
  if (self.life.sessionId) detail[@"sessionId"] = self.life.sessionId;
  if (error) detail[@"error"] = error;
  if (self.event) self.event(detail);
}
- (void)background:(NSNotification *)notification { if (MizarSceneNotificationOwnsView(notification, self)) [self close:@"CANCELLED" message:@"Camera moved to the background."]; }
- (void)sessionFailed:(NSNotification *)notification { MizarCameraLifecycle *life = self.life; dispatch_async(dispatch_get_main_queue(), ^{ if (life && self.life == life) [self close:@"MEDIA_ERROR" message:@"Camera session was interrupted or failed."]; }); }
- (BOOL)foreground { return MizarSceneIsForeground(self) && MizarSceneForView(self) == MizarSceneForView(self.ports.viewport); }
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(MizarCameraReply)reply {
  if ([action isEqual:@"stopCameraPreview"]) {
    // A stop for an earlier JS session is an idempotent no-op, never another
    // generation's stop. The current generation keeps its lease untouched.
    if (!self.life || ![self.life.sessionId isEqual:args[@"sessionId"]]) { reply(@{@"data":@{@"stopped":@YES}}); return; }
    [self.stopReplies addObject:[reply copy]]; [self close:@"CANCELLED" message:@"Camera stopped."]; return;
  }
  if ([action isEqual:@"startCameraPreview"]) { [self start:args reply:reply]; return; }
  if (![action isEqual:@"takeCameraPhoto"]) { [self control:action args:args reply:reply]; return; }
  [self takePhoto:args reply:reply];
}
- (void)start:(NSDictionary *)args reply:(MizarCameraReply)reply {
  if (self.life) { reply(MizarCameraFailure(@"RESOURCE_EXHAUSTED", @"Camera session is active or still closing.")); return; }
  if (![self foreground] || self.ports.disposed || !self.ports.files) { reply(MizarCameraFailure(@"CANCELLED", @"Camera requires an attached foreground view.")); return; }
  if (![[NSBundle.mainBundle objectForInfoDictionaryKey:@"NSCameraUsageDescription"] isKindOfClass:NSString.class] || ![[NSBundle.mainBundle objectForInfoDictionaryKey:@"NSCameraUsageDescription"] length]) { reply(MizarCameraFailure(@"PERMISSION_DENIED", @"Camera usage permission is not configured.")); return; }
  if (![MizarCaptureService acquirePicker:self]) { reply(MizarCameraFailure(@"RESOURCE_EXHAUSTED", @"Another camera or picker session is active.")); return; }
  self.files = self.ports.files; self.life = [MizarCameraLifecycle new]; self.life.sessionId = args[@"sessionId"];
  self.closeCode = nil; self.closeMessage = nil; self.startReply = reply; [self emit:@"starting" error:nil];
  MizarCameraLifecycle *life = self.life; __weak typeof(self) weakSelf = self;
  self.startTimer = [NSTimer scheduledTimerWithTimeInterval:[args[@"timeout"] doubleValue] / 1000 repeats:NO block:^(NSTimer *timer) { if (weakSelf.life == life) [weakSelf close:@"TIMEOUT" message:@"Camera start timed out."]; }];
  void (^authorized)(BOOL) = ^(BOOL granted) {
    MizarCameraPreview *owner = weakSelf; if (!owner || owner.life != life) return;
    life.authorizationPending = NO;
    if (life.closing) { [owner progressStop]; return; }
    if (!granted) { [owner close:@"PERMISSION_DENIED" message:@"Camera permission was denied."]; return; }
    if (![owner foreground]) { [owner close:@"CANCELLED" message:@"Camera host became unavailable."]; return; }
    [owner configure:[args[@"devicePosition"] isEqual:@"front"] life:life];
  };
  AVAuthorizationStatus status = [AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeVideo];
  if (status == AVAuthorizationStatusNotDetermined) {
    life.authorizationPending = YES;
    [AVCaptureDevice requestAccessForMediaType:AVMediaTypeVideo completionHandler:^(BOOL granted) { dispatch_async(dispatch_get_main_queue(), ^{ authorized(granted); }); }];
  } else authorized(status == AVAuthorizationStatusAuthorized);
}
- (void)configure:(BOOL)front life:(MizarCameraLifecycle *)life {
  life.sessionPending = YES;
  dispatch_async(self.queue, ^{
    BOOL running = NO; NSString *code = @"MEDIA_ERROR";
    if (!life.closing) {
      AVCaptureDevice *device = [AVCaptureDevice defaultDeviceWithDeviceType:AVCaptureDeviceTypeBuiltInWideAngleCamera mediaType:AVMediaTypeVideo position:front ? AVCaptureDevicePositionFront : AVCaptureDevicePositionBack];
      AVCaptureDeviceInput *input = device ? [AVCaptureDeviceInput deviceInputWithDevice:device error:NULL] : nil;
      if (!device) code = @"UNSUPPORTED";
      if (input) {
        [self.session beginConfiguration];
        if ([self.session canSetSessionPreset:AVCaptureSessionPreset1280x720]) self.session.sessionPreset = AVCaptureSessionPreset1280x720;
        if ([self.session canAddInput:input] && [self.session canAddOutput:self.photoOutput]) {
          [self.session addInput:input]; [self.session addOutput:self.photoOutput];
          self.videoOutput.videoSettings = @{(id)kCVPixelBufferPixelFormatTypeKey:@(kCVPixelFormatType_32BGRA)};
          self.videoOutput.alwaysDiscardsLateVideoFrames = YES;
          [self.videoOutput setSampleBufferDelegate:self queue:self.frameQueue];
          if ([self.session canAddOutput:self.videoOutput]) [self.session addOutput:self.videoOutput];
        }
        [self.session commitConfiguration];
        if (!life.closing && self.session.inputs.count && self.session.outputs.count) { [self.session startRunning]; running = self.session.isRunning; }
      }
    }
    dispatch_async(dispatch_get_main_queue(), ^{
      life.sessionPending = NO;
      if (life.closing) { [self progressStop]; return; }
      if (!running || ![self foreground]) { [self close:running ? @"CANCELLED" : code message:@"Camera preview could not start."]; return; }
      [self.startTimer invalidate]; self.startTimer = nil; MizarCameraReply callback = self.startReply; self.startReply = nil;
      [self emit:@"previewing" error:nil]; if (callback) callback(@{@"data":@{@"started":@YES}});
      [self setNeedsLayout];
    });
  });
}
- (void)takePhoto:(NSDictionary *)args reply:(MizarCameraReply)reply {
  if (!self.life || ![self.life.sessionId isEqual:args[@"sessionId"]] || self.life.closing || self.startReply || ![self foreground]) { reply(MizarCameraFailure(@"CANCELLED", @"Camera preview is not ready for this session.")); return; }
  if (self.photoReply || self.controlReply || self.recordResource) { reply(MizarCameraFailure(@"RESOURCE_EXHAUSTED", @"Another camera operation is still pending.")); return; }
  NSString *resource = NSUUID.UUID.UUIDString;
  if (![self.files imageReserveFile:resource maximum:50ULL * 1024 * 1024]) { reply(MizarCameraFailure(@"RESOURCE_EXHAUSTED", @"Owned camera cache quota is exhausted.")); return; }
  self.photoResourceId = resource; self.photoReply = reply; self.photoCode = nil; self.photoResult = nil; self.photoSettled = NO;
  @synchronized (self) { self.photoUniqueId = 0; self.processingDelivered = NO; self.captureFinishedDelivered = NO; }
  MizarCameraLifecycle *life = self.life; life.photoDelegatePending = YES; life.ioPending = YES;
  [self emit:@"capturing" error:nil]; __weak typeof(self) weakSelf = self;
  self.photoTimer = [NSTimer scheduledTimerWithTimeInterval:[args[@"timeout"] doubleValue] / 1000 repeats:NO block:^(NSTimer *timer) { if (weakSelf.life == life && [weakSelf.photoResourceId isEqual:resource]) [weakSelf close:@"TIMEOUT" message:@"Camera photo timed out."]; }];
  dispatch_async(self.queue, ^{
    if (life.closing || !self.session.isRunning || ![self.photoOutput.availablePhotoCodecTypes containsObject:AVVideoCodecTypeJPEG]) {
      dispatch_async(dispatch_get_main_queue(), ^{ life.photoDelegatePending = NO; life.ioPending = NO; self.photoCode = @"MEDIA_ERROR"; [self finishPhotoIfReady]; [self progressStop]; }); return;
    }
    AVCapturePhotoSettings *settings = [AVCapturePhotoSettings photoSettingsWithFormat:@{AVVideoCodecKey:AVVideoCodecTypeJPEG}];
    if ([self.photoOutput.supportedFlashModes containsObject:@(self.flashMode)]) settings.flashMode = self.flashMode;
    @synchronized (self) { self.photoUniqueId = settings.uniqueID; }
    AVCaptureConnection *connection = [self.photoOutput connectionWithMediaType:AVMediaTypeVideo];
    if (connection.isVideoOrientationSupported) connection.videoOrientation = self.orientation;
    @try { [self.photoOutput capturePhotoWithSettings:settings delegate:self]; }
    @catch (NSException *exception) { dispatch_async(dispatch_get_main_queue(), ^{ life.photoDelegatePending = NO; life.ioPending = NO; self.photoCode = @"MEDIA_ERROR"; [self finishPhotoIfReady]; [self progressStop]; }); }
  });
}
- (void)photoOutput:(AVCapturePhotoOutput *)output didFinishProcessingPhoto:(AVCapturePhoto *)photo error:(NSError *)error {
  MizarCameraLifecycle *life;
  // AVFoundation calls are not main-thread callbacks. Claim this unique photo
  // atomically once, before producing data/IO; duplicate or terminal delegates
  // must not create a second owned JPEG and overwrite the first result.
  @synchronized (self) {
    if (photo.resolvedSettings.uniqueID != self.photoUniqueId || self.processingDelivered || self.captureFinishedDelivered) return;
    self.processingDelivered = YES; life = self.life;
  }
  NSData *jpeg = error ? nil : photo.fileDataRepresentation;
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.life != life) return;
    if (!jpeg.length || jpeg.length > 50ULL * 1024 * 1024 || life.closing) { self.photoCode = life.closing ? self.closeCode : @"MEDIA_ERROR"; life.ioPending = NO; [self finishPhotoIfReady]; [self progressStop]; return; }
    NSURL *directory = [self.files ownedMediaDirectory]; NSString *resource = self.photoResourceId;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
      NSDictionary *result = [MizarCameraPhotoFile writeJPEG:jpeg directory:directory identifier:resource cancelled:^BOOL { return life.closing; }];
      dispatch_async(dispatch_get_main_queue(), ^{ self.photoResult = result; life.ioPending = NO; [self finishPhotoIfReady]; [self progressStop]; });
    });
  });
}
- (void)photoOutput:(AVCapturePhotoOutput *)output didFinishCaptureForResolvedSettings:(AVCaptureResolvedPhotoSettings *)settings error:(NSError *)error {
  MizarCameraLifecycle *life;
  @synchronized (self) {
    if (settings.uniqueID != self.photoUniqueId || self.captureFinishedDelivered) return;
    self.captureFinishedDelivered = YES; life = self.life;
  }
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.life != life) return;
    life.photoDelegatePending = NO;
    if (error) self.photoCode = @"MEDIA_ERROR";
    if (!self.processingDelivered) { life.ioPending = NO; self.photoCode = @"MEDIA_ERROR"; }
    [self finishPhotoIfReady]; [self progressStop];
  });
}
- (void)finishPhotoIfReady {
  if (!self.photoReply || self.photoSettled || self.life.photoDelegatePending || self.life.ioPending) return;
  self.photoSettled = YES;
  NSDictionary *result = self.photoResult; NSURL *url = [result[@"ownedURL"] isKindOfClass:NSURL.class] ? result[@"ownedURL"] : nil;
  NSString *code = self.life.closing ? self.closeCode : self.photoCode ?: result[@"error"];
  NSDictionary *attributes = url ? [NSFileManager.defaultManager attributesOfItemAtPath:url.path error:NULL] : nil;
  if (!code && (!url || ![attributes[NSFileType] isEqual:NSFileTypeRegular] || ![attributes fileSize] || [attributes fileSize] != [result[@"size"] unsignedLongLongValue] || ![self.files imageRegisterFile:self.photoResourceId url:url])) code = @"MEDIA_ERROR";
  if (code) {
    NSArray *retained = [result[@"cleanupURLs"] isKindOfClass:NSArray.class] ? result[@"cleanupURLs"] : @[];
    // A photo owns at most one output. Failed writer cleanup gives this actual
    // URL back to the same reserved runtime ledger until unlink succeeds.
    NSURL *pending = url ?: retained.firstObject;
    [self.files cameraDiscardFile:self.photoResourceId url:pending];
  }
  [self.photoTimer invalidate]; self.photoTimer = nil;
  NSString *resourceId = self.photoResourceId;
  MizarCameraReply callback = self.photoReply; self.photoReply = nil; self.photoResult = nil; self.photoResourceId = nil; self.photoCode = nil;
  if (self.life.closing) {
    // Stop completion and the pending photo failure are delivered only after
    // actual session teardown; retain the callback through that acknowledgement.
    self.photoReply = callback; self.photoCode = code ?: @"CANCELLED";
    return;
  }
  if (code) { [self emit:@"error" error:@{@"code":code, @"message":@"Camera photo could not be retained."}]; callback(MizarCameraFailure(code, @"Camera photo could not be retained.")); }
  else callback(@{@"data":@{@"file":@{@"id":resourceId, @"path":url.absoluteString, @"size":result[@"size"], @"type":@"image", @"mimeType":@"image/jpeg", @"name":url.lastPathComponent, @"width":result[@"width"], @"height":result[@"height"]}}});
  if (self.life && !self.life.closing) [self emit:@"previewing" error:nil];
}
- (AVCaptureDevice *)cameraDevice {
  for (AVCaptureDeviceInput *input in self.session.inputs) if ([input isKindOfClass:AVCaptureDeviceInput.class] && [input.device hasMediaType:AVMediaTypeVideo]) return input.device;
  return nil;
}
- (NSDictionary *)controls {
  AVCaptureDevice *device = [self cameraDevice]; NSMutableArray *modes = [NSMutableArray new];
  if (device) {
    for (NSNumber *mode in self.photoOutput.supportedFlashModes) { if (mode.integerValue == AVCaptureFlashModeOff) [modes addObject:@"off"]; else if (mode.integerValue == AVCaptureFlashModeOn) [modes addObject:@"on"]; else if (mode.integerValue == AVCaptureFlashModeAuto) [modes addObject:@"auto"]; }
    if (device.hasTorch && device.isTorchAvailable && [device isTorchModeSupported:AVCaptureTorchModeOn]) [modes addObject:@"torch"];
  }
  id zoom = device ? @{@"min":@(device.minAvailableVideoZoomFactor), @"max":@(device.maxAvailableVideoZoomFactor), @"value":@(device.videoZoomFactor)} : NSNull.null;
  BOOL recording = device && (self.movieOutput || [self.session canAddOutput:[AVCaptureMovieFileOutput new]]);
  return @{@"devicePosition":device ? device.position == AVCaptureDevicePositionFront ? @"front" : @"back" : NSNull.null, @"zoom":zoom, @"flashModes":modes, @"focus":(device.isFocusPointOfInterestSupported && [device isFocusModeSupported:AVCaptureFocusModeAutoFocus])?@YES:@NO, @"recording":@(recording), @"frames":@([self.session.outputs containsObject:self.videoOutput]), @"faceDetection":@YES};
}
- (void)finishControl:(NSDictionary *)result life:(MizarCameraLifecycle *)life {
  [self.controlTimer invalidate]; self.controlTimer = nil;
  MizarCameraReply callback = self.controlReply; self.controlReply = nil;
  life.sessionPending = NO;
  if (callback) callback(life.closing ? MizarCameraFailure(self.closeCode ?: @"CANCELLED", self.closeMessage ?: @"Camera closed.") : result);
  [self progressStop];
}
- (void)control:(NSString *)action args:(NSDictionary *)args reply:(MizarCameraReply)reply {
  if ([action isEqual:@"getCameraControls"]) {
    dispatch_async(self.queue, ^{ NSDictionary *value = [self controls]; dispatch_async(dispatch_get_main_queue(), ^{ reply(self.ports.disposed ? MizarCameraFailure(@"CANCELLED", @"Camera runtime closed.") : @{@"data":value}); }); }); return;
  }
  MizarCameraLifecycle *life = self.life;
  if (!life || ![life.sessionId isEqual:args[@"sessionId"]] || life.closing || self.startReply || ![self foreground]) { reply(MizarCameraFailure(@"CANCELLED", @"Camera preview is not ready for this session.")); return; }
  if (self.controlReply || self.photoReply || life.sessionPending || self.recordStartReply || self.recordStopReply) { reply(MizarCameraFailure(@"RESOURCE_EXHAUSTED", @"Another camera operation is pending.")); return; }
  if ([action isEqual:@"startCameraRecording"]) { [self startRecording:args reply:reply]; return; }
  if ([action isEqual:@"stopCameraRecording"]) { [self stopRecording:args reply:reply]; return; }
  if (self.recordResource) { reply(MizarCameraFailure(@"RESOURCE_EXHAUSTED", @"Consume or stop the recording before this control.")); return; }
  self.controlReply = reply; __weak typeof(self) weakSelf = self;
  self.controlTimer = [NSTimer scheduledTimerWithTimeInterval:[args[@"timeout"] doubleValue] / 1000 repeats:NO block:^(NSTimer *timer) { if (weakSelf.life == life) [weakSelf close:@"TIMEOUT" message:@"Camera control timed out."]; }];
  if ([action isEqual:@"sampleCameraFrame"]) { [self sampleFrame:args life:life]; return; }
  life.sessionPending = YES;
  CGPoint focus = CGPointZero;
  if ([action isEqual:@"focusCamera"]) {
    CGPoint converted = [self.preview captureDevicePointOfInterestForPoint:CGPointMake([args[@"x"] doubleValue] * self.bounds.size.width, [args[@"y"] doubleValue] * self.bounds.size.height)];
    focus = CGPointMake(MAX(0, MIN(1, converted.x)), MAX(0, MIN(1, converted.y)));
  }
  dispatch_async(self.queue, ^{
    NSDictionary *result = MizarCameraFailure(@"UNSUPPORTED", @"Camera control is unavailable."); AVCaptureDevice *device = [self cameraDevice];
    if (life.closing) result = MizarCameraFailure(@"CANCELLED", @"Camera closed.");
    else if ([action isEqual:@"switchCameraPreview"]) {
      AVCaptureDevicePosition position = [args[@"devicePosition"] isEqual:@"front"] ? AVCaptureDevicePositionFront : AVCaptureDevicePositionBack;
      AVCaptureDevice *requested = [AVCaptureDevice defaultDeviceWithDeviceType:AVCaptureDeviceTypeBuiltInWideAngleCamera mediaType:AVMediaTypeVideo position:position];
      AVCaptureDeviceInput *next = requested ? [AVCaptureDeviceInput deviceInputWithDevice:requested error:NULL] : nil, *previous = nil;
      for (AVCaptureDeviceInput *input in self.session.inputs) if (input.device == device) previous = input;
      if (next && previous) {
        [self.videoOutput setSampleBufferDelegate:nil queue:NULL];
        dispatch_sync(self.frameQueue, ^{ if (self.latestFrame) { CVPixelBufferRelease(self.latestFrame); self.latestFrame = NULL; } });
        [self.session beginConfiguration]; [self.session removeInput:previous];
        if ([self.session canAddInput:next]) { [self.session addInput:next]; result = @{@"data":@{@"applied":@YES}}; }
        else if ([self.session canAddInput:previous]) [self.session addInput:previous];
        [self.session commitConfiguration];
        [self.videoOutput setSampleBufferDelegate:self queue:self.frameQueue];
      }
    } else if (device && [device lockForConfiguration:NULL]) {
      @try {
        if ([action isEqual:@"setCameraZoom"]) {
          double zoom = [args[@"zoom"] doubleValue];
          if (zoom < device.minAvailableVideoZoomFactor || zoom > device.maxAvailableVideoZoomFactor) result = MizarCameraFailure(@"INVALID_ARGUMENT", @"Zoom exceeds this camera's actual range.");
          else { device.videoZoomFactor = zoom; result = @{@"data":@{@"zoom":@(device.videoZoomFactor)}}; }
        } else if ([action isEqual:@"setCameraFlash"]) {
          NSString *mode = args[@"mode"]; AVCaptureFlashMode flash = [mode isEqual:@"on"] ? AVCaptureFlashModeOn : [mode isEqual:@"auto"] ? AVCaptureFlashModeAuto : AVCaptureFlashModeOff;
          if ([mode isEqual:@"torch"] && device.hasTorch && device.isTorchAvailable && [device isTorchModeSupported:AVCaptureTorchModeOn]) { device.torchMode = AVCaptureTorchModeOn; self.flashMode = AVCaptureFlashModeOff; result = @{@"data":@{@"applied":device.torchMode == AVCaptureTorchModeOn ? @YES : @NO}}; }
          else if (![mode isEqual:@"torch"] && [self.photoOutput.supportedFlashModes containsObject:@(flash)]) { if ([device isTorchModeSupported:AVCaptureTorchModeOff]) device.torchMode = AVCaptureTorchModeOff; self.flashMode = flash; result = @{@"data":@{@"applied":@YES}}; }
        } else if ([action isEqual:@"focusCamera"] && device.isFocusPointOfInterestSupported && [device isFocusModeSupported:AVCaptureFocusModeAutoFocus]) {
          device.focusPointOfInterest = focus; device.focusMode = AVCaptureFocusModeAutoFocus;
          if (device.isExposurePointOfInterestSupported && [device isExposureModeSupported:AVCaptureExposureModeAutoExpose]) { device.exposurePointOfInterest = focus; device.exposureMode = AVCaptureExposureModeAutoExpose; }
          result = @{@"data":@{@"applied":@YES}};
        }
      } @catch (NSException *exception) { result = MizarCameraFailure(@"MEDIA_ERROR", @"Camera configuration failed."); }
      @finally { [device unlockForConfiguration]; }
    }
    dispatch_async(dispatch_get_main_queue(), ^{ [self finishControl:result life:life]; });
  });
}
- (void)captureOutput:(AVCaptureOutput *)output didOutputSampleBuffer:(CMSampleBufferRef)buffer fromConnection:(AVCaptureConnection *)connection {
  if (!self.life || self.life.closing) return;
  CVPixelBufferRef image = CMSampleBufferGetImageBuffer(buffer); if (!image) return;
  if (self.latestFrame) CVPixelBufferRelease(self.latestFrame);
  self.latestFrame = CVPixelBufferRetain(image);
}
- (void)sampleFrame:(NSDictionary *)args life:(MizarCameraLifecycle *)life {
  NSString *resource = NSUUID.UUID.UUIDString;
  if (![self.files imageReserveFile:resource maximum:4ULL * 1024 * 1024]) { [self finishControl:MizarCameraFailure(@"RESOURCE_EXHAUSTED", @"Frame cache quota exhausted.") life:life]; return; }
  life.ioPending = YES; id<MizarCameraFiles> files = self.files;
  [self produceFrame:args life:life resource:resource files:files];
}
- (void)produceFrame:(NSDictionary *)args life:(MizarCameraLifecycle *)life resource:(NSString *)resource files:(id<MizarCameraFiles>)files {
  dispatch_async(self.frameQueue, ^{
    // Wait for the first actual stream buffer, never synthesize an empty image.
    // The request's native timer closes this finite wait and keeps its IO gate
    // until this queue observes closing and accounts for the reservation.
    if (!self.latestFrame && !life.closing) { dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 20 * NSEC_PER_MSEC), self.frameQueue, ^{ [self produceFrame:args life:life resource:resource files:files]; }); return; }
    CGImageRef image = NULL; NSDictionary *written = @{@"error":@"MEDIA_ERROR"};
    if (self.latestFrame && !life.closing) {
      size_t width = CVPixelBufferGetWidth(self.latestFrame), height = CVPixelBufferGetHeight(self.latestFrame);
      if (width && height && width <= 8192 && height <= 8192 && width <= 24000000 / height) {
        CIImage *frame = [CIImage imageWithCVPixelBuffer:self.latestFrame];
        double scale = MIN(1, MIN([args[@"maxWidth"] doubleValue] / width, [args[@"maxHeight"] doubleValue] / height));
        scale = MIN(scale, sqrt(1000000.0 / ((double)width * height)));
        NSUInteger w = MAX(1, floor(width * scale)), h = MAX(1, floor(height * scale));
        CIImage *small = [frame imageByApplyingTransform:CGAffineTransformMakeScale((double)w / width, (double)h / height)];
        image = [self.imageContext createCGImage:small fromRect:CGRectMake(0, 0, w, h)];
        if (image) {
          NSMutableData *jpeg = [NSMutableData new]; CGImageDestinationRef encoder = CGImageDestinationCreateWithData((__bridge CFMutableDataRef)jpeg, CFSTR("public.jpeg"), 1, NULL);
          if (encoder) { CGImageDestinationAddImage(encoder, image, (__bridge CFDictionaryRef)@{(id)kCGImageDestinationLossyCompressionQuality:@([args[@"quality"] doubleValue] / 100)}); BOOL encoded = CGImageDestinationFinalize(encoder); CFRelease(encoder);
            if (encoded && jpeg.length <= 4ULL * 1024 * 1024) written = [MizarCameraPhotoFile writeJPEG:jpeg directory:[files ownedMediaDirectory] identifier:resource cancelled:^BOOL { return life.closing; }];
          }
        }
      }
    }
    if (image) CGImageRelease(image);
    dispatch_async(dispatch_get_main_queue(), ^{
      NSURL *url = written[@"ownedURL"] ?: [written[@"cleanupURLs"] firstObject]; NSString *code = life.closing ? self.closeCode ?: @"CANCELLED" : written[@"error"];
      if (!code && ![files imageRegisterFile:resource url:url]) code = @"MEDIA_ERROR";
      NSDictionary *result;
      if (code) { [files cameraDiscardFile:resource url:url]; result = MizarCameraFailure(code, @"Camera frame could not be retained."); }
      else result = @{@"data":@{@"file":@{@"id":resource, @"path":url.absoluteString, @"name":url.lastPathComponent, @"size":written[@"size"], @"type":@"image", @"mimeType":@"image/jpeg", @"width":written[@"width"], @"height":written[@"height"]}}};
      life.ioPending = NO; [self finishControl:result life:life];
    });
  });
}
- (void)startRecording:(NSDictionary *)args reply:(MizarCameraReply)reply {
  if (self.recordResource) { reply(MizarCameraFailure(@"RESOURCE_EXHAUSTED", @"Previous recording has not been consumed.")); return; }
  NSString *description = [NSBundle.mainBundle objectForInfoDictionaryKey:@"NSMicrophoneUsageDescription"];
  if (![description isKindOfClass:NSString.class] || !description.length) { reply(MizarCameraFailure(@"PERMISSION_DENIED", @"Microphone permission is not configured.")); return; }
  NSString *resource = NSUUID.UUID.UUIDString;
  if (![self.files imageReserveFile:resource maximum:50ULL * 1024 * 1024]) { reply(MizarCameraFailure(@"RESOURCE_EXHAUSTED", @"Recording cache quota exhausted.")); return; }
  MizarCameraLifecycle *life = self.life; self.recordResource = resource; self.recordStartReply = reply; self.recordMaximum = [args[@"maxDuration"] doubleValue]; self.recordCode = nil; self.recordResult = nil; self.recordStarted = NO; self.recordFinalized = NO;
  __weak typeof(self) weakSelf = self;
  self.recordWaitTimer = [NSTimer scheduledTimerWithTimeInterval:[args[@"timeout"] doubleValue] / 1000 repeats:NO block:^(NSTimer *timer) { if (weakSelf.life == life && [weakSelf.recordResource isEqual:resource]) [weakSelf close:@"TIMEOUT" message:@"Recording start timed out."]; }];
  void (^authorized)(BOOL) = ^(BOOL granted) {
    MizarCameraPreview *owner = weakSelf; if (!owner || owner.life != life) return;
    life.authorizationPending = NO;
    if (life.closing || !granted || ![owner foreground]) { owner.recordCode = life.closing ? owner.closeCode : !granted ? @"PERMISSION_DENIED" : @"CANCELLED"; [owner finishRecordIfReady]; [owner progressStop]; return; }
    life.sessionPending = YES;
    dispatch_async(owner.queue, ^{
      AVCaptureDevice *microphone = [AVCaptureDevice defaultDeviceWithMediaType:AVMediaTypeAudio];
      AVCaptureDeviceInput *audio = microphone ? [AVCaptureDeviceInput deviceInputWithDevice:microphone error:NULL] : nil;
      AVCaptureMovieFileOutput *movie = [AVCaptureMovieFileOutput new]; BOOL added = NO;
      if (!life.closing && audio) {
        [owner.session beginConfiguration];
        if ([owner.session canAddInput:audio] && [owner.session canAddOutput:movie]) { [owner.session addInput:audio]; [owner.session addOutput:movie]; owner.audioInput = audio; owner.movieOutput = movie; added = YES; }
        [owner.session commitConfiguration];
      }
      dispatch_async(dispatch_get_main_queue(), ^{
        life.sessionPending = NO;
        if (!added || life.closing) { owner.recordCode = life.closing ? owner.closeCode : @"UNSUPPORTED"; [owner removeRecorder:life]; return; }
        NSURL *cache = [owner.files ownedMediaDirectory];
        owner.recordURL = [cache URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-recording-%@.mov", resource]];
        life.recordDelegatePending = YES;
        dispatch_async(owner.queue, ^{
          movie.maxRecordedFileSize = 50LL * 1024 * 1024; movie.maxRecordedDuration = CMTimeMakeWithSeconds(owner.recordMaximum, 600);
          AVCaptureConnection *connection = [movie connectionWithMediaType:AVMediaTypeVideo]; if (connection.isVideoOrientationSupported) connection.videoOrientation = owner.orientation;
          if (life.closing) { dispatch_async(dispatch_get_main_queue(), ^{ life.recordDelegatePending = NO; owner.recordCode = owner.closeCode; [owner removeRecorder:life]; }); return; }
          @try { [movie startRecordingToOutputFileURL:owner.recordURL recordingDelegate:owner]; }
          @catch (NSException *exception) { dispatch_async(dispatch_get_main_queue(), ^{ life.recordDelegatePending = NO; owner.recordCode = @"MEDIA_ERROR"; [owner removeRecorder:life]; }); }
        });
      });
    });
  };
  AVAuthorizationStatus status = [AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeAudio];
  if (status == AVAuthorizationStatusNotDetermined) { life.authorizationPending = YES; [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL granted) { dispatch_async(dispatch_get_main_queue(), ^{ authorized(granted); }); }]; }
  else authorized(status == AVAuthorizationStatusAuthorized);
}
- (void)requestRecordStop { dispatch_async(self.queue, ^{ if (self.movieOutput.isRecording) [self.movieOutput stopRecording]; }); }
- (void)stopRecording:(NSDictionary *)args reply:(MizarCameraReply)reply {
  if (!self.recordResource) { reply(MizarCameraFailure(@"INVALID_ARGUMENT", @"There is no recording to consume.")); return; }
  self.recordStopReply = reply; MizarCameraLifecycle *life = self.life; NSString *resource = self.recordResource; __weak typeof(self) weakSelf = self;
  [self.recordWaitTimer invalidate];
  self.recordWaitTimer = [NSTimer scheduledTimerWithTimeInterval:[args[@"timeout"] doubleValue] / 1000 repeats:NO block:^(NSTimer *timer) { if (weakSelf.life == life && [weakSelf.recordResource isEqual:resource]) [weakSelf close:@"TIMEOUT" message:@"Recording finalization timed out."]; }];
  [self requestRecordStop]; [self finishRecordIfReady];
}
- (void)captureOutput:(AVCaptureFileOutput *)output didStartRecordingToOutputFileAtURL:(NSURL *)url fromConnections:(NSArray<AVCaptureConnection *> *)connections {
  MizarCameraLifecycle *life = self.life;
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.life != life || ![url isEqual:self.recordURL] || self.recordStarted) return;
    self.recordStarted = YES;
    if (life.closing) { [self requestRecordStop]; return; }
    [self.recordWaitTimer invalidate]; self.recordWaitTimer = nil;
    MizarCameraReply reply = self.recordStartReply; self.recordStartReply = nil;
    [self emit:@"recording" error:nil]; if (reply) reply(@{@"data":@{@"started":@YES}});
    __weak typeof(self) weakSelf = self;
    self.recordTimer = [NSTimer scheduledTimerWithTimeInterval:self.recordMaximum repeats:NO block:^(NSTimer *timer) { if (weakSelf.life == life) [weakSelf requestRecordStop]; }];
  });
}
- (void)captureOutput:(AVCaptureFileOutput *)output didFinishRecordingToOutputFileAtURL:(NSURL *)url fromConnections:(NSArray<AVCaptureConnection *> *)connections error:(NSError *)error {
  @synchronized (self) { if (![url isEqual:self.recordURL] || self.recordFinalized) return; self.recordFinalized = YES; }
  MizarCameraLifecycle *life = self.life;
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.life != life) return;
    life.recordDelegatePending = NO; [self.recordTimer invalidate]; self.recordTimer = nil;
    if (error.code == AVErrorMaximumFileSizeReached) self.recordCode = @"RESOURCE_EXHAUSTED";
    else if (error && ![error.userInfo[AVErrorRecordingSuccessfullyFinishedKey] boolValue]) self.recordCode = @"MEDIA_ERROR";
    else if (!self.recordStarted) self.recordCode = @"MEDIA_ERROR";
    if (!self.recordCode && !life.closing) { life.recordIOPending = YES; [self inspectRecording:life]; }
    [self removeRecorder:life];
  });
}
- (void)removeRecorder:(MizarCameraLifecycle *)life {
  if (life.sessionPending) return;
  life.sessionPending = YES;
  dispatch_async(self.queue, ^{
    [self.session beginConfiguration];
    if (self.audioInput) [self.session removeInput:self.audioInput];
    if (self.movieOutput) [self.session removeOutput:self.movieOutput];
    self.audioInput = nil; self.movieOutput = nil; [self.session commitConfiguration];
    dispatch_async(dispatch_get_main_queue(), ^{ life.sessionPending = NO; [self finishRecordIfReady]; [self progressStop]; });
  });
}
- (void)inspectRecording:(MizarCameraLifecycle *)life {
  NSURL *url = self.recordURL;
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSDictionary *container = chmod(url.fileSystemRepresentation, 0600) == 0 ? [MizarCaptureVideo inspectOwnedContainer:url] : nil;
    dispatch_async(dispatch_get_main_queue(), ^{
      if (!container || container[@"error"] || life.closing) { life.recordIOPending = NO; self.recordCode = life.closing ? self.closeCode : container[@"error"] ?: @"MEDIA_ERROR"; [self finishRecordIfReady]; [self progressStop]; return; }
      AVURLAsset *asset = [AVURLAsset URLAssetWithURL:url options:@{AVURLAssetPreferPreciseDurationAndTimingKey:@YES, AVURLAssetReferenceRestrictionsKey:@(AVAssetReferenceRestrictionForbidAll)}]; self.recordAsset = asset;
      [asset loadValuesAsynchronouslyForKeys:@[@"duration", @"tracks"] completionHandler:^{
        dispatch_async(dispatch_get_main_queue(), ^{
          BOOL loaded = [asset statusOfValueForKey:@"duration" error:NULL] == AVKeyValueStatusLoaded && [asset statusOfValueForKey:@"tracks" error:NULL] == AVKeyValueStatusLoaded;
          NSArray *video = loaded ? [asset tracksWithMediaType:AVMediaTypeVideo] : @[], *audio = loaded ? [asset tracksWithMediaType:AVMediaTypeAudio] : @[];
          AVAssetTrack *track = video.firstObject;
          if (!loaded || !track || !audio.count || life.closing) { self.recordCode = life.closing ? self.closeCode : @"MEDIA_ERROR"; self.recordAsset = nil; life.recordIOPending = NO; [self finishRecordIfReady]; [self progressStop]; return; }
          double duration = CMTimeGetSeconds(asset.duration);
          [track loadValuesAsynchronouslyForKeys:@[@"naturalSize", @"preferredTransform"] completionHandler:^{
            dispatch_async(dispatch_get_main_queue(), ^{
              BOOL geometry = [track statusOfValueForKey:@"naturalSize" error:NULL] == AVKeyValueStatusLoaded && [track statusOfValueForKey:@"preferredTransform" error:NULL] == AVKeyValueStatusLoaded;
              CGSize size = geometry ? track.naturalSize : CGSizeZero; CGRect display = CGRectApplyAffineTransform(CGRectMake(0, 0, size.width, size.height), track.preferredTransform);
              NSDictionary *raw = [MizarCaptureVideo metadataDuration:duration width:size.width height:size.height maximum:self.recordMaximum hasVideo:geometry hasAudio:audio.count > 0];
              NSDictionary *metadata = [MizarCaptureVideo metadataDuration:duration width:fabs(display.size.width) height:fabs(display.size.height) maximum:self.recordMaximum hasVideo:geometry hasAudio:audio.count > 0];
              if (raw[@"error"] || metadata[@"error"] || life.closing) self.recordCode = life.closing ? self.closeCode : @"MEDIA_ERROR";
              else { NSMutableDictionary *result = [container mutableCopy]; [result addEntriesFromDictionary:metadata[@"data"]]; result[@"hasAudio"] = @YES; self.recordResult = result; }
              self.recordAsset = nil; life.recordIOPending = NO; [self finishRecordIfReady]; [self progressStop];
            });
          }];
        });
      }];
    });
  });
}
- (void)finishRecordIfReady {
  MizarCameraLifecycle *life = self.life;
  if (!self.recordResource || life.authorizationPending || life.sessionPending || life.recordDelegatePending || life.recordIOPending) return;
  if (life.closing || self.recordCode) {
    [self.files cameraDiscardFile:self.recordResource url:self.recordURL]; self.recordResource = nil; self.recordURL = nil; self.recordResult = nil;
    [self.recordWaitTimer invalidate]; self.recordWaitTimer = nil;
    if (!life.closing) { MizarCameraReply start = self.recordStartReply, stop = self.recordStopReply; self.recordStartReply = nil; self.recordStopReply = nil; if (start) start(MizarCameraFailure(self.recordCode, @"Recording could not complete.")); if (stop) stop(MizarCameraFailure(self.recordCode, @"Recording could not complete.")); [self emit:@"previewing" error:nil]; }
    return;
  }
  if (!self.recordResult || !self.recordStopReply) return;
  NSURL *url = self.recordURL; NSString *identifier = self.recordResource; NSDictionary *metadata = self.recordResult;
  if (![self.files imageRegisterFile:identifier url:url]) { self.recordCode = @"MEDIA_ERROR"; [self finishRecordIfReady]; return; }
  NSDictionary *file = @{@"id":identifier, @"path":url.absoluteString, @"name":url.lastPathComponent, @"type":@"video", @"size":metadata[@"size"], @"mimeType":metadata[@"mimeType"], @"duration":metadata[@"duration"], @"width":metadata[@"width"], @"height":metadata[@"height"], @"hasAudio":metadata[@"hasAudio"]};
  MizarCameraReply callback = self.recordStopReply; self.recordStopReply = nil; self.recordResource = nil; self.recordURL = nil; self.recordResult = nil; [self.recordWaitTimer invalidate]; self.recordWaitTimer = nil;
  callback(@{@"data":@{@"file":file}}); [self emit:@"previewing" error:nil];
}
- (void)close:(NSString *)code message:(NSString *)message {
  if (!self.life) return;
  if (!self.life.closing) { self.life.closing = YES; self.closeCode = code; self.closeMessage = message; [self.startTimer invalidate]; self.startTimer = nil; [self.photoTimer invalidate]; self.photoTimer = nil; [self.controlTimer invalidate]; self.controlTimer = nil; [self.recordWaitTimer invalidate]; self.recordWaitTimer = nil; [self.recordTimer invalidate]; self.recordTimer = nil; [self.recordAsset cancelLoading]; [self requestRecordStop]; [self emit:@"stopping" error:nil]; }
  [self progressStop];
}
- (void)progressStop {
  MizarCameraLifecycle *life = self.life; if (!life.closing) return;
  [self finishRecordIfReady];
  if ([life canBeginStop]) {
    life.sessionPending = YES;
    dispatch_async(self.queue, ^{
      [self.videoOutput setSampleBufferDelegate:nil queue:NULL];
      if (self.session.isRunning) [self.session stopRunning];
      AVCaptureDevice *device = [self cameraDevice];
      if (device.hasTorch && [device isTorchModeSupported:AVCaptureTorchModeOff] && [device lockForConfiguration:NULL]) { device.torchMode = AVCaptureTorchModeOff; [device unlockForConfiguration]; }
      [self.session beginConfiguration];
      for (AVCaptureInput *input in self.session.inputs) [self.session removeInput:input];
      for (AVCaptureOutput *output in self.session.outputs) [self.session removeOutput:output];
      [self.session commitConfiguration];
      dispatch_sync(self.frameQueue, ^{ if (self.latestFrame) { CVPixelBufferRelease(self.latestFrame); self.latestFrame = NULL; } });
      dispatch_async(dispatch_get_main_queue(), ^{ life.sessionPending = NO; life.sessionStopped = YES; [self progressStop]; });
    }); return;
  }
  if (![life canFinishStop]) return;
  MizarCameraReply start = self.startReply, photo = self.photoReply; self.startReply = nil; self.photoReply = nil;
  MizarCameraReply recordStart = self.recordStartReply, recordStop = self.recordStopReply, control = self.controlReply; self.recordStartReply = nil; self.recordStopReply = nil; self.controlReply = nil;
  NSArray<MizarCameraReply> *stops = self.stopReplies.copy; [self.stopReplies removeAllObjects];
  NSString *code = self.closeCode ?: @"CANCELLED", *message = self.closeMessage ?: @"Camera stopped.";
  [self emit:[code isEqual:@"CANCELLED"] ? @"idle" : @"error" error:[code isEqual:@"CANCELLED"] ? nil : @{@"code":code, @"message":message}];
  self.life = nil; self.files = nil; self.photoResult = nil; self.photoResourceId = nil; self.photoCode = nil;
  if (self.removedFromUI) [self.ports removeView:self token:self.token];
  [MizarCaptureService releasePicker:self];
  if (start) start(MizarCameraFailure(code, message)); if (photo) photo(MizarCameraFailure(code, message));
  if (recordStart) recordStart(MizarCameraFailure(code, message)); if (recordStop) recordStop(MizarCameraFailure(code, message)); if (control) control(MizarCameraFailure(code, message));
  for (MizarCameraReply reply in stops) reply(@{@"data":@{@"stopped":@YES}});
}
- (void)removed { self.removedFromUI = YES; [self close:@"CANCELLED" message:@"Camera view was removed."]; if (!self.life) [self.ports removeView:self token:self.token]; self.event = nil; }
- (void)dealloc { [NSNotificationCenter.defaultCenter removeObserver:self]; if (self.latestFrame) CVPixelBufferRelease(self.latestFrame); }
@end

@implementation MizarCameraUI
- (UIView *)createView {
  MizarCameraPreview *view = [[MizarCameraPreview alloc] initWithFrame:CGRectZero]; __weak typeof(self) weakSelf = self;
  view.event = ^(NSDictionary *detail) { MizarCameraUI *owner = weakSelf; if (!owner) return; LynxCustomEvent *event = [[LynxDetailEvent alloc] initWithName:@"camerastate" targetSign:owner.sign detail:detail]; [owner.context.eventEmitter dispatchCustomEvent:event]; };
  return view;
}
LYNX_PROP_SETTER("camera-token", setCameraToken, NSString *) {
  MizarCameraPreview *view = (MizarCameraPreview *)self.view;
  MizarCameraPorts *ports = [self.context.lynxModuleExtraData isKindOfClass:MizarCameraPorts.class] ? self.context.lynxModuleExtraData : nil;
  if ([view.token isEqual:value] && view.ports == ports) return;
  if (view.token) { [view emit:@"error" error:@{@"code":@"INVALID_ARGUMENT", @"message":@"Camera view token is immutable for this mount."}]; return; }
  view.ports = ports; view.token = value;
  if (![ports registerView:view token:value]) [view emit:@"error" error:@{@"code":@"INVALID_ARGUMENT", @"message":@"Camera view token is invalid or already registered."}];
}
- (void)onNodeRemoved { [(MizarCameraPreview *)self.view removed]; [super onNodeRemoved]; }
@end
#endif
