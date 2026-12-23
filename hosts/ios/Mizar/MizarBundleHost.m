#import "MizarBundleHost.h"
#import "MizarBundleUpdater.h"
#import "MizarHostConfig.h"
#import "MizarBundleHostPolicy.h"
#import "MizarSceneLifecycle.h"
#import <Lynx/LynxView.h>
#import <QuartzCore/QuartzCore.h>
#include <math.h>
static NSMapTable *MizarBundlePorts;
static NSDictionary *BundleHostFailure(NSString *code) { return @{@"data":NSNull.null, @"error":@{@"code":code, @"message":@"Bundle transition could not complete safely."}}; }
// 换包时旧 Lynx 视图会被释放。快照上的阻塞提示不依赖任一 JS 运行时。
@interface MizarRefreshLoading : UIView
@property(nonatomic, strong) UIView *card;
@property(nonatomic, strong) UILabel *label;
@property(nonatomic, copy) NSArray<CALayer *> *dots;
- (void)show;
- (void)showSlow;
- (void)stop;
@end

@implementation MizarRefreshLoading
- (instancetype)initWithFrame:(CGRect)frame {
  if ((self = [super initWithFrame:frame])) {
    self.userInteractionEnabled = NO;
    self.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    self.hidden = YES;
    self.backgroundColor = [UIColor colorWithRed:24/255.0 green:26/255.0 blue:31/255.0 alpha:.24];
    _card = [[UIView alloc] initWithFrame:CGRectMake(0, 0, 152, 98)];
    _card.layer.cornerRadius = 18;
    _card.backgroundColor = [UIColor colorWithRed:34/255.0 green:36/255.0 blue:42/255.0 alpha:.94];
    [self addSubview:_card];
    // 上下 12，动画区 42，间距 8，标题 24。与阻塞请求共用视觉规格。
    _dots = @[[CALayer layer], [CALayer layer], [CALayer layer]];
    NSInteger index = 0;
    for (CALayer *dot in _dots) {
      dot.bounds = CGRectMake(0, 0, 8, 8);
      dot.position = CGPointMake(62 + 14 * index++, 33);
      dot.cornerRadius = 4;
      dot.backgroundColor = [UIColor colorWithRed:1 green:155/255.0 blue:162/255.0 alpha:1].CGColor;
      [_card.layer addSublayer:dot];
    }
    _label = [[UILabel alloc] initWithFrame:CGRectMake(12, 62, 128, 24)];
    _label.text = @"正在加载内容";
    _label.textColor = UIColor.whiteColor;
    _label.textAlignment = NSTextAlignmentCenter;
    _label.font = [UIFont systemFontOfSize:14 weight:UIFontWeightMedium];
    [_card addSubview:_label];
  }
  return self;
}
- (void)layoutSubviews {
  [super layoutSubviews];
  self.card.center = CGPointMake(CGRectGetMidX(self.bounds), CGRectGetMidY(self.bounds));
}
- (void)show {
  self.hidden = NO;
  if (UIAccessibilityIsReduceMotionEnabled()) return;
  CABasicAnimation *opacity = [CABasicAnimation animationWithKeyPath:@"opacity"];
  opacity.fromValue = @0.35;
  opacity.toValue = @1;
  CABasicAnimation *scale = [CABasicAnimation animationWithKeyPath:@"transform.scale"];
  scale.fromValue = @0.72;
  scale.toValue = @1;
  CAAnimationGroup *pulse = [CAAnimationGroup animation];
  pulse.animations = @[opacity, scale];
  pulse.duration = opacity.duration = scale.duration = 1.05 / 2;
  pulse.autoreverses = YES;
  pulse.repeatCount = HUGE_VALF;
  pulse.timingFunction = [CAMediaTimingFunction functionWithName:kCAMediaTimingFunctionEaseInEaseOut];
  pulse.fillMode = kCAFillModeBackwards;
  CFTimeInterval start = CACurrentMediaTime();
  for (CALayer *dot in self.dots) {
    pulse.beginTime = [dot convertTime:start fromLayer:nil];
    [dot addAnimation:pulse forKey:@"pulse"];
    start += .16;
  }
}
- (void)showSlow {
  self.label.text = @"加载较慢，请稍候";
}
- (void)stop {
  for (CALayer *dot in self.dots) [dot removeAnimationForKey:@"pulse"];
  [self removeFromSuperview];
}
@end

@class MizarBundleHost;
@interface MizarBundleDisplayProxy : NSObject
@property(nonatomic, weak) MizarBundleHost *owner;
- (void)frame:(CADisplayLink *)display;
@end
@interface MizarBundleHost ()
@property(nonatomic, weak) id<MizarBundleHostDelegate> delegate;
@property(nonatomic, weak) id ports;
@property(nonatomic, weak) LynxView *owner;
@property(nonatomic, strong) MizarBundleUpdater *updater;
@property(nonatomic, strong) UIView *cover;
@property(nonatomic) BOOL preservingPage;
@property(nonatomic, strong) UIActivityIndicatorView *loading;
@property(nonatomic, strong) MizarRefreshLoading *refreshLoading;
@property(nonatomic, strong) UIButton *retry;
@property(nonatomic, copy) NSDictionary *resume;
@property(nonatomic, strong) CADisplayLink *displayLink;
@property(nonatomic, strong) MizarBundleDisplayProxy *displayProxy;
@property(nonatomic, strong) MizarBundleBootGate *gate;
@property(nonatomic, strong) NSMutableArray *bootReplies;
@property(nonatomic, strong) NSMutableArray *startupReplies;
@property(nonatomic, strong) NSMutableArray *previewReplies;
@property(nonatomic, strong) NSTimer *bootTimer;
@property(nonatomic) NSUInteger revision;
@property(nonatomic) BOOL disposed, waitingForeground;
@property(nonatomic) BOOL startupReady, startupReleased, startupFailed, coverReleasePending;
@property(nonatomic) CFTimeInterval coverRemovedAt;
@property(nonatomic) BOOL previewRequested, previewReleased, previewReleasePending;
@property(nonatomic) CFTimeInterval previewFirstFrame, previewRemovedAt;
#if DEBUG
@property(nonatomic) BOOL developmentMode;
#endif
- (void)frame:(CADisplayLink *)display;
@end
@implementation MizarBundleDisplayProxy
- (void)frame:(CADisplayLink *)display { [self.owner frame:display]; }
@end
@implementation MizarBundleHost
- (instancetype)initWithDelegate:(id<MizarBundleHostDelegate>)delegate {
  if ((self = [super init])) {
    self.delegate = delegate; self.gate = [MizarBundleBootGate new]; self.bootReplies = [NSMutableArray new]; self.startupReplies = [NSMutableArray new]; self.previewReplies = [NSMutableArray new];
    BOOL updating = [MizarHostConfig bundleBaseURL].length > 0;
#if DEBUG
    if ([NSProcessInfo.processInfo.environment[@"MIZAR_DEV_BUNDLE_URL"] length]) updating = NO;
#endif
    if (updating) { self.updater = MizarBundleUpdater.shared; [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(ready:) name:MizarBundleReadyNotification object:self.updater]; }
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(active:) name:UISceneDidActivateNotification object:nil];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(background:) name:UISceneDidEnterBackgroundNotification object:nil];
  } return self;
}
- (BOOL)allowsUpdates {
#if DEBUG
  if (self.developmentMode) return NO;
#endif
  return self.updater != nil;
}
+ (instancetype)hostForPorts:(id)ports { MizarBundleHost *host = [MizarBundlePorts objectForKey:ports]; return host.allowsUpdates && !host.disposed && host.ports == ports ? host : nil; }
+ (instancetype)startupHostForPorts:(id)ports { MizarBundleHost *host = [MizarBundlePorts objectForKey:ports]; return host && !host.disposed && host.ports == ports ? host : nil; }
- (void)bindPorts:(id)ports view:(LynxView *)view {
  if (!MizarBundlePorts) MizarBundlePorts = [NSMapTable weakToWeakObjectsMapTable];
  if (self.ports && [MizarBundlePorts objectForKey:self.ports] == self) [MizarBundlePorts removeObjectForKey:self.ports];
  self.ports = ports; self.owner = view; [MizarBundlePorts setObject:self forKey:ports];
}
- (BOOL)current:(LynxView *)view { return !self.disposed && view != nil && self.owner == view && [self.delegate bundleCurrentView] == view; }
- (BOOL)visible { return [self current:self.owner] && [self.delegate bundleHostVisible] && MizarSceneIsActive(self.owner); }
- (void)ready:(NSNotification *)notification { if (self.allowsUpdates && [self current:self.owner]) [self.owner sendGlobalEvent:@"MizarBundleReady" withParams:@[]]; }
- (void)settleBoot:(NSDictionary *)value { NSArray *replies = self.bootReplies.copy; [self.bootReplies removeAllObjects]; for (void (^reply)(NSDictionary *) in replies) reply(value); }
- (void)settleStartup:(NSDictionary *)value { NSArray *replies = self.startupReplies.copy; [self.startupReplies removeAllObjects]; for (void (^reply)(NSDictionary *) in replies) reply(value); }
- (void)settlePreview:(NSDictionary *)value { NSArray *replies = self.previewReplies.copy; [self.previewReplies removeAllObjects]; for (void (^reply)(NSDictionary *) in replies) reply(value); }
- (void)startBootTimer {
  [self.bootTimer invalidate]; self.waitingForeground = NO; NSUInteger revision = self.revision; __weak typeof(self) weak = self;
  self.bootTimer = [NSTimer scheduledTimerWithTimeInterval:8 repeats:NO block:^(NSTimer *timer) {
    MizarBundleHost *owner = weak; if (!owner || revision != owner.revision || ![owner current:owner.owner]) return;
    owner.bootTimer = nil;
    if (![owner visible]) { owner.waitingForeground = YES; return; }
    [owner failed:owner.owner];
  }];
}
- (void)background:(NSNotification *)notification {
  if (!MizarSceneNotificationOwnsView(notification, self.owner) || ![self current:self.owner]) return;
  if (self.allowsUpdates && self.startupReleased) [self.gate enteredBackground];
}
- (void)active:(NSNotification *)notification {
  if (!MizarSceneNotificationOwnsView(notification, self.owner) || ![self current:self.owner]) return;
  self.previewFirstFrame = 0;
  if (self.waitingForeground) [self startBootTimer];
  if ([self.gate consumeForegroundReturn] && self.allowsUpdates) [self.updater returnedToForeground];
}
- (void)started:(LynxView *)view {
  [self settleBoot:BundleHostFailure(@"CANCELLED")]; [self settleStartup:BundleHostFailure(@"CANCELLED")]; [self.displayLink invalidate]; self.displayLink = nil;
  [self settlePreview:BundleHostFailure(@"CANCELLED")];
  self.previewRequested = NO; self.previewReleased = NO; self.previewReleasePending = NO; self.previewFirstFrame = 0;
  self.startupReady = NO; self.startupReleased = NO; self.startupFailed = NO; self.coverReleasePending = NO;
  self.owner = view; self.revision++; [self.gate resetRequiringFrontend:self.allowsUpdates]; [self startBootTimer];
}
- (void)firstScreen:(LynxView *)view { if ([self current:view]) { self.gate.layoutReady = YES; [self awaitFrames]; } }
- (void)failed:(LynxView *)view {
  if (![self current:view]) return; self.revision++; [self.bootTimer invalidate]; self.bootTimer = nil; [self.displayLink invalidate]; self.displayLink = nil;
  self.startupFailed = YES; self.coverReleasePending = NO; [self settleBoot:BundleHostFailure(@"MEDIA_ERROR")]; [self settleStartup:BundleHostFailure(@"MEDIA_ERROR")];
  self.previewReleasePending = NO; [self settlePreview:BundleHostFailure(@"MEDIA_ERROR")];
#if DEBUG
  if (self.developmentMode && [self.delegate bundleDevelopmentFailed]) { [self.delegate rebuildBundleView]; return; }
#endif
  if (self.allowsUpdates && [self.updater rollbackUnbootedBundleWithReason:@"load-failure"]) [self.delegate rebuildBundleView];
  else { if (!self.cover) [self showColdLoading]; [self stopRefreshLoading]; [self.loading stopAnimating]; self.retry.hidden = NO; }
}
- (void)retryCurrent {
  if (self.disposed || !self.cover) return;
  self.retry.hidden = YES;
  if (self.preservingPage) [self startRefreshLoading];
  else [self.loading startAnimating];
  [self.delegate rebuildBundleView];
}
- (void)awaitFrames {
  if (![self current:self.owner] || self.startupFailed || !self.gate.layoutReady || self.displayLink) return;
  // 冷启动可先展示骨架。热切换保留旧页面，直到新业务帧确认，不让启动骨架抢先撤掉快照。
  if (![self businessFrameReady] && (self.preservingPage || !self.previewRequested || self.previewReleased)) return;
  self.displayProxy = [MizarBundleDisplayProxy new]; self.displayProxy.owner = self;
  self.displayLink = [CADisplayLink displayLinkWithTarget:self.displayProxy selector:@selector(frame:)]; [self.displayLink addToRunLoop:NSRunLoop.mainRunLoop forMode:NSRunLoopCommonModes];
}
- (BOOL)businessFrameReady { return self.startupReady && (!self.gate.requiresFrontend || self.gate.frontendReady); }
- (BOOL)previewGeometry {
  CGSize size = self.owner.bounds.size;
  return self.owner.window && !self.owner.hidden && self.owner.alpha > 0 && isfinite(size.width) && isfinite(size.height) && size.width >= 1 && size.height >= 1;
}
- (void)frame:(CADisplayLink *)display {
  if (display != self.displayLink) { [display invalidate]; return; }
  if (![self current:self.owner]) { [display invalidate]; self.displayLink = nil; return; }
  if (self.previewReleasePending) {
    if (![self visible] || ![self previewGeometry] || display.timestamp <= self.previewRemovedAt) return;
    self.previewReleasePending = NO; self.previewReleased = YES; [self settlePreview:@{@"data":NSNull.null}];
    if (![self businessFrameReady]) { [display invalidate]; self.displayLink = nil; self.displayProxy = nil; return; }
  }
  if (![self businessFrameReady]) {
    // 首屏壳仅解除遮罩：不调用启动记账，不确认缓存，不取消业务启动超时。
    if (!self.previewRequested || self.previewReleased || ![self visible] || ![self previewGeometry]) { self.previewFirstFrame = 0; return; }
    if (self.previewFirstFrame <= 0) { self.previewFirstFrame = display.timestamp; return; }
    if (display.timestamp <= self.previewFirstFrame) return;
    [self removeCover]; self.previewRemovedAt = display.timestamp; self.previewReleasePending = YES; return;
  }
  if (self.coverReleasePending) {
    // A subsequent visible display tick proves the removal transaction had a
    // frame to present; never start the frontend countdown under this cover.
    if (![self visible] || display.timestamp <= self.coverRemovedAt) return;
    self.coverReleasePending = NO; self.startupReleased = YES;
    [display invalidate]; self.displayLink = nil; self.displayProxy = nil; [self.bootTimer invalidate]; self.bootTimer = nil; self.revision++;
    [self settleStartup:@{@"data":NSNull.null}]; self.previewReleased = YES; [self settlePreview:@{@"data":NSNull.null}];
    if (self.allowsUpdates && self.startupReleased && [self visible]) [self.updater checkAfterFirstScreen];
    return;
  }
  if (![self.gate displayAt:display.timestamp visible:[self visible]]) return;
  if (self.allowsUpdates && ![self.updater reportBooted]) { [self settleBoot:BundleHostFailure(@"SYSTEM_ERROR")]; [self settleStartup:BundleHostFailure(@"SYSTEM_ERROR")]; [display invalidate]; self.displayLink = nil; [self.delegate rebuildBundleView]; return; }
#if DEBUG
  if (self.developmentMode) [self.delegate bundleDevelopmentRendered];
#endif
  [self settleBoot:@{@"data":NSNull.null}]; self.resume = nil; [self removeCover];
  self.coverRemovedAt = display.timestamp; self.coverReleasePending = YES;
}
- (void)makeCoverWithContent:(UIView *)content {
  UIView *container = [self.delegate bundleContainer]; self.cover = [[UIView alloc] initWithFrame:container.bounds]; self.cover.backgroundColor = UIColor.whiteColor; self.cover.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
  if (content) { content.frame = self.cover.bounds; content.autoresizingMask = self.cover.autoresizingMask; [self.cover addSubview:content]; }
  self.retry = [UIButton buttonWithType:UIButtonTypeSystem];
  [self.retry setTitle:@"加载失败，重试" forState:UIControlStateNormal];
  self.retry.frame = CGRectMake(0, 0, 180, 48);
  self.retry.center = CGPointMake(CGRectGetMidX(self.cover.bounds), CGRectGetMidY(self.cover.bounds));
  self.retry.autoresizingMask = UIViewAutoresizingFlexibleLeftMargin | UIViewAutoresizingFlexibleRightMargin | UIViewAutoresizingFlexibleTopMargin | UIViewAutoresizingFlexibleBottomMargin;
  self.retry.hidden = YES;
  [self.retry addTarget:self action:@selector(retryCurrent) forControlEvents:UIControlEventTouchUpInside];
  [self.cover addSubview:self.retry];
  [container addSubview:self.cover];
}
- (void)showColdLoading {
  if (self.cover) return;
  // Reuse the system launch view's real 112pt constraints and positioning.
  // A separately sized logo creates a visible second splash on handoff.
  UIViewController *launch = [[UIStoryboard storyboardWithName:@"LaunchScreen" bundle:NSBundle.mainBundle] instantiateInitialViewController];
  [self makeCoverWithContent:launch.view]; [self.cover layoutIfNeeded];
  self.loading = [[UIActivityIndicatorView alloc] initWithActivityIndicatorStyle:UIActivityIndicatorViewStyleLarge];
  self.loading.color = [UIColor colorWithRed:1 green:.42 blue:.47 alpha:1];
  self.loading.autoresizingMask = self.retry.autoresizingMask;
  [self.cover addSubview:self.loading];
  [self.loading startAnimating];
  self.loading.center = CGPointMake(CGRectGetMidX(self.cover.bounds), CGRectGetMidY(self.cover.bounds) + 112);
  self.retry.center = self.loading.center;
}
- (BOOL)capture {
  LynxView *view = self.owner; CGFloat width = view.bounds.size.width, height = view.bounds.size.height, scale = view.window.screen.scale;
  if (!view.window || !self.gate.layoutReady || width < 1 || height < 1 || !isfinite(width) || !isfinite(height) || !isfinite(scale) || scale <= 0) return NO;
  scale = MIN(scale, sqrt(4194304.0 / (width * height)) * .999);
  UIGraphicsImageRendererFormat *format = [UIGraphicsImageRendererFormat defaultFormat]; format.scale = scale; format.opaque = YES; format.preferredRange = UIGraphicsImageRendererFormatRangeStandard;
  UIGraphicsImageRenderer *renderer = [[UIGraphicsImageRenderer alloc] initWithSize:view.bounds.size format:format]; __block BOOL drawn = NO;
  UIImage *image = [renderer imageWithActions:^(UIGraphicsImageRendererContext *context) { [UIColor.whiteColor setFill]; UIRectFill(view.bounds); drawn = [view drawViewHierarchyInRect:view.bounds afterScreenUpdates:NO]; }];
  if (!drawn || !image.CGImage || CGImageGetWidth(image.CGImage) * CGImageGetHeight(image.CGImage) > 4194304 || CGImageGetBytesPerRow(image.CGImage) * CGImageGetHeight(image.CGImage) > 16ULL * 1024 * 1024) return NO;
  UIImageView *snapshot = [[UIImageView alloc] initWithImage:image]; snapshot.contentMode = UIViewContentModeScaleAspectFit;
  self.preservingPage = YES;
  [self makeCoverWithContent:snapshot];
  [self startRefreshLoading];
  return YES;
}
- (void)startRefreshLoading {
  if (self.refreshLoading) return;
  self.refreshLoading = [[MizarRefreshLoading alloc] initWithFrame:self.cover.bounds];
  [self.cover addSubview:self.refreshLoading];
  // 只延迟显示，不阻塞换包。快照撤掉或重试后，旧回调不能修改新的提示。
  __weak typeof(self) weak = self;
  __weak MizarRefreshLoading *indicator = self.refreshLoading;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 180 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
    if (weak.refreshLoading == indicator && !weak.startupFailed && weak.preservingPage) [indicator show];
  });
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 5 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
    if (weak.refreshLoading == indicator && !weak.startupFailed && weak.preservingPage) [indicator showSlow];
  });
}
- (void)stopRefreshLoading {
  [self.refreshLoading stop];
  self.refreshLoading = nil;
}
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply {
  if (![self current:self.owner]) { reply(BundleHostFailure(@"CANCELLED")); return; }
  if (![args isKindOfClass:NSDictionary.class] || (![action isEqual:@"applyPendingBundle"] && args.count)) { reply(BundleHostFailure(@"INVALID_ARGUMENT")); return; }
  // Bootstrap-only receipt, intentionally absent from public capabilities and
  // independent of the optional OTA frontend boot acknowledgement.
  if ([action isEqual:@"reportStartupPreview"]) {
    if (self.startupFailed) { reply(BundleHostFailure(@"MEDIA_ERROR")); return; }
    if (self.previewReleased || self.startupReleased) { reply(@{@"data":NSNull.null}); return; }
    if (self.previewReplies.count >= 16) { reply(BundleHostFailure(@"RESOURCE_EXHAUSTED")); return; }
    [self.previewReplies addObject:[reply copy]]; self.previewRequested = YES; [self awaitFrames]; return;
  }
  if ([action isEqual:@"reportStartupReady"]) {
    if (self.startupFailed) { reply(BundleHostFailure(@"MEDIA_ERROR")); return; }
    if (self.startupReleased) { reply(@{@"data":NSNull.null}); return; }
    if (self.startupReplies.count >= 16) { reply(BundleHostFailure(@"RESOURCE_EXHAUSTED")); return; }
    [self.startupReplies addObject:[reply copy]]; self.startupReady = YES; [self awaitFrames]; return;
  }
  if (!self.allowsUpdates) { reply(BundleHostFailure(@"UNSUPPORTED")); return; }
  if ([action isEqual:@"getBundleUpdateState"]) {
    NSMutableDictionary *state = [@{@"mode":@"native-manifest", @"enabled":@(self.updater.enabled), @"pending":@(self.updater.hasPending), @"current":self.updater.currentLabel, @"awaitingBoot":@(self.updater.awaitingBoot)} mutableCopy];
    if (self.resume) state[@"resume"] = self.resume;
    // 旧版页面严格校验 data 的键名，调度提示仅随本次回包放在外层。
    NSMutableDictionary *envelope = [@{@"data":state} mutableCopy];
    if (self.updater.hasNavigationPending) envelope[@"navigationPending"] = @YES;
    if (self.updater.deferManifestPoll) envelope[@"deferManifestPoll"] = @YES;
    reply(envelope);
  } else if ([action isEqual:@"checkBundleUpdate"]) { if (!self.updater.enabled) reply(BundleHostFailure(@"SYSTEM_ERROR")); else { [self.updater checkForUpdateWithReason:@"manual"]; reply(@{@"data":NSNull.null}); } }
  else if ([action isEqual:@"reportBundleBooted"]) {
    if (self.gate.confirmed) { reply(@{@"data":NSNull.null}); return; }
    if (self.bootReplies.count >= 16) { reply(BundleHostFailure(@"RESOURCE_EXHAUSTED")); return; }
    [self.bootReplies addObject:[reply copy]]; self.gate.frontendReady = YES; [self awaitFrames];
  }
  else if ([action isEqual:@"applyPendingBundle"]) {
    NSDictionary *resume = args[@"resumeStack"] ? MizarBundleResumeSnapshot(args[@"resumeStack"]) : nil;
    id navigation = args[@"afterNavigation"];
    BOOL afterNavigation = navigation != nil;
    if (args.count != (args[@"resumeStack"] ? 1u : 0u) + afterNavigation ||
        (afterNavigation && (!resume || CFGetTypeID((__bridge CFTypeRef)navigation) != CFBooleanGetTypeID() || ![navigation boolValue])) ||
        (args[@"resumeStack"] && (!resume || ![MizarHostConfig ownsResume:resume]))) { reply(BundleHostFailure(@"INVALID_ARGUMENT")); return; }
    BOOL eligible = self.updater.hasPending || (afterNavigation && self.updater.hasNavigationPending);
    if (!self.startupReleased || self.cover || ![self visible] || !eligible || ![self capture]) { reply(@{@"data":@{@"applied":@NO}}); return; }
    if (![self.updater promotePendingForApplyAfterNavigation:afterNavigation]) {
      reply(@{@"data":@{@"applied":@NO}});
      if (!self.updater.enabled) { self.resume = resume; dispatch_async(dispatch_get_main_queue(), ^{ if (!self.disposed) [self.delegate rebuildBundleView]; }); }
      else [self removeCover];
      return;
    }
    self.resume = resume; reply(@{@"data":@{@"applied":@YES}});
    dispatch_async(dispatch_get_main_queue(), ^{ if (!self.disposed) [self.delegate rebuildBundleView]; });
  } else reply(BundleHostFailure(@"UNSUPPORTED"));
}
- (void)removeCover { self.preservingPage = NO; [self stopRefreshLoading]; [self.loading stopAnimating]; [self.retry removeTarget:self action:NULL forControlEvents:UIControlEventAllEvents]; [self.cover removeFromSuperview]; self.cover = nil; self.loading = nil; self.retry = nil; }
#if DEBUG
- (void)setDevelopmentMode:(BOOL)development { _developmentMode = development; }
- (void)reloadDevelopmentBundle {
  if (self.disposed || ![self current:self.owner]) return;
  if (!self.cover && ![self capture]) [self showColdLoading];
  [self retryCurrent];
}
#endif
- (void)dispose { if (self.disposed) return; self.disposed = YES; self.revision++; [self.bootTimer invalidate]; self.bootTimer = nil; [self.displayLink invalidate]; self.displayLink = nil; [self settleBoot:BundleHostFailure(@"CANCELLED")]; [self settleStartup:BundleHostFailure(@"CANCELLED")]; [self settlePreview:BundleHostFailure(@"CANCELLED")]; [NSNotificationCenter.defaultCenter removeObserver:self]; if (self.ports && [MizarBundlePorts objectForKey:self.ports] == self) [MizarBundlePorts removeObjectForKey:self.ports]; self.ports = nil; [self removeCover]; self.resume = nil; }
- (void)dealloc { [NSNotificationCenter.defaultCenter removeObserver:self]; }
@end
