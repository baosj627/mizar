#import "MizarViewController.h"
#import "MizarTrailingBarRegion.h"
#import "MizarTopBarGeometry.h"
#import "MizarFoldOrientation.h"
#import "../MizarModules.h"
#import "MizarRuntimeModule.h"
#import "MizarTemplateProvider.h"
#import "MizarInput.h"
#import "MizarMaterialUI.h"
#import "MizarDockExtensionUI.h"
#import <XElement/LynxUITextArea.h>
#import <XElement/LynxUIRefresh.h>
#import <XElement/LynxUIRefreshHeader.h>
#import <XElement/LynxUIRefreshShadowNode.h>
#import <XElement/LynxUIViewPager.h>
#import <XElement/LynxUIViewPagerItem.h>
#import "MizarCameraUI.h"
#if MIZAR_MODULE_VIDEO_PLAYER
#import "MizarVideoUI.h"
#endif
#import "MizarLynxDiagnostics.h"
#if MIZAR_MODULE_SVGA
#import "MizarSvgaUI.h"
#endif
#import "MizarBundleUpdater.h"
#import "MizarBundleHost.h"
#import "MizarHostConfig.h"
#import "MizarSceneLifecycle.h"
#import "MizarBackGestureState.h"
#if DEBUG
#import "MizarLANDevelopment.h"
#endif
#import <Lynx/LynxConfig.h>
#import <Lynx/LynxComponentRegistry.h>
#import <Lynx/LynxView.h>
#import <Lynx/LynxEnv.h>
#import <Lynx/LynxViewClient.h>
#import <Lynx/LynxError.h>
#include <math.h>

@class MizarLifecycleObserver;

// XElement 4.3.0 only raises the header in this callback. Its double
// maximum overflows Core Animation's float range on 64-bit iOS.
@interface MizarRefresh : LynxUIRefresh
@end
@implementation MizarRefresh
- (void)refreshview:(MJRefreshComponent *)refreshview
    didUpdatePullingPrecent:(CGFloat)pullingPercent {
  CALayer *header = self.scrollView.mj_header.layer;
  const CGFloat aboveContent = 0x1p32; // Exactly representable, above 32-bit z-indices.
  if (header && header.zPosition != aboveContent) header.zPosition = aboveContent;
}
@end

@interface MizarViewController () <MizarBundleHostDelegate, UIGestureRecognizerDelegate>
@property(nonatomic, strong) LynxView *lynxView;
@property(nonatomic, strong) MizarLifecycleObserver *lifecycleObserver;
@property(nonatomic, strong) MizarCameraPorts *cameraPorts;
@property(nonatomic, strong) MizarBundleHost *bundleHost;
@property(nonatomic, assign) BOOL loaded;
@property(nonatomic, assign) BOOL viewVisible;
@property(nonatomic, assign) BOOL applicationVisible;
@property(nonatomic, assign) BOOL disconnected;
@property(nonatomic, strong) NSNumber *lastHidden;
@property(nonatomic, assign) BOOL lastFullyOpenPortrait;
@property(nonatomic, copy) NSDictionary *lastWindowSnapshot;
@property(nonatomic, copy) NSDictionary *keyboardSnapshot;
@property(nonatomic, assign) CGSize lastLynxWindowSize;
@property(nonatomic, assign) CGSize lastLynxViewportSize;
@property(nonatomic, strong) UIPanGestureRecognizer *backEdgeGesture;
@property(nonatomic, strong) MizarBackGestureState *backGestureState;
#if DEBUG
@property(nonatomic, strong) MizarLANDevelopment *lanDevelopment;
@property(nonatomic, copy) NSString *loadedTemplateURL;
@property(nonatomic) BOOL developmentUsesBuiltin;
#endif
- (void)replayHostState;
- (void)synchronizeLynxGeometry;
@end

// Lynx keeps lifecycle clients alive. Use a weak owner to avoid retaining the
// controller through controller -> LynxView -> client -> controller.
@interface MizarLifecycleObserver : NSObject <LynxViewLifecycle>
@property(nonatomic, weak) MizarViewController *owner;
@end
@implementation MizarLifecycleObserver
- (void)lynxView:(LynxView *)view didLoadFinishedWithUrl:(NSString *)url { if (self.owner.lynxView == view) [self.owner replayHostState]; }
- (void)lynxViewDidConstructJSRuntime:(LynxView *)view { if (self.owner.lynxView == view) [self.owner replayHostState]; }
- (void)lynxViewDidFirstScreen:(LynxView *)view { __weak LynxView *weakView = view; __weak MizarViewController *owner = self.owner; dispatch_async(dispatch_get_main_queue(), ^{ [owner.bundleHost firstScreen:weakView]; }); }
- (void)lynxView:(LynxView *)view didRecieveError:(NSError *)error {
  if (self.owner.lynxView == view && [error isKindOfClass:LynxError.class]) {
    LynxError *reported = (LynxError *)error;
    @try { [view sendGlobalEvent:@"MizarRuntimeDiagnostic" withParams:@[MizarLynxDiagnosticPacket(reported.summaryMessage,reported.callStack)]]; }
    @catch (__unused NSException *ignored) { /* Preserve original SDK/fatal handling below. */ }
  }
  BOOL fatal = ![error isKindOfClass:LynxError.class] || ((LynxError *)error).isFatal || ((LynxError *)error).errorCode == LynxErrorCodeTemplateProvider || ((LynxError *)error).errorCode == LynxErrorCodeLoadTemplate;
  if (!fatal) return;
  __weak LynxView *weakView = view; __weak MizarViewController *owner = self.owner;
  dispatch_async(dispatch_get_main_queue(), ^{ [owner.bundleHost failed:weakView]; });
}
@end

// 仅在真实宿主视图建好后记录 SDK 单例，不持有任何页面或窗口。读写均来自 UIKit 主线程。
static LynxEnv *MizarInitializedLynxEnvironment;
@implementation MizarViewController
+ (void)trimInitializedLynxForSystemMemoryWarning {
  // 销毁文字缓存会临时保留 layoutManagers，内存告警时在回调内就释放这批对象。
  @autoreleasepool {
    [MizarInitializedLynxEnvironment trimMemory:LynxMemoryPressureLevelCritical];
  }
}
- (UIStatusBarStyle)preferredStatusBarStyle {
  return self.mizarStatusStyle ? self.mizarStatusStyle.integerValue : [super preferredStatusBarStyle];
}
- (BOOL)mizarFullyOpenPortrait {
  UIWindow *window = self.viewIfLoaded.window;
  CGSize size = window.bounds.size;
  return MizarFullyOpenPortraitWindow(window.windowScene, size.width, size.height);
}
- (BOOL)prefersStatusBarHidden {
  if (self.mizarStatusHidden) return self.mizarStatusHidden.boolValue; // an explicit page lease still has its normal lifetime
  return self.mizarFullyOpenPortrait || [super prefersStatusBarHidden];
}
- (UIInterfaceOrientationMask)supportedInterfaceOrientations {
  UIWindowScene *scene = self.viewIfLoaded.window.windowScene;
  if (self.mizarOrientationMask)
    return MizarFoldPortraitOnly(scene) ? UIInterfaceOrientationMaskPortrait : self.mizarOrientationMask.unsignedIntegerValue;
  return MizarFoldDefaultOrientationMask(scene, [super supportedInterfaceOrientations]);
}
- (BOOL)mizarWindowAlive { return !self.disconnected; }
- (BOOL)mizarWindowForeground { return !self.disconnected && self.viewVisible && self.applicationVisible && MizarSceneIsActive(self.view); }
- (void)mizarWindowChanged { [self emitWindowChanged:YES]; }
- (void)motionPreferenceChanged:(NSNotification *)note { [self emitWindowChanged:YES]; }
- (void)viewDidLoad {
  [super viewDidLoad];
#if __has_include(<UIKit/UIVerticalBarEdge.h>)
  if (@available(iOS 27.1, *)) {
    [self registerForTraitChanges:UITraitCollection.systemTraitsAffectingVerticalBarEdge withHandler:^(MizarViewController *controller, __unused UITraitCollection *previous) {
      [controller emitWindowChanged:NO];
    }];
  }
#endif
  self.view.backgroundColor = UIColor.whiteColor;
  self.backGestureState = [MizarBackGestureState new];
  // 标准 UIKit Pan + 明确的边缘起点，避免系统 ScreenEdge 的窄区和额外识别约束。
  self.backEdgeGesture = [[UIPanGestureRecognizer alloc] initWithTarget:self action:@selector(handleBackEdge:)];
  self.backEdgeGesture.delegate = self;
  self.backEdgeGesture.maximumNumberOfTouches = 1;
  self.backEdgeGesture.cancelsTouchesInView = YES;
  self.backEdgeGesture.delaysTouchesBegan = NO;
  self.backEdgeGesture.enabled = NO;
  [self.view addGestureRecognizer:self.backEdgeGesture];
  self.keyboardSnapshot = @{@"height":@0, @"duration":@0, @"viewportResized":@NO};
  [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(keyboardChanged:) name:UIKeyboardWillChangeFrameNotification object:nil];
  [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(motionPreferenceChanged:) name:UIAccessibilityReduceMotionStatusDidChangeNotification object:nil];
  self.applicationVisible = MizarSceneIsForeground(self.view);
  self.bundleHost = [[MizarBundleHost alloc] initWithDelegate:self];
#if DEBUG
  // 开发连接由命令行自动管理，不在业务页面叠加手动换址入口。
  self.lanDevelopment = [MizarLANDevelopment new];
  NSURL *developmentDocuments = [NSFileManager.defaultManager URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask].firstObject;
  [self.lanDevelopment receiveConnectionTicketsInDirectory:developmentDocuments bundleIdentifier:NSBundle.mainBundle.bundleIdentifier];
  __weak typeof(self) weakDevelopmentOwner = self;
  self.lanDevelopment.bundleChanged = ^{
    MizarViewController *owner = weakDevelopmentOwner; if (!owner || owner.disconnected) return;
    if (!owner.lanDevelopment.connected) owner.developmentUsesBuiltin = YES;
    [owner.bundleHost setDevelopmentMode:owner.lanDevelopment.connected || owner.lanDevelopment.templateURL != nil || owner.developmentUsesBuiltin];
    [owner.bundleHost reloadDevelopmentBundle];
  };
#endif
  [self createBundleView];
  [self.bundleHost showColdLoading];
  [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(applicationDidEnterBackground:) name:UISceneDidEnterBackgroundNotification object:nil];
  [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(applicationDidBecomeActive:) name:UISceneDidActivateNotification object:nil];
  [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(sceneWillDeactivate:) name:UISceneWillDeactivateNotification object:nil];
}
- (BOOL)ownsBackGesturePorts:(MizarCameraPorts *)ports {
  return !self.disconnected && ports && ports == self.cameraPorts && ports.rootViewport == self.lynxView && ports.viewport == self.view;
}
- (void)emitBackGesture:(NSDictionary *)event {
  if (event && self.lynxView) [self.lynxView sendGlobalEvent:@"MizarBackGesture" withParams:@[event]];
}
- (void)cancelBackGesture {
  [self emitBackGesture:[self.backGestureState cancel]];
  // Reset UIKit's in-flight recognition, so a delayed .ended cannot commit after invalidation.
  self.backEdgeGesture.enabled = NO;
  self.backEdgeGesture.enabled = self.backGestureState.enabled && !self.disconnected;
}
- (BOOL)configureBackGestureForPorts:(MizarCameraPorts *)ports enabled:(BOOL)enabled pageKey:(NSString *)pageKey revision:(NSUInteger)revision {
  if (![self ownsBackGesturePorts:ports]) return NO;
  if (revision <= self.backGestureState.revision) return YES;
  BOOL invalidate = !enabled || ![self.backGestureState.pageKey isEqualToString:pageKey];
  [self emitBackGesture:[self.backGestureState configureEnabled:enabled pageKey:pageKey revision:revision]];
  if (invalidate) self.backEdgeGesture.enabled = NO;
  self.backEdgeGesture.enabled = self.backGestureState.enabled;
  return YES;
}
- (void)retireBackGestureForPorts:(MizarCameraPorts *)ports {
  if (![self ownsBackGesturePorts:ports]) return;
  [self emitBackGesture:[self.backGestureState reset]];
  self.backEdgeGesture.enabled = NO;
}
- (BOOL)gestureRecognizer:(UIGestureRecognizer *)recognizer shouldReceiveTouch:(UITouch *)touch {
  if (recognizer != self.backEdgeGesture) return YES;
  CGPoint point = [touch locationInView:self.view];
  return self.backGestureState.enabled && [self ownsBackGesturePorts:self.cameraPorts] &&
    self.mizarWindowForeground && !self.presentedViewController &&
    CGRectContainsPoint(self.view.bounds, point) &&
    [MizarBackGestureState acceptsStartX:point.x - CGRectGetMinX(self.view.bounds) width:CGRectGetWidth(self.view.bounds)];
}
- (BOOL)gestureRecognizerShouldBegin:(UIGestureRecognizer *)recognizer {
  if (recognizer != self.backEdgeGesture) return YES;
  CGPoint translation = [self.backEdgeGesture translationInView:self.view];
  CGPoint velocity = [self.backEdgeGesture velocityInView:self.view];
  return self.backGestureState.enabled && [self ownsBackGesturePorts:self.cameraPorts] &&
    self.mizarWindowForeground && !self.presentedViewController &&
    [MizarBackGestureState shouldBeginWithTranslationX:translation.x y:translation.y velocityX:velocity.x y:velocity.y];
}
- (BOOL)gestureRecognizer:(UIGestureRecognizer *)recognizer shouldBeRequiredToFailByGestureRecognizer:(UIGestureRecognizer *)other {
  // Edge-only precedence; ordinary vertical/horizontal scroll away from the edge remains untouched.
  return recognizer == self.backEdgeGesture && [other isKindOfClass:UIPanGestureRecognizer.class] && [other.view isDescendantOfView:self.lynxView];
}
- (void)handleBackEdge:(UIPanGestureRecognizer *)recognizer {
  if (recognizer.state == UIGestureRecognizerStateCancelled || recognizer.state == UIGestureRecognizerStateFailed) {
    [self emitBackGesture:[self.backGestureState cancel]]; return;
  }
  if (!self.mizarWindowForeground || self.presentedViewController || ![self ownsBackGesturePorts:self.cameraPorts]) {
    [self cancelBackGesture]; return;
  }
  double translation = [recognizer translationInView:self.view].x;
  NSDictionary *event = nil;
  if (recognizer.state == UIGestureRecognizerStateBegan) event = [self.backGestureState beginWithTranslation:translation width:self.view.bounds.size.width];
  else if (recognizer.state == UIGestureRecognizerStateChanged) event = [self.backGestureState progressWithTranslation:translation];
  else if (recognizer.state == UIGestureRecognizerStateEnded) event = [self.backGestureState endWithTranslation:translation velocity:[recognizer velocityInView:self.view].x];
  [self emitBackGesture:event];
}
- (void)createBundleView {
  // 官方刷新测量节点从全局表识别 header，只有局部注册会漏掉刷新头的测量。
  static dispatch_once_t refreshHeaderRegistry;
  dispatch_once(&refreshHeaderRegistry, ^{
    [LynxComponentRegistry registerUI:LynxUIRefreshHeader.class withName:@"refresh-header"];
    [LynxComponentRegistry registerUI:LynxUIRefreshHeader.class withName:@"x-refresh-header"];
  });
  self.cameraPorts = [MizarCameraPorts new]; self.cameraPorts.viewport = self.view;
#if DEBUG
  MizarTemplateProvider *provider = [[MizarTemplateProvider alloc] initWithLANDevelopment:self.lanDevelopment];
#else
  MizarTemplateProvider *provider = [MizarTemplateProvider new];
#endif
  self.lynxView = [[LynxView alloc] initWithBuilderBlock:^(LynxViewBuilder *builder) {
    // 路由共用一个 LynxView，主包已在后台预解码，无需再为独立视图预热全局备用池。
    builder.disableMTSPoolWarmup = YES;
    builder.config = [[LynxConfig alloc] initWithProvider:provider];
    builder.lynxModuleExtraData = self.cameraPorts;
    [builder.config registerModule:MizarRuntimeModule.class param:self.cameraPorts];
#if MIZAR_MODULE_SVGA
    [builder.config registerUI:MizarSvgaUI.class withName:@"mizar-svga"];
#endif
#if MIZAR_MODULE_CAMERA
    [builder.config registerUI:MizarCameraUI.class withName:@"mizar-camera"];
#endif
#if MIZAR_MODULE_VIDEO_PLAYER
    [builder.config registerUI:MizarVideoUI.class withName:@"mizar-video"];
#endif
    // XElement/Input contains the classes, not the broad XElement/Behavior
    // auto-registration subsystem. Register this minimal host's tags explicitly.
    [builder.config registerUI:MizarMaterialUI.class withName:@"mizar-material"];
    [builder.config registerUI:MizarLightMaterialUI.class withName:@"mizar-light-material"];
    if (MizarSupportsDockExtension()) [builder.config registerUI:MizarDockExtensionUI.class withName:@"mizar-dock-extension"];
    [builder.config registerUI:MizarInput.class withName:@"input"];
    [builder.config registerUI:MizarInput.class withName:@"x-input"];
    [builder.config registerShadowNode:LynxUIInputShadowNode.class withName:@"input"];
    [builder.config registerShadowNode:LynxUIInputShadowNode.class withName:@"x-input"];
    [builder.config registerUI:MizarTextarea.class withName:@"textarea"];
    [builder.config registerUI:MizarTextarea.class withName:@"x-textarea"];
    [builder.config registerShadowNode:LynxUITextAreaShadowNode.class withName:@"textarea"];
    [builder.config registerShadowNode:LynxUITextAreaShadowNode.class withName:@"x-textarea"];
    // 精简 XElement 不带 Behavior 自动注册；刷新容器连同测量节点必须显式注册。
    // 同时保留正式标签与旧版别名，不能只接入依赖而让业务子树创建失败。
    [builder.config registerUI:MizarRefresh.class withName:@"refresh"];
    [builder.config registerUI:MizarRefresh.class withName:@"x-refresh-view"];
    [builder.config registerShadowNode:LynxUIRefreshShadowNode.class withName:@"refresh"];
    [builder.config registerShadowNode:LynxUIRefreshShadowNode.class withName:@"x-refresh-view"];
    [builder.config registerUI:LynxUIRefreshHeader.class withName:@"refresh-header"];
    [builder.config registerUI:LynxUIRefreshHeader.class withName:@"x-refresh-header"];
    [builder.config registerUI:LynxUIViewPager.class withName:@"viewpager"];
    [builder.config registerUI:LynxUIViewPager.class withName:@"x-viewpager-ng"];
    [builder.config registerUI:LynxUIViewPagerItem.class withName:@"viewpager-item"];
    [builder.config registerUI:LynxUIViewPagerItem.class withName:@"x-viewpager-item-ng"];
    builder.screenSize = self.view.window ? self.view.window.bounds.size : self.view.bounds.size;
    builder.fontScale = 1.0;
  }];
  if (self.lynxView) MizarInitializedLynxEnvironment = [LynxEnv sharedInstance];
  self.cameraPorts.rootViewport=self.lynxView;
  [self.lynxView updateGlobalPropsWithDictionary:@{@"mizarRuntimeOwner":[MizarHostConfig runtimeOwner],
    @"mizarDockRailGlass":@(MizarSupportsDockExtension() ? 3 : 0)}];
  self.lynxView.layoutWidthMode = LynxViewSizeModeExact;
  self.lynxView.layoutHeightMode = LynxViewSizeModeExact;
  self.lifecycleObserver = [MizarLifecycleObserver new];
  self.lifecycleObserver.owner = self;
  [self.lynxView addLifecycleClient:self.lifecycleObserver];
  [self.bundleHost bindPorts:self.cameraPorts view:self.lynxView];
  [self.view insertSubview:self.lynxView atIndex:0];
}
- (void)viewDidLayoutSubviews {
  [super viewDidLayoutSubviews];
  if (self.disconnected) return;
  // A fold without rotation invalidates layout too. Requery UIKit only on a pose change;
  // changing the status bar may itself trigger another layout / safe-area pass.
  BOOL fullPortrait = self.mizarFullyOpenPortrait;
  if (fullPortrait != self.lastFullyOpenPortrait) {
    self.lastFullyOpenPortrait = fullPortrait;
    [self setNeedsStatusBarAppearanceUpdate];
  }
  self.lynxView.frame = self.view.bounds;
  [self synchronizeLynxGeometry];
  [self emitWindowChanged:NO];
  if (!self.loaded && self.view.bounds.size.width > 0) {
    self.loaded = YES;
    NSString *url = @"main.lynx.bundle";
#if DEBUG
    NSString *developmentFile = NSProcessInfo.processInfo.environment[@"MIZAR_DEV_BUNDLE_FILE"];
    NSString *developmentURL = NSProcessInfo.processInfo.environment[@"MIZAR_DEV_BUNDLE_URL"];
    if (self.lanDevelopment.connected) url = self.lanDevelopment.templateURL ?: @"mizar-lan-builtin";
    else if (self.developmentUsesBuiltin) url = self.lanDevelopment.templateURL ?: @"mizar-lan-builtin";
    else if (developmentFile.length) url = [@"mizar-dev:" stringByAppendingString:developmentFile];
    else if (developmentURL.length) url = developmentURL;
    else if (self.lanDevelopment.templateURL) url = self.lanDevelopment.templateURL;
    [self.bundleHost setDevelopmentMode:![url isEqual:@"main.lynx.bundle"]];
    self.loadedTemplateURL = url;
    [self.lanDevelopment expectTemplateURL:url];
#endif
    LynxView *owner = self.lynxView;
    __weak typeof(self) weak = self;
    void (^render)(void) = ^{
      if (weak.lynxView != owner) return;
      [weak.bundleHost started:owner];
      [owner loadTemplateFromURL:url initData:nil];
    };
    if (self.bundleHost.allowsUpdates) [MizarBundleUpdater.shared prepareForColdLaunchWithCompletion:render]; else render();
  }
}
- (void)viewWillTransitionToSize:(CGSize)size withTransitionCoordinator:(id<UIViewControllerTransitionCoordinator>)coordinator {
  [self cancelBackGesture];
  [super viewWillTransitionToSize:size withTransitionCoordinator:coordinator];
  __weak MizarViewController *owner = self;
  [coordinator animateAlongsideTransition:nil completion:^(__unused id<UIViewControllerTransitionCoordinatorContext> context) {
    MizarViewController *controller = owner; if (!controller || controller.disconnected) return;
    // Read the owned scene after its OS transition, never keyboard/view ratios.
    [controller emitWindowChanged:YES];
  }];
}

- (void)synchronizeLynxGeometry {
  LynxView *view = self.lynxView;
  if (self.disconnected || !view.window) return;
  CGSize window = view.window.bounds.size, viewport = view.bounds.size;
  if (!isfinite(window.width) || !isfinite(window.height) || !isfinite(viewport.width) || !isfinite(viewport.height) || window.width <= 0 || window.height <= 0 || viewport.width <= 0 || viewport.height <= 0) return;
  if (CGSizeEqualToSize(window, self.lastLynxWindowSize) && CGSizeEqualToSize(viewport, self.lastLynxViewportSize)) return;
  // UIKit has finished laying out the attached scene. Updating preferred sizes
  // alone does not refresh the engine's screen metrics/viewport after folding.
  // Cache first to avoid a reentrant layout pass scheduling the same update.
  self.lastLynxWindowSize = window; self.lastLynxViewportSize = viewport;
  [view updateScreenMetricsWithWidth:window.width height:window.height];
  [view updateViewportWithPreferredLayoutWidth:viewport.width preferredLayoutHeight:viewport.height needLayout:YES];
  [view updateGlobalPropsWithDictionary:@{
    @"screenWidth":@(window.width), @"screenHeight":@(window.height),
    @"viewportWidth":@(viewport.width), @"viewportHeight":@(viewport.height)
  }];
}
- (void)viewDidAppear:(BOOL)animated {
  [super viewDidAppear:animated];
  if (self.disconnected) return;
  [self synchronizeLynxGeometry];
  self.applicationVisible = MizarSceneIsForeground(self.view);
  self.viewVisible = YES;
#if DEBUG
  [self.lanDevelopment setForeground:self.applicationVisible && MizarSceneIsActive(self.view)];
#endif
  if (self.applicationVisible) [self.lynxView onEnterForeground];
  [self emitVisibilityChanged:NO];
}
- (void)viewWillDisappear:(BOOL)animated {
  [self cancelBackGesture];
  self.viewVisible = NO;
#if DEBUG
  [self.lanDevelopment setForeground:NO];
#endif
  [self.mizarWindowControls background];
  [self.cameraPorts closeForHostHidden];
  [self emitVisibilityChanged:NO];
  [self.lynxView onEnterBackground];
  [super viewWillDisappear:animated];
}
- (void)viewSafeAreaInsetsDidChange {
  [super viewSafeAreaInsetsDidChange];
  [self emitWindowChanged:NO];
}
- (void)applicationDidEnterBackground:(NSNotification *)notification {
  if (!MizarSceneNotificationOwnsView(notification, self.view) || self.disconnected) return;
  [self cancelBackGesture];
  self.applicationVisible = NO;
#if DEBUG
  [self.lanDevelopment setForeground:NO];
#endif
  [self.mizarWindowControls background];
  [self.cameraPorts closeForHostHidden];
  [self emitVisibilityChanged:NO];
  [self.lynxView onEnterBackground];
}
- (void)sceneWillDeactivate:(NSNotification *)notification {
  if (MizarSceneNotificationOwnsView(notification, self.view)) [self cancelBackGesture];
}
- (void)applicationDidBecomeActive:(NSNotification *)notification {
  if (!MizarSceneNotificationOwnsView(notification, self.view) || self.disconnected) return;
  self.applicationVisible = YES;
#if DEBUG
  [self.lanDevelopment setForeground:self.viewVisible && MizarSceneIsActive(self.view)];
#endif
  if (self.viewVisible) [self.lynxView onEnterForeground];
  [self emitVisibilityChanged:NO];
  [self emitWindowChanged:NO];
}
- (void)emitVisibilityChanged:(BOOL)force {
  BOOL hidden = !(self.viewVisible && self.applicationVisible);
  [MizarRuntimeModule performanceVisibilityForPorts:self.cameraPorts hidden:hidden];
  if (!force && self.lastHidden != nil && self.lastHidden.boolValue == hidden) return;
  self.lastHidden = @(hidden);
  [self.lynxView sendGlobalEvent:@"MizarVisibilityChanged" withParams:@[@{@"hidden":@(hidden)}]];
}
- (void)emitWindowChanged:(BOOL)force {
  if (!self.lynxView || self.view.bounds.size.width <= 0 || self.view.bounds.size.height <= 0) return;
  UIEdgeInsets safe = self.view.safeAreaInsets;
  UIWindowScene *scene = self.view.window.windowScene;
  UIInterfaceOrientation orientation = UIInterfaceOrientationUnknown;
  if (@available(iOS 16.0, *)) orientation = scene.effectiveGeometry.interfaceOrientation;
  else orientation = scene.interfaceOrientation;
  NSDictionary *trailingBar = MizarTrailingBarRegion(self.lynxView);
  NSDictionary *snapshot = @{
    @"trailingBarRegion":trailingBar ?: NSNull.null,
    @"barGeometry":MizarWindowBarGeometry(self.lynxView, trailingBar != nil) ?: NSNull.null,
    @"foldPosture":MizarWindowFoldPosture(scene) ?: NSNull.null,
    @"width":@(self.view.bounds.size.width), @"height":@(self.view.bounds.size.height),
    @"top":@(safe.top), @"right":@(safe.right), @"bottom":@(safe.bottom), @"left":@(safe.left),
    @"scale":@(self.view.window.screen.scale ?: UIScreen.mainScreen.scale), @"interfaceOrientation":@(orientation)
  };
  if (!force && [self.lastWindowSnapshot isEqualToDictionary:snapshot]) return;
  if (self.lastWindowSnapshot && ![self.lastWindowSnapshot isEqualToDictionary:snapshot]) [self cancelBackGesture];
  self.lastWindowSnapshot = snapshot;
  [self.lynxView sendGlobalEvent:@"MizarWindowChanged" withParams:@[@{}]];
}
- (void)replayHostState {
  // JS runtime construction is not a rendered ready event. Replay only host
  // state; the framework uses a real boundingClientRect to confirm ready.
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.disconnected) return;
    [self emitVisibilityChanged:YES];
    [self emitWindowChanged:YES];
    [self.lynxView sendGlobalEvent:@"MizarKeyboardChanged" withParams:@[[self keyboardInfo]]];
  });
}
- (NSDictionary *)keyboardInfo { return self.keyboardSnapshot ?: @{@"height":@0, @"duration":@0, @"viewportResized":@NO}; }
- (void)keyboardChanged:(NSNotification *)notification {
  if (!self.view.window) return;
  CGRect frame = [notification.userInfo[UIKeyboardFrameEndUserInfoKey] CGRectValue];
  CGRect local = [self.view convertRect:frame fromCoordinateSpace:self.view.window.screen.coordinateSpace];
  CGRect intersection = CGRectIntersection(self.view.bounds, local);
  CGFloat height = CGRectIsNull(intersection) ? 0 : intersection.size.height;
  self.keyboardSnapshot = @{@"height":@(height), @"duration":@([notification.userInfo[UIKeyboardAnimationDurationUserInfoKey] doubleValue] * 1000), @"viewportResized":@NO};
  [self.lynxView sendGlobalEvent:@"MizarKeyboardChanged" withParams:@[self.keyboardSnapshot]];
}
- (void)disconnectHost {
  if (self.disconnected) return;
  [self retireBackGestureForPorts:self.cameraPorts];
  [self.view removeGestureRecognizer:self.backEdgeGesture]; self.backEdgeGesture.delegate = nil; self.backEdgeGesture = nil;
  [self.mizarWindowControls retire];
  self.mizarWindowControls = nil;
  self.disconnected = YES; self.applicationVisible = NO; self.viewVisible = NO;
#if DEBUG
  [self.lanDevelopment dispose]; self.lanDevelopment = nil;
#endif
  [self emitVisibilityChanged:NO];
  [self.lynxView onEnterBackground];
  [self.bundleHost dispose];
  [self.cameraPorts dispose];
  [NSNotificationCenter.defaultCenter removeObserver:self];
  [self.lynxView sendGlobalEvent:@"MizarDestroy" withParams:@[@{}]];
  [self.lynxView removeLifecycleClient:self.lifecycleObserver];
  [self.lynxView clearForDestroy];
  [self.lynxView removeFromSuperview];
  self.lynxView = nil; self.lifecycleObserver = nil;
}
- (void)dealloc { [self disconnectHost]; }
- (LynxView *)bundleCurrentView { return self.lynxView; }
- (UIView *)bundleContainer { return self.view; }
- (BOOL)bundleHostVisible { return self.viewVisible && self.applicationVisible; }
#if DEBUG
- (void)bundleDevelopmentRendered { [self.lanDevelopment confirmTemplateURL:self.loadedTemplateURL]; }
- (BOOL)bundleDevelopmentFailed {
  if ([self.lanDevelopment rejectTemplateURL:self.loadedTemplateURL]) { self.developmentUsesBuiltin = YES; return YES; }
  // A missing CLI file or an unavailable server can fail before bytes were
  // admitted. Rebuild once from the last confirmed local page, never retry the
  // broken launch override forever or acknowledge it as newly rendered.
  if (!self.developmentUsesBuiltin && ![self.loadedTemplateURL hasPrefix:@"mizar-lan"] && ![self.loadedTemplateURL isEqual:@"main.lynx.bundle"]) {
    self.developmentUsesBuiltin = YES; return YES;
  }
  return NO;
}
#endif
- (void)rebuildBundleView {
  if (self.disconnected) return;
  [self retireBackGestureForPorts:self.cameraPorts];
  LynxView *old = self.lynxView; self.lynxView = nil;
  [old sendGlobalEvent:@"MizarDestroy" withParams:@[]];
  [self.cameraPorts dispose]; [old removeLifecycleClient:self.lifecycleObserver]; [old removeFromSuperview];
  [old clearForDestroy];
  self.loaded = NO; self.lastWindowSnapshot = nil; self.lastHidden = nil;
  self.lastLynxWindowSize = CGSizeZero; self.lastLynxViewportSize = CGSizeZero;
  [self createBundleView]; [self.view setNeedsLayout];
}
@end
