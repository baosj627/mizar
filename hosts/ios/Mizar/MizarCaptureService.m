#import "MizarCaptureService.h"
#import "../MizarModules.h"
#import "MizarCaptureVideo.h"
#import "MizarSceneLifecycle.h"
#import "MizarImageProcessor.h"
#include <math.h>
@import AVFoundation;
@import UniformTypeIdentifiers;
@import PhotosUI;

#if MIZAR_MODULE_SCAN
typedef struct {
  CGFloat headerHeight;
  CGFloat footerHeight;
  CGRect previewFrame;
  CGRect focusFrame;
} MizarScanLayout;

// Logical points, not display pixels. The frame is a visual guide only:
// metadata recognition deliberately continues to inspect the entire image.
static MizarScanLayout MizarScannerLayout(CGRect bounds, UIEdgeInsets safeArea) {
  CGRect safe = UIEdgeInsetsInsetRect(bounds, safeArea);
  CGFloat width = fmax(0, CGRectGetWidth(safe)), height = fmax(0, CGRectGetHeight(safe));
  BOOL compact = height < 440;
  CGFloat header = fmin(compact ? 44 : 56, height);
  CGFloat footer = fmin(compact ? 96 : 152, fmax(0, height - header));
  CGRect preview = CGRectMake(CGRectGetMinX(safe), CGRectGetMinY(safe) + header, width, fmax(0, height - header - footer));
  CGFloat side = fmax(0, fmin(248, fmin(width - 48, CGRectGetHeight(preview) - 40)));
  CGRect focus = CGRectMake(CGRectGetMidX(preview) - side / 2, CGRectGetMidY(preview) - side / 2, side, side);
  return (MizarScanLayout){ header, footer, preview, focus };
}
static BOOL MizarScannerCanClose(BOOL closing, BOOL sessionStopped, BOOL pickerPresenting,
                                BOOL pickerClosing, BOOL hasPicker, BOOL workPending, BOOL imageSlotHeld) {
  return closing && sessionStopped && !pickerPresenting && !pickerClosing && !hasPicker && !workPending && !imageSlotHeld;
}

@interface MizarScannerController : UIViewController <AVCaptureMetadataOutputObjectsDelegate, PHPickerViewControllerDelegate, UIAdaptivePresentationControllerDelegate>
@property(nonatomic, copy) NSArray<NSString *> *scanTypes;
@property(nonatomic, copy) void (^finished)(NSDictionary *, NSString *, NSString *);
@property(nonatomic, strong) AVCaptureSession *session;
@property(nonatomic, strong) AVCaptureMetadataOutput *output;
@property(nonatomic, strong) AVCaptureVideoPreviewLayer *preview;
@property(nonatomic, strong) dispatch_queue_t queue;
@property(nonatomic, copy) NSDictionary<NSString *, NSString *> *formats;
@property(atomic, assign) BOOL closing;
@property(nonatomic, strong) UIView *header;
@property(nonatomic, strong) UIView *footer;
@property(nonatomic, strong) UILabel *titleLabel;
@property(nonatomic, strong) UILabel *guideLabel;
@property(nonatomic, strong) UILabel *detailLabel;
@property(nonatomic, strong) UIButton *backButton;
@property(nonatomic, strong) CAShapeLayer *shade;
@property(nonatomic, strong) CAShapeLayer *corners;
@property(nonatomic, assign) BOOL allowAlbum;
@property(nonatomic, strong) UIButton *albumButton;
@property(nonatomic, strong) UIButton *torchButton;
@property(atomic, strong) AVCaptureDevice *device;
@property(nonatomic, assign) BOOL observingTorch;
@property(nonatomic, assign) BOOL torchChanging;
@property(atomic, assign) BOOL albumInFlight;
@property(nonatomic, strong) PHPickerViewController *albumPicker;
@property(nonatomic, assign) BOOL albumPresenting;
@property(nonatomic, assign) BOOL albumClosing;
@property(nonatomic, assign) BOOL albumWorkPending;
@property(nonatomic, assign) BOOL imageSlotHeld;
@property(nonatomic, strong) NSProgress *albumProgress;
@property(nonatomic, strong) NSDictionary *albumResult;
@property(nonatomic, copy) NSString *albumMessage;
@property(nonatomic, strong) NSTimer *hintTimer;
@property(nonatomic, assign) BOOL sessionStopped;
@property(nonatomic, copy) dispatch_block_t closeCompletion;
- (void)stop:(dispatch_block_t)completion;
@end

static void *MizarScannerTorchObservation = &MizarScannerTorchObservation;
static UIImage *MizarScannerTorchIcon(void) {
  UIGraphicsImageRenderer *renderer = [[UIGraphicsImageRenderer alloc] initWithSize:CGSizeMake(26, 26)];
  UIImage *image = [renderer imageWithActions:^(UIGraphicsImageRendererContext *context) {
    [UIColor.whiteColor setStroke]; UIBezierPath *outline = [UIBezierPath bezierPath];
    outline.lineWidth = 1.5; outline.lineCapStyle = kCGLineCapRound; outline.lineJoinStyle = kCGLineJoinRound;
    [outline moveToPoint:CGPointMake(6, 4)]; [outline addLineToPoint:CGPointMake(20, 4)]; [outline addLineToPoint:CGPointMake(17, 10)];
    [outline addLineToPoint:CGPointMake(17, 22)]; [outline addQuadCurveToPoint:CGPointMake(15, 24) controlPoint:CGPointMake(17, 24)];
    [outline addLineToPoint:CGPointMake(11, 24)]; [outline addQuadCurveToPoint:CGPointMake(9, 22) controlPoint:CGPointMake(9, 24)];
    [outline addLineToPoint:CGPointMake(9, 10)]; [outline closePath]; [outline stroke];
    UIBezierPath *detail = [UIBezierPath bezierPath]; detail.lineWidth = 1.5; detail.lineCapStyle = kCGLineCapRound;
    [detail moveToPoint:CGPointMake(9, 10)]; [detail addLineToPoint:CGPointMake(17, 10)];
    [detail moveToPoint:CGPointMake(13, 14)]; [detail addLineToPoint:CGPointMake(13, 17)]; [detail stroke];
  }];
  return [image imageWithRenderingMode:UIImageRenderingModeAlwaysTemplate];
}

@implementation MizarScannerController
- (instancetype)init {
  if ((self = [super init])) {
    self.queue = dispatch_queue_create("org.mizar.capture.scan", DISPATCH_QUEUE_SERIAL);
    self.session = [AVCaptureSession new]; self.modalPresentationStyle = UIModalPresentationFullScreen;
    self.modalPresentationCapturesStatusBarAppearance = YES;
    self.overrideUserInterfaceStyle = UIUserInterfaceStyleDark;
  }
  return self;
}
- (UIInterfaceOrientationMask)supportedInterfaceOrientations { return UIInterfaceOrientationMaskAll; }
- (UIStatusBarStyle)preferredStatusBarStyle { return UIStatusBarStyleLightContent; }
- (void)viewDidLoad {
  [super viewDidLoad];
  UIColor *chrome = [UIColor colorWithRed:9.0/255 green:11.0/255 blue:16.0/255 alpha:1];
  self.view.backgroundColor = chrome;
  self.preview = [AVCaptureVideoPreviewLayer layerWithSession:self.session]; self.preview.videoGravity = AVLayerVideoGravityResizeAspectFill;
  [self.view.layer addSublayer:self.preview];
  self.shade = [CAShapeLayer layer]; self.shade.fillRule = kCAFillRuleEvenOdd;
  self.shade.fillColor = [UIColor colorWithWhite:0 alpha:0.44].CGColor;
  [self.view.layer addSublayer:self.shade];
  self.corners = [CAShapeLayer layer]; self.corners.fillColor = UIColor.clearColor.CGColor;
  self.corners.strokeColor = [UIColor colorWithRed:1 green:101.0/255 blue:92.0/255 alpha:1].CGColor;
  self.corners.lineWidth = 2.5; self.corners.lineCap = kCALineCapRound; self.corners.lineJoin = kCALineJoinRound;
  [self.view.layer addSublayer:self.corners];
  self.header = [UIView new]; self.header.backgroundColor = chrome; self.header.clipsToBounds = YES; [self.view addSubview:self.header];
  self.footer = [UIView new]; self.footer.backgroundColor = chrome; self.footer.clipsToBounds = YES; [self.view addSubview:self.footer];
  self.backButton = [UIButton buttonWithType:UIButtonTypeSystem]; self.backButton.tintColor = UIColor.whiteColor;
  [self.backButton setImage:[UIImage systemImageNamed:@"chevron.left" withConfiguration:[UIImageSymbolConfiguration configurationWithPointSize:20 weight:UIImageSymbolWeightMedium]] forState:UIControlStateNormal];
  self.backButton.accessibilityLabel = @"返回"; self.backButton.accessibilityHint = @"取消扫码";
  [self.backButton addTarget:self action:@selector(cancelScan) forControlEvents:UIControlEventTouchUpInside]; [self.header addSubview:self.backButton];
  self.titleLabel = [UILabel new]; self.titleLabel.text = @"扫一扫"; self.titleLabel.textColor = UIColor.whiteColor;
  self.titleLabel.font = [UIFont systemFontOfSize:17 weight:UIFontWeightMedium]; self.titleLabel.textAlignment = NSTextAlignmentCenter;
  self.titleLabel.accessibilityTraits = UIAccessibilityTraitHeader; [self.header addSubview:self.titleLabel];
  self.guideLabel = [UILabel new]; self.guideLabel.text = @"将二维码 / 条码放入框内"; self.guideLabel.textColor = UIColor.whiteColor;
  self.guideLabel.font = [UIFont systemFontOfSize:14]; self.guideLabel.textAlignment = NSTextAlignmentCenter;
  self.guideLabel.adjustsFontSizeToFitWidth = YES; self.guideLabel.minimumScaleFactor = 0.8; [self.footer addSubview:self.guideLabel];
  self.detailLabel = [UILabel new]; self.detailLabel.text = @"对准即可自动识别"; self.detailLabel.textColor = [UIColor colorWithWhite:1 alpha:0.62];
  self.detailLabel.font = [UIFont systemFontOfSize:12]; self.detailLabel.textAlignment = NSTextAlignmentCenter;
  self.detailLabel.adjustsFontSizeToFitWidth = YES; self.detailLabel.minimumScaleFactor = 0.8; [self.footer addSubview:self.detailLabel];
  self.albumButton = [self scannerButton:@"相册" image:[UIImage systemImageNamed:@"photo" withConfiguration:[UIImageSymbolConfiguration configurationWithPointSize:24 weight:UIImageSymbolWeightLight]] action:@selector(chooseAlbum)];
  self.albumButton.hidden = !self.allowAlbum; [self.footer addSubview:self.albumButton];
  self.torchButton = [self scannerButton:@"手电筒" image:MizarScannerTorchIcon() action:@selector(toggleTorch)];
  self.torchButton.enabled = NO; self.torchButton.alpha = 0.4; [self.footer addSubview:self.torchButton];
  [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(sessionFailed:) name:AVCaptureSessionRuntimeErrorNotification object:self.session];
  [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(sessionFailed:) name:AVCaptureSessionWasInterruptedNotification object:self.session];
  dispatch_async(self.queue, ^{ [self configure]; });
}
- (void)viewDidLayoutSubviews {
  [super viewDidLayoutSubviews];
  CGRect bounds = self.view.bounds; UIEdgeInsets safe = self.view.safeAreaInsets;
  MizarScanLayout layout = MizarScannerLayout(bounds, safe);
  // Keep the picture below the chrome, including landscape / unfolded windows.
  [CATransaction begin]; [CATransaction setDisableActions:YES];
  self.preview.frame = layout.previewFrame;
  self.shade.frame = bounds; self.corners.frame = bounds;
  UIBezierPath *shade = [UIBezierPath bezierPathWithRect:layout.previewFrame];
  [shade appendPath:[UIBezierPath bezierPathWithRoundedRect:layout.focusFrame cornerRadius:7]]; self.shade.path = shade.CGPath;
  CGRect frame = layout.focusFrame; CGFloat x = CGRectGetMinX(frame), y = CGRectGetMinY(frame), right = CGRectGetMaxX(frame), bottom = CGRectGetMaxY(frame);
  CGFloat arm = fmin(24, CGRectGetWidth(frame) / 4), radius = fmin(7, arm / 2);
  UIBezierPath *corners = [UIBezierPath bezierPath];
  if (CGRectGetWidth(frame) > 0) {
    [corners moveToPoint:CGPointMake(x, y + arm)]; [corners addLineToPoint:CGPointMake(x, y + radius)]; [corners addQuadCurveToPoint:CGPointMake(x + radius, y) controlPoint:CGPointMake(x, y)]; [corners addLineToPoint:CGPointMake(x + arm, y)];
    [corners moveToPoint:CGPointMake(right - arm, y)]; [corners addLineToPoint:CGPointMake(right - radius, y)]; [corners addQuadCurveToPoint:CGPointMake(right, y + radius) controlPoint:CGPointMake(right, y)]; [corners addLineToPoint:CGPointMake(right, y + arm)];
    [corners moveToPoint:CGPointMake(right, bottom - arm)]; [corners addLineToPoint:CGPointMake(right, bottom - radius)]; [corners addQuadCurveToPoint:CGPointMake(right - radius, bottom) controlPoint:CGPointMake(right, bottom)]; [corners addLineToPoint:CGPointMake(right - arm, bottom)];
    [corners moveToPoint:CGPointMake(x + arm, bottom)]; [corners addLineToPoint:CGPointMake(x + radius, bottom)]; [corners addQuadCurveToPoint:CGPointMake(x, bottom - radius) controlPoint:CGPointMake(x, bottom)]; [corners addLineToPoint:CGPointMake(x, bottom - arm)];
  }
  self.corners.path = corners.CGPath; [CATransaction commit];
  self.header.frame = CGRectMake(CGRectGetMinX(bounds), CGRectGetMinY(bounds), CGRectGetWidth(bounds), CGRectGetMinY(layout.previewFrame) - CGRectGetMinY(bounds));
  self.footer.frame = CGRectMake(CGRectGetMinX(bounds), CGRectGetMaxY(layout.previewFrame), CGRectGetWidth(bounds), CGRectGetMaxY(bounds) - CGRectGetMaxY(layout.previewFrame));
  CGFloat contentWidth = CGRectGetWidth(layout.previewFrame), contentX = CGRectGetMinX(layout.previewFrame) - CGRectGetMinX(bounds);
  self.backButton.frame = CGRectMake(contentX + 4, safe.top + (layout.headerHeight - 44) / 2, 44, 44);
  self.titleLabel.frame = CGRectMake(contentX + 52, safe.top, fmax(0, contentWidth - 104), layout.headerHeight);
  CGFloat guideY = layout.footerHeight < 120 ? 2 : 10;
  self.guideLabel.frame = CGRectMake(contentX + 16, guideY, fmax(0, contentWidth - 32), 22);
  self.detailLabel.frame = CGRectMake(contentX + 16, guideY + 22, fmax(0, contentWidth - 32), 18);
  BOOL compactActions = layout.footerHeight < 120;
  CGFloat actionY = guideY + 44, actionHeight = compactActions ? 44 : 68;
  CGFloat center = contentX + contentWidth / 2;
  self.albumButton.frame = CGRectMake(center - 96, actionY, 72, actionHeight);
  self.torchButton.frame = CGRectMake(self.allowAlbum ? center + 24 : center - 36, actionY, 72, actionHeight);
  for (UIButton *button in @[self.albumButton, self.torchButton]) {
    UIButtonConfiguration *config = button.configuration; config.title = compactActions ? nil : button.accessibilityLabel;
    button.configuration = config;
  }
  UIInterfaceOrientation orientation = self.view.window.windowScene.interfaceOrientation;
  AVCaptureVideoOrientation videoOrientation = AVCaptureVideoOrientationPortrait;
  switch (orientation) {
    case UIInterfaceOrientationLandscapeLeft: videoOrientation = AVCaptureVideoOrientationLandscapeLeft; break;
    case UIInterfaceOrientationLandscapeRight: videoOrientation = AVCaptureVideoOrientationLandscapeRight; break;
    case UIInterfaceOrientationPortraitUpsideDown: videoOrientation = AVCaptureVideoOrientationPortraitUpsideDown; break;
    default: break;
  }
  if (self.preview.connection.isVideoOrientationSupported) self.preview.connection.videoOrientation = videoOrientation;
}
- (void)viewSafeAreaInsetsDidChange { [super viewSafeAreaInsetsDidChange]; [self.view setNeedsLayout]; }
- (UIButton *)scannerButton:(NSString *)title image:(UIImage *)image action:(SEL)action {
  UIButtonConfiguration *config = [UIButtonConfiguration plainButtonConfiguration]; config.image = image; config.title = title;
  config.imagePlacement = NSDirectionalRectEdgeTop; config.imagePadding = 5; config.baseForegroundColor = UIColor.whiteColor;
  config.contentInsets = NSDirectionalEdgeInsetsMake(4, 8, 4, 8);
  config.titleTextAttributesTransformer = ^NSDictionary<NSAttributedStringKey, id> *(NSDictionary<NSAttributedStringKey, id> *attributes) {
    NSMutableDictionary *result = [attributes mutableCopy]; result[NSFontAttributeName] = [UIFont systemFontOfSize:12]; return result;
  };
  UIButton *button = [UIButton buttonWithConfiguration:config primaryAction:nil]; button.accessibilityLabel = title;
  [button addTarget:self action:action forControlEvents:UIControlEventTouchUpInside]; return button;
}
- (void)showHint:(NSString *)message {
  if (self.closing) return; [self.hintTimer invalidate]; self.hintTimer = nil;
  self.detailLabel.text = message;
  __weak typeof(self) weakSelf = self;
  self.hintTimer = [NSTimer scheduledTimerWithTimeInterval:2.2 repeats:NO block:^(NSTimer *timer) {
    if (!weakSelf.closing && !weakSelf.albumInFlight) weakSelf.detailLabel.text = @"对准即可自动识别";
  }];
}
- (void)publishTorchState {
  AVCaptureDevice *device = self.device; BOOL active = device.torchActive;
  BOOL available = device.hasTorch && (device.torchAvailable || active) && [device isTorchModeSupported:AVCaptureTorchModeOn];
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.closing) return;
    self.torchButton.enabled = available && !self.albumInFlight && !self.torchChanging;
    self.torchButton.alpha = available ? 1 : 0.4; self.torchButton.accessibilityValue = active ? @"已开启" : @"已关闭";
    UIButtonConfiguration *config = self.torchButton.configuration;
    config.baseForegroundColor = active ? [UIColor colorWithRed:1 green:101.0/255 blue:92.0/255 alpha:1] : UIColor.whiteColor;
    self.torchButton.configuration = config;
  });
}
- (void)observeValueForKeyPath:(NSString *)keyPath ofObject:(id)object change:(NSDictionary<NSKeyValueChangeKey,id> *)change context:(void *)context {
  if (context == MizarScannerTorchObservation) { [self publishTorchState]; return; }
  [super observeValueForKeyPath:keyPath ofObject:object change:change context:context];
}
// Session-queue only. The UI never treats a requested mode as a hardware ack.
- (BOOL)changeTorch:(BOOL)on {
  AVCaptureDevice *device = self.device; AVCaptureTorchMode mode = on ? AVCaptureTorchModeOn : AVCaptureTorchModeOff;
  if (!device.hasTorch || ![device isTorchModeSupported:mode] || (on && (!device.torchAvailable || self.closing || self.albumInFlight || !self.session.running))) return NO;
  NSError *error = nil; if (![device lockForConfiguration:&error]) return NO;
  BOOL changed = NO;
  @try { if (on) changed = [device setTorchModeOnWithLevel:AVCaptureMaxAvailableTorchLevel error:&error]; else { device.torchMode = AVCaptureTorchModeOff; changed = YES; } }
  @catch (NSException *exception) { changed = NO; }
  @finally { [device unlockForConfiguration]; }
  return changed;
}
- (void)toggleTorch {
  if (self.closing || self.albumInFlight || self.torchChanging) return;
  self.torchChanging = YES; self.torchButton.enabled = NO;
  dispatch_async(self.queue, ^{
    BOOL changed = [self changeTorch:!self.device.torchActive];
    dispatch_async(dispatch_get_main_queue(), ^{ self.torchChanging = NO; if (!self.closing && !changed) [self showHint:@"手电筒暂不可用"]; [self publishTorchState]; });
  });
}
- (void)chooseAlbum {
  if (!self.allowAlbum || self.closing || self.albumInFlight || self.presentedViewController) return;
  self.albumInFlight = YES; self.albumButton.enabled = NO; self.torchButton.enabled = NO;
  [self.hintTimer invalidate]; self.hintTimer = nil; self.albumResult = nil; self.albumMessage = nil;
  // Immediately gate already-enqueued live results, then pause the actual
  // stream and turn off illumination before opening the user's system picker.
  dispatch_async(self.queue, ^{
    [self changeTorch:NO]; [self.output setMetadataObjectsDelegate:nil queue:NULL]; [self.session stopRunning];
    dispatch_async(dispatch_get_main_queue(), ^{
      if (self.closing) { [self completeStopIfReady]; return; }
      PHPickerConfiguration *config = [[PHPickerConfiguration alloc] init]; config.filter = PHPickerFilter.imagesFilter; config.selectionLimit = 1;
      config.preferredAssetRepresentationMode = PHPickerConfigurationAssetRepresentationModeCompatible;
      PHPickerViewController *picker = [[PHPickerViewController alloc] initWithConfiguration:config]; picker.delegate = self;
      picker.modalPresentationStyle = UIModalPresentationFullScreen; self.albumPicker = picker; self.albumPresenting = YES;
      @try { [self presentViewController:picker animated:YES completion:^{ self.albumPresenting = NO; if (self.closing) [self dismissAlbum]; }]; picker.presentationController.delegate = self; }
      @catch (NSException *exception) { self.albumPresenting = NO; self.albumPicker = nil; self.albumMessage = @"暂时无法打开相册"; [self completeAlbumIfReady]; }
    });
  });
}
- (void)dismissAlbum {
  if (self.albumPresenting || self.albumClosing) return;
  PHPickerViewController *picker = self.albumPicker;
  if (!picker) { [self completeAlbumIfReady]; [self completeStopIfReady]; return; }
  self.albumClosing = YES; picker.delegate = nil;
  void (^closed)(void) = ^{ self.albumPicker = nil; self.albumClosing = NO; [self completeAlbumIfReady]; [self completeStopIfReady]; };
  if (picker.presentingViewController) [picker dismissViewControllerAnimated:!self.closing completion:closed]; else closed();
}
- (void)presentationControllerDidDismiss:(UIPresentationController *)presentationController {
  if (presentationController.presentedViewController != self.albumPicker) return;
  self.albumPicker = nil; self.albumClosing = NO; self.albumMessage = @"已返回扫码";
  [self completeAlbumIfReady]; [self completeStopIfReady];
}
- (void)picker:(PHPickerViewController *)picker didFinishPicking:(NSArray<PHPickerResult *> *)results {
  if (picker != self.albumPicker || self.albumWorkPending || self.albumClosing) return;
  if (self.closing || !results.count) { self.albumMessage = @"已返回扫码"; [self dismissAlbum]; return; }
  if (![MizarImageProcessor acquireScannerImageSlot]) { self.albumMessage = @"正在处理另一张图片，请稍后再试"; [self dismissAlbum]; return; }
  self.imageSlotHeld = YES; self.albumWorkPending = YES; self.detailLabel.text = @"正在识别图片…";
  NSItemProvider *provider = results.firstObject.itemProvider;
  NSString *type = [provider hasItemConformingToTypeIdentifier:UTTypeJPEG.identifier] ? UTTypeJPEG.identifier : [provider hasItemConformingToTypeIdentifier:UTTypePNG.identifier] ? UTTypePNG.identifier : UTTypeImage.identifier;
  [self dismissAlbum]; NSArray<NSString *> *types = [self.scanTypes copy];
  @try { self.albumProgress = [provider loadFileRepresentationForTypeIdentifier:type completionHandler:^(NSURL *url, NSError *loadError) {
    __block NSError *error = nil; __block NSDictionary *result = nil;
    @autoreleasepool {
      if (!self.closing && !loadError && url) result = [MizarImageProcessor scanPickerImageURL:url scanTypes:types cancelled:^BOOL { return self.closing; } error:&error];
    }
    // Apple's temporary URL is read only inside this completion handler.
    // It is not copied, registered, retained or deleted by the framework.
    dispatch_async(dispatch_get_main_queue(), ^{
        self.albumWorkPending = NO; self.albumProgress = nil;
        if (self.imageSlotHeld) { self.imageSlotHeld = NO; [MizarImageProcessor releaseScannerImageSlot]; }
        if (!self.closing) {
          self.albumResult = result;
          self.albumMessage = result ? nil : [error.domain isEqual:@"RESOURCE_EXHAUSTED"] ? @"图片过大，请选择较小的图片" : [error.domain isEqual:@"UNSUPPORTED"] ? @"请选择 JPEG 或 PNG 图片" : @"未识别到二维码或条码，请重试";
        }
        [self completeAlbumIfReady]; [self completeStopIfReady];
    });
  }]; }
  @catch (NSException *exception) {
    self.albumWorkPending = NO; self.albumProgress = nil;
    if (self.imageSlotHeld) { self.imageSlotHeld = NO; [MizarImageProcessor releaseScannerImageSlot]; }
    self.albumMessage = @"暂时无法读取图片，请重试"; [self completeAlbumIfReady]; [self completeStopIfReady];
  }
}
- (void)completeAlbumIfReady {
  if (self.albumPresenting || self.albumClosing || self.albumPicker || self.albumWorkPending) return;
  if (self.closing) { [self completeStopIfReady]; return; }
  if (!self.albumInFlight) return;
  NSDictionary *result = self.albumResult; NSString *message = self.albumMessage;
  self.albumResult = nil; self.albumMessage = nil;
  if (result) { if (self.finished) self.finished(result, nil, nil); return; }
  self.albumInFlight = NO; self.albumButton.enabled = self.allowAlbum;
  dispatch_async(self.queue, ^{
    if (self.closing || self.albumInFlight) return;
    [self.output setMetadataObjectsDelegate:self queue:dispatch_get_main_queue()]; [self.session startRunning]; [self publishTorchState];
  });
  if (message.length) [self showHint:message]; else self.detailLabel.text = @"对准即可自动识别";
}
- (void)completeStopIfReady {
  if (!MizarScannerCanClose(self.closing, self.sessionStopped, self.albumPresenting, self.albumClosing, self.albumPicker != nil, self.albumWorkPending, self.imageSlotHeld)) return;
  dispatch_block_t complete = self.closeCompletion; self.closeCompletion = nil; if (complete) complete();
}
- (void)cancelScan { if (self.finished) self.finished(nil, @"CANCELLED", @"Scanner cancelled."); }
- (void)sessionFailed:(NSNotification *)notification { dispatch_async(dispatch_get_main_queue(), ^{ if ([notification.name isEqual:AVCaptureSessionWasInterruptedNotification] && self.albumInFlight) return; if (!self.closing && self.finished) self.finished(nil, @"MEDIA_ERROR", @"Camera session was interrupted or failed."); }); }
- (void)fail:(NSString *)code message:(NSString *)message { dispatch_async(dispatch_get_main_queue(), ^{ if (!self.closing && self.finished) self.finished(nil, code, message); }); }
- (void)configure {
  if (self.closing) return;
  AVCaptureDevice *device = [AVCaptureDevice defaultDeviceWithDeviceType:AVCaptureDeviceTypeBuiltInWideAngleCamera mediaType:AVMediaTypeVideo position:AVCaptureDevicePositionBack];
  if (!device) { [self fail:@"UNSUPPORTED" message:@"A rear camera is unavailable."]; return; }
  NSError *error = nil; AVCaptureDeviceInput *input = [AVCaptureDeviceInput deviceInputWithDevice:device error:&error];
  if (!input) { [self fail:@"MEDIA_ERROR" message:@"Unable to open the camera."]; return; }
  self.device = device; self.observingTorch = YES;
  [device addObserver:self forKeyPath:@"torchActive" options:NSKeyValueObservingOptionInitial | NSKeyValueObservingOptionNew context:MizarScannerTorchObservation];
  [device addObserver:self forKeyPath:@"torchAvailable" options:NSKeyValueObservingOptionNew context:MizarScannerTorchObservation];
  [self.session beginConfiguration]; if ([self.session canSetSessionPreset:AVCaptureSessionPresetHigh]) self.session.sessionPreset = AVCaptureSessionPresetHigh;
  AVCaptureMetadataOutput *output = [AVCaptureMetadataOutput new];
  if (![self.session canAddInput:input]) { [self.session commitConfiguration]; [self fail:@"MEDIA_ERROR" message:@"Camera input is unavailable."]; return; }
  [self.session addInput:input];
  if (![self.session canAddOutput:output]) { [self.session commitConfiguration]; [self fail:@"UNSUPPORTED" message:@"Barcode output is unavailable."]; return; }
  [self.session addOutput:output]; self.output = output;
  NSMutableDictionary *formats = [NSMutableDictionary new];
  if ([self.scanTypes containsObject:@"qrCode"]) formats[AVMetadataObjectTypeQRCode] = @"qr_code";
  if ([self.scanTypes containsObject:@"barCode"]) {
    [formats addEntriesFromDictionary:@{AVMetadataObjectTypeCode128Code:@"code_128", AVMetadataObjectTypeCode39Code:@"code_39", AVMetadataObjectTypeCode39Mod43Code:@"code_39", AVMetadataObjectTypeCode93Code:@"code_93", AVMetadataObjectTypeEAN13Code:@"ean_13", AVMetadataObjectTypeEAN8Code:@"ean_8", AVMetadataObjectTypeUPCECode:@"upc_e", AVMetadataObjectTypeInterleaved2of5Code:@"itf", AVMetadataObjectTypeITF14Code:@"itf"}];
    if (@available(iOS 15.4, *)) formats[AVMetadataObjectTypeCodabarCode] = @"codabar";
  }
  NSMutableArray *available = [NSMutableArray new];
  for (NSString *type in formats) if ([output.availableMetadataObjectTypes containsObject:type]) [available addObject:type];
  if (!available.count) { [self.session commitConfiguration]; [self fail:@"UNSUPPORTED" message:@"The camera supports none of the requested code formats."]; return; }
  self.formats = formats; output.metadataObjectTypes = available;
  [output setMetadataObjectsDelegate:self queue:dispatch_get_main_queue()]; [self.session commitConfiguration];
  dispatch_async(dispatch_get_main_queue(), ^{ if (!self.closing) [self.view setNeedsLayout]; });
  if (!self.closing) [self.session startRunning];
}
- (void)captureOutput:(AVCaptureOutput *)output didOutputMetadataObjects:(NSArray<__kindof AVMetadataObject *> *)objects fromConnection:(AVCaptureConnection *)connection {
  if (self.closing || self.albumInFlight) return;
  for (AVMetadataObject *object in objects) {
    if (![object isKindOfClass:AVMetadataMachineReadableCodeObject.class]) continue;
    NSString *format = self.formats[object.type]; NSString *value = ((AVMetadataMachineReadableCodeObject *)object).stringValue;
    if (!format || !value.length) continue;
    if (value.length > 65536) { if (self.finished) self.finished(nil, @"RESOURCE_EXHAUSTED", @"Code text exceeds 65536 characters."); return; }
    if (self.finished) self.finished(@{@"result":value, @"scanType":[format isEqual:@"qr_code"] ? @"qrCode" : @"barCode", @"format":format}, nil, nil);
    return;
  }
}
- (void)stop:(dispatch_block_t)completion {
  self.closing = YES; self.finished = nil; self.closeCompletion = completion;
  [self.hintTimer invalidate]; self.hintTimer = nil; [self.albumProgress cancel];
  [NSNotificationCenter.defaultCenter removeObserver:self]; [self dismissAlbum];
  dispatch_async(self.queue, ^{
    [self changeTorch:NO];
    if (self.observingTorch) { [self.device removeObserver:self forKeyPath:@"torchActive" context:MizarScannerTorchObservation]; [self.device removeObserver:self forKeyPath:@"torchAvailable" context:MizarScannerTorchObservation]; self.observingTorch = NO; }
    [self.output setMetadataObjectsDelegate:nil queue:NULL]; [self.session stopRunning];
    for (AVCaptureInput *input in self.session.inputs) [self.session removeInput:input];
    for (AVCaptureOutput *output in self.session.outputs) [self.session removeOutput:output];
    self.device = nil;
    dispatch_async(dispatch_get_main_queue(), ^{ self.sessionStopped = YES; [self dismissAlbum]; [self completeStopIfReady]; });
  });
}
- (void)dealloc { [NSNotificationCenter.defaultCenter removeObserver:self]; }
@end

#endif
#if MIZAR_MODULE_CAMERA || MIZAR_MODULE_SCAN
@interface MizarCaptureService () <UIImagePickerControllerDelegate, UINavigationControllerDelegate>
@property(nonatomic, readwrite, copy) NSString *requestId;
@property(nonatomic, strong) UIViewController *controller;
@property(nonatomic, strong) NSTimer *timer;
@property(nonatomic, copy) void (^completion)(NSData *, NSDictionary *, NSString *, NSString *);
@property(atomic, assign) BOOL terminal;
@property(nonatomic, assign) BOOL started;
@property(nonatomic, assign) BOOL encoding;
@property(nonatomic, assign) BOOL video;
@property(nonatomic, assign) NSTimeInterval maxDuration;
@property(nonatomic, assign) BOOL authorizationPending;
@property(nonatomic, assign) BOOL workPending;
@property(nonatomic, assign) BOOL presentationPending;
@property(nonatomic, assign) BOOL cleanupStarted;
@property(nonatomic, assign) BOOL uiClosed;
@property(nonatomic, assign) BOOL completed;
@property(nonatomic, strong) NSData *pendingPhoto;
@property(nonatomic, strong) NSDictionary *pendingResult;
@property(nonatomic, copy) NSString *pendingCode;
@property(nonatomic, copy) NSString *pendingMessage;
@property(nonatomic, strong) NSURL *copiedVideoURL;
@property(nonatomic, strong) NSArray<NSURL *> *failedCleanupURLs;
@property(nonatomic, strong) AVURLAsset *videoAsset;
- (void)completeIfReady;
- (void)beginCloseUI;
@end
#endif

// Main-thread owned process-wide lease: different Lynx modules cannot start or
// stop each other's camera. It is retained until the actual camera teardown.
static MizarCaptureService *MizarActiveCapture;
static id MizarActivePicker;
@implementation MizarCaptureService
+ (BOOL)acquirePicker:(id)owner { if (MizarActiveCapture || MizarActivePicker) return NO; MizarActivePicker = owner; return YES; }
+ (void)releasePicker:(id)owner { if (MizarActivePicker == owner) MizarActivePicker = nil; }
#if MIZAR_MODULE_CAMERA || MIZAR_MODULE_SCAN
- (void)startFrom:(UIViewController *)presenter requestId:(NSString *)requestId scan:(BOOL)scan scanTypes:(NSArray<NSString *> *)scanTypes timeout:(NSTimeInterval)timeout completion:(void (^)(NSData *, NSDictionary *, NSString *, NSString *))completion {
  [self startFrom:presenter requestId:requestId scan:scan scanTypes:scanTypes video:NO maxDuration:10 timeout:timeout completion:completion];
}
- (void)authorize:(AVMediaType)type completion:(void (^)(BOOL))completion {
  if (self.terminal) { [self completeIfReady]; return; }
  AVAuthorizationStatus status = [AVCaptureDevice authorizationStatusForMediaType:type];
  if (status != AVAuthorizationStatusNotDetermined) { completion(status == AVAuthorizationStatusAuthorized); return; }
  self.authorizationPending = YES;
  __weak typeof(self) weakSelf = self;
  [AVCaptureDevice requestAccessForMediaType:type completionHandler:^(BOOL granted) {
    dispatch_async(dispatch_get_main_queue(), ^{
      MizarCaptureService *owner = weakSelf;
      if (!owner) return;
      owner.authorizationPending = NO;
      if (owner.terminal) { [owner completeIfReady]; return; }
      completion(granted);
    });
  }];
}
- (void)startFrom:(UIViewController *)presenter requestId:(NSString *)requestId scan:(BOOL)scan scanTypes:(NSArray<NSString *> *)scanTypes video:(BOOL)video maxDuration:(NSTimeInterval)duration timeout:(NSTimeInterval)timeout completion:(void (^)(NSData *, NSDictionary *, NSString *, NSString *))completion {
  if (self.started) { completion(nil, nil, @"RESOURCE_EXHAUSTED", @"Capture service is already in use."); return; }
  self.started = YES; self.requestId = requestId; self.completion = completion; self.video = video; self.maxDuration = duration;
#if !MIZAR_MODULE_SCAN
  if (scan) { [self finish:nil result:nil code:@"UNSUPPORTED" message:@"Scan module is not included in this build."]; return; }
#endif
#if !MIZAR_MODULE_CAMERA
  if (!scan) { [self finish:nil result:nil code:@"UNSUPPORTED" message:@"Camera module is not included in this build."]; return; }
#endif
  if ((video && (scan || !isfinite(duration) || duration != floor(duration) || duration < 3 || duration > 60)) || !isfinite(timeout) || timeout <= 0 || timeout > 600) { [self finish:nil result:nil code:@"INVALID_ARGUMENT" message:@"Invalid capture duration or timeout."]; return; }
  if (MizarActiveCapture || MizarActivePicker) { [self finish:nil result:nil code:@"RESOURCE_EXHAUSTED" message:@"Another camera or picker session is active."]; return; }
  if (!MizarSceneIsForeground(presenter.view) || presenter.presentedViewController) { [self finish:nil result:nil code:@"CANCELLED" message:@"Capture requires an active foreground host."]; return; }
  if (![UIImagePickerController isSourceTypeAvailable:UIImagePickerControllerSourceTypeCamera]) { [self finish:nil result:nil code:@"UNSUPPORTED" message:@"Camera capture is unavailable on this device."]; return; }
#if MIZAR_MODULE_CAMERA
  if (video && ![[UIImagePickerController availableMediaTypesForSourceType:UIImagePickerControllerSourceTypeCamera] containsObject:UTTypeMovie.identifier]) { [self finish:nil result:nil code:@"UNSUPPORTED" message:@"Camera movie capture is unavailable on this device."]; return; }
#endif
  MizarActiveCapture = self;
  [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(background:) name:UISceneDidEnterBackgroundNotification object:MizarSceneForView(presenter.view)];
  __weak typeof(self) weakSelf = self;
  self.timer = [NSTimer scheduledTimerWithTimeInterval:timeout repeats:NO block:^(NSTimer *timer) { [weakSelf finish:nil result:nil code:@"TIMEOUT" message:@"Capture timed out."]; }];
  void (^present)(void) = ^{
    dispatch_async(dispatch_get_main_queue(), ^{
      MizarCaptureService *owner = weakSelf;
      if (!owner || owner.terminal) return;
      if (!MizarSceneIsForeground(presenter.view) || presenter.presentedViewController) { [owner cancel]; return; }
#if MIZAR_MODULE_SCAN
      if (scan) {
        MizarScannerController *controller = [MizarScannerController new]; controller.scanTypes = scanTypes; controller.allowAlbum = owner.scanAllowsAlbum;
        controller.finished = ^(NSDictionary *result, NSString *code, NSString *message) { [weakSelf finish:nil result:result code:code message:message]; };
        owner.controller = controller;
      }
#endif
#if MIZAR_MODULE_CAMERA
      if (!scan) {
        UIImagePickerController *controller = [UIImagePickerController new]; controller.sourceType = UIImagePickerControllerSourceTypeCamera;
        if (video) {
          controller.mediaTypes = @[UTTypeMovie.identifier]; controller.cameraCaptureMode = UIImagePickerControllerCameraCaptureModeVideo;
          controller.videoMaximumDuration = duration; controller.videoQuality = UIImagePickerControllerQualityTypeMedium;
        } else { controller.mediaTypes = @[UTTypeImage.identifier]; controller.cameraCaptureMode = UIImagePickerControllerCameraCaptureModePhoto; }
        // Preserve Apple's real shutter, lens, recording and confirmation UI.
        // No cameraOverlayView / hidden controls or a second capture lifecycle.
        controller.overrideUserInterfaceStyle = UIUserInterfaceStyleDark;
        controller.modalPresentationCapturesStatusBarAppearance = YES;
        controller.navigationBar.barStyle = UIBarStyleBlack; controller.navigationBar.tintColor = UIColor.whiteColor;
        controller.delegate = owner; controller.modalPresentationStyle = UIModalPresentationFullScreen; owner.controller = controller;
      }
#endif
      owner.presentationPending = YES;
      @try {
        [presenter presentViewController:owner.controller animated:YES completion:^{
          owner.presentationPending = NO;
          if (owner.terminal) [owner beginCloseUI];
          [owner completeIfReady];
        }];
      } @catch (NSException *exception) {
        owner.presentationPending = NO;
        [owner finish:nil result:nil code:@"SYSTEM_ERROR" message:@"Camera interface could not be presented."];
      }
    });
  };
  [self authorize:AVMediaTypeVideo completion:^(BOOL granted) {
    MizarCaptureService *owner = weakSelf;
    if (!owner || owner.terminal) return;
    if (!granted) { [owner finish:nil result:nil code:@"PERMISSION_DENIED" message:@"Camera permission was denied."]; return; }
#if MIZAR_MODULE_CAMERA
    if (!video) { present(); return; }
    // Photo/scanner never enter this branch. Denied audio is not silent video.
    [owner authorize:AVMediaTypeAudio completion:^(BOOL microphone) {
      if (!microphone) [weakSelf finish:nil result:nil code:@"PERMISSION_DENIED" message:@"Microphone permission was denied."];
      else present();
    }];
#else
    present();
#endif
  }];
}
#if MIZAR_MODULE_CAMERA
- (void)imagePickerControllerDidCancel:(UIImagePickerController *)picker { [self cancel]; }
- (void)imagePickerController:(UIImagePickerController *)picker didFinishPickingMediaWithInfo:(NSDictionary<UIImagePickerControllerInfoKey,id> *)info {
  if (picker != self.controller || self.terminal || self.encoding) return; self.encoding = YES;
  if (self.video) {
    NSURL *source = info[UIImagePickerControllerMediaURL];
    NSString *type = info[UIImagePickerControllerMediaType];
    if (![source isKindOfClass:NSURL.class] || !source.isFileURL || ![type isKindOfClass:NSString.class] || ![[UTType typeWithIdentifier:type] conformsToType:UTTypeMovie]) { [self finish:nil result:nil code:@"MEDIA_ERROR" message:@"Camera returned no movie."]; return; }
    NSURL *directory = self.ownedMediaDirectory;
    self.workPending = YES;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
      NSDictionary *copy = [MizarCaptureVideo copySource:source intoDirectory:directory identifier:self.ownedResourceIdentifier maximum:self.videoByteBudget ?: (50ULL*1024*1024) cancelled:^BOOL { return self.terminal; } cleanupFilesystem:(id<MizarCaptureCleanupFilesystem>)NSFileManager.defaultManager];
      dispatch_async(dispatch_get_main_queue(), ^{
        self.copiedVideoURL = copy[@"ownedURL"];
        self.failedCleanupURLs = copy[@"cleanupURLs"];
        if (self.terminal) { self.workPending = NO; [self completeIfReady]; return; }
        if (copy[@"error"]) { self.workPending = NO; [self finish:nil result:nil code:copy[@"error"][@"code"] message:copy[@"error"][@"message"]]; return; }
        AVURLAsset *asset = [AVURLAsset URLAssetWithURL:self.copiedVideoURL options:@{AVURLAssetPreferPreciseDurationAndTimingKey:@YES, AVURLAssetReferenceRestrictionsKey:@(AVAssetReferenceRestrictionForbidAll)}];
        self.videoAsset = asset;
        [asset loadValuesAsynchronouslyForKeys:@[@"duration", @"tracks"] completionHandler:^{
          dispatch_async(dispatch_get_main_queue(), ^{
            if (self.terminal) { self.workPending = NO; self.videoAsset = nil; [self completeIfReady]; return; }
            BOOL loaded = [asset statusOfValueForKey:@"duration" error:NULL] == AVKeyValueStatusLoaded && [asset statusOfValueForKey:@"tracks" error:NULL] == AVKeyValueStatusLoaded;
            NSTimeInterval seconds = loaded ? CMTimeGetSeconds(asset.duration) : NAN;
            NSArray *videoTracks = loaded ? [asset tracksWithMediaType:AVMediaTypeVideo] : @[];
            NSArray *audioTracks = loaded ? [asset tracksWithMediaType:AVMediaTypeAudio] : @[];
            AVAssetTrack *track = videoTracks.firstObject;
            if (!loaded || !track || !audioTracks.count) { self.workPending = NO; self.videoAsset = nil; [self finish:nil result:nil code:@"MEDIA_ERROR" message:@"Recorded video media tracks were invalid."]; return; }
            // ObjC asynchronous key loading is available below the iOS 15
            // baseline; no iOS 16+ Swift async property is required.
            [track loadValuesAsynchronouslyForKeys:@[@"naturalSize", @"preferredTransform"] completionHandler:^{
              dispatch_async(dispatch_get_main_queue(), ^{
                self.workPending = NO; self.videoAsset = nil;
                if (self.terminal) { [self completeIfReady]; return; }
                BOOL geometryLoaded = [track statusOfValueForKey:@"naturalSize" error:NULL] == AVKeyValueStatusLoaded && [track statusOfValueForKey:@"preferredTransform" error:NULL] == AVKeyValueStatusLoaded;
                CGSize natural = geometryLoaded ? track.naturalSize : CGSizeZero;
                NSDictionary *raw = [MizarCaptureVideo metadataDuration:seconds width:natural.width height:natural.height maximum:self.maxDuration hasVideo:geometryLoaded hasAudio:audioTracks.count > 0];
                CGRect displayed = geometryLoaded ? CGRectApplyAffineTransform(CGRectMake(0, 0, natural.width, natural.height), track.preferredTransform) : CGRectZero;
                NSDictionary *metadata = [MizarCaptureVideo metadataDuration:seconds width:fabs(displayed.size.width) height:fabs(displayed.size.height) maximum:self.maxDuration hasVideo:geometryLoaded hasAudio:audioTracks.count > 0];
                if (raw[@"error"] || metadata[@"error"]) { [self finish:nil result:nil code:@"MEDIA_ERROR" message:@"Recorded video duration or dimensions were invalid."]; return; }
                NSMutableDictionary *recording = [copy mutableCopy]; [recording addEntriesFromDictionary:metadata[@"data"]];
                [self finish:nil result:recording code:nil message:nil];
              });
            }];
          });
        }];
      });
    });
    return;
  }
  UIImage *image = info[UIImagePickerControllerOriginalImage];
  if (![image isKindOfClass:UIImage.class] || !image.CGImage) { [self finish:nil result:nil code:@"MEDIA_ERROR" message:@"Camera returned no image."]; return; }
  size_t width = CGImageGetWidth(image.CGImage), height = CGImageGetHeight(image.CGImage);
  if (!width || !height || width > 24000000 / height) { [self finish:nil result:nil code:@"RESOURCE_EXHAUSTED" message:@"Camera image exceeds 24 megapixels."]; return; }
  self.workPending = YES;
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSData *data = self.terminal ? nil : UIImageJPEGRepresentation(image, 0.9);
    dispatch_async(dispatch_get_main_queue(), ^{
      self.workPending = NO;
      if (self.terminal) { [self completeIfReady]; return; }
      if (!data.length || data.length > 50ULL * 1024 * 1024) [self finish:nil result:nil code:data.length ? @"RESOURCE_EXHAUSTED" : @"MEDIA_ERROR" message:@"Unable to encode camera image within 50 MiB."];
      else [self finish:data result:nil code:nil message:nil];
    });
  });
}
#endif
- (void)finish:(NSData *)photo result:(NSDictionary *)result code:(NSString *)code message:(NSString *)message {
  if (self.terminal) return; self.terminal = YES; [self.timer invalidate]; self.timer = nil;
  if (code) [self.videoAsset cancelLoading];
  self.pendingPhoto = photo; self.pendingResult = result; self.pendingCode = code; self.pendingMessage = message;
  [self beginCloseUI]; [self completeIfReady];
}
- (void)beginCloseUI {
  if (!self.terminal || self.presentationPending || self.cleanupStarted) return;
  self.cleanupStarted = YES;
  void (^closed)(void) = ^{
    UIViewController *controller = self.controller; self.controller = nil;
#if MIZAR_MODULE_CAMERA
    if ([controller isKindOfClass:UIImagePickerController.class]) {
      if (self.video && self.pendingCode) [(UIImagePickerController *)controller stopVideoCapture];
      ((UIImagePickerController *)controller).delegate = nil;
    }
#endif
    void (^complete)(void) = ^{ self.uiClosed = YES; [self completeIfReady]; };
    if (controller.presentingViewController) [controller dismissViewControllerAnimated:NO completion:complete]; else complete();
  };
#if MIZAR_MODULE_SCAN
  if ([self.controller isKindOfClass:MizarScannerController.class]) [(MizarScannerController *)self.controller stop:closed]; else
#endif
  closed();
}
- (void)completeIfReady {
  if (!MizarCaptureCanFinalize(self.terminal, self.completed, self.authorizationPending, self.workPending, self.presentationPending, self.uiClosed)) return;
  self.completed = YES;
  [NSNotificationCenter.defaultCenter removeObserver:self];
  NSMutableArray *cleanup = [self.failedCleanupURLs mutableCopy] ?: [NSMutableArray new];
  if (self.pendingCode && self.copiedVideoURL && ![cleanup containsObject:self.copiedVideoURL]) [cleanup addObject:self.copiedVideoURL];
  NSArray *retained = [MizarCaptureVideo cleanupFiles:cleanup filesystem:(id<MizarCaptureCleanupFilesystem>)NSFileManager.defaultManager];
  NSMutableDictionary *result = [self.pendingResult mutableCopy] ?: [NSMutableDictionary new];
  if (retained.count) {
    result[@"cleanupURLs"] = retained;
    if (!self.pendingCode) self.pendingCode = @"MEDIA_ERROR";
    self.pendingMessage = [(self.pendingMessage ?: @"Capture failed.") stringByAppendingString:@" Owned file cleanup is pending."];
  } else [result removeObjectForKey:@"cleanupURLs"];
  if (MizarActiveCapture == self) MizarActiveCapture = nil;
  void (^reply)(NSData *, NSDictionary *, NSString *, NSString *) = self.completion; self.completion = nil;
  // Hand unresolved owned URLs to the existing runtime ledger before forgetting
  // them here. UIKit's original temporary URL never enters this cleanup list.
  if (reply) reply(self.pendingPhoto, result.count ? result : nil, self.pendingCode, self.pendingMessage);
  self.copiedVideoURL = nil; self.failedCleanupURLs = nil; self.pendingPhoto = nil; self.pendingResult = nil;
}
- (void)background:(NSNotification *)notification { [self cancel]; }
- (void)cancel {
  if (self.terminal && !self.completed && !self.pendingCode) { self.pendingCode = @"CANCELLED"; self.pendingMessage = @"Capture was cancelled."; self.pendingPhoto = nil; self.pendingResult = nil; [self completeIfReady]; return; }
  [self finish:nil result:nil code:@"CANCELLED" message:@"Capture was cancelled."];
}
- (void)dispose { [self cancel]; }
- (void)dealloc { [NSNotificationCenter.defaultCenter removeObserver:self]; }
#else
- (void)cancel {}
- (void)dispose {}
#endif
@end
