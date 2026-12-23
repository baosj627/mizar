#import "MizarSceneDelegate.h"
#import "MizarFoldOrientation.h"
#if __has_include(<UIKit/UIHingeInteraction.h>)
#import <UIKit/UIHingeInteraction.h>
#endif
#import "MizarAppDelegate.h"
#import "MizarViewController.h"

@interface MizarSceneDelegate () <MizarFoldOrientationSource>
@property(nonatomic) BOOL mizarFoldPortraitOnly;
@property(nonatomic, copy) NSString *mizarFoldPosture;
@property(nonatomic) BOOL mizarFoldUpdateQueued;
@property(nonatomic) BOOL mizarFoldUpdateOnActivation;
@property(nonatomic, assign) BOOL entryBackground;
@property(nonatomic, assign) BOOL entryDelivered;
@end

@implementation MizarSceneDelegate
#if __has_include(<UIKit/UIHingeInteraction.h>)
- (void)observeFoldOfWindow:(UIWindow *)window API_AVAILABLE(ios(27.1)) {
  BOOL clampClosed = [NSBundle.mainBundle.infoDictionary[@"MizarFoldedPortraitOnly"] boolValue];
  __weak typeof(self) weakSelf = self;
  UIHingeInteraction *interaction = [[UIHingeInteraction alloc] initWithUpdateHandler:^(UIHingeInteraction *observer, UIHingeInteractionUpdate *update) {
    MizarSceneDelegate *owner = weakSelf;
    if (!owner.window || observer.view != owner.window) return;
    NSString *posture = nil;
    switch (update.hinge.status) {
      case UIHingeStatusClosed: posture = @"closed"; break;
      case UIHingeStatusPartiallyOpen: posture = @"partiallyOpen"; break;
      case UIHingeStatusFullyOpen: posture = @"fullyOpen"; break;
      default: break; // Missing/unknown hinge is not proof of either display.
    }
    if (posture == owner.mizarFoldPosture || [posture isEqual:owner.mizarFoldPosture]) return;
    UIWindowScene *scene = owner.window.windowScene;
    UIInterfaceOrientationMask previous = [owner supportedInterfaceOrientationsForWindowScene:scene];
    owner.mizarFoldPosture = posture;
    owner.mizarFoldPortraitOnly = clampClosed && update.hinge.status == UIHingeStatusClosed;
    [owner.window.rootViewController.viewIfLoaded setNeedsLayout];
    // 首次从未知变为展开也要重新协商；半开与全开的允许方向相同，不重复请求。
    if (previous != [owner supportedInterfaceOrientationsForWindowScene:scene])
      [owner scheduleFoldOrientationUpdate];
  }];
  [window addInteraction:interaction];
}

- (UIInterfaceOrientationMask)supportedInterfaceOrientationsForWindowScene:(UIWindowScene *)scene API_AVAILABLE(ios(27.0)) {
  UIUserInterfaceIdiom idiom = scene.traitCollection.userInterfaceIdiom;
  UIInterfaceOrientationMask baseline = MizarDeclaredOrientationMask(NSBundle.mainBundle.infoDictionary, idiom) ?: (idiom == UIUserInterfaceIdiomPad ? UIInterfaceOrientationMaskAll : UIInterfaceOrientationMaskAllButUpsideDown);
  return scene && scene == self.window.windowScene ? MizarFoldDefaultOrientationMask(scene, baseline) : baseline;
}

- (void)scheduleFoldOrientationUpdate API_AVAILABLE(ios(27.1)) {
  if (self.mizarFoldUpdateQueued) return;
  self.mizarFoldUpdateQueued = YES;
  __weak UIWindow *window = self.window;
  dispatch_async(dispatch_get_main_queue(), ^{
    self.mizarFoldUpdateQueued = NO;
    UIWindowScene *scene = window.windowScene;
    if (!scene || self.window != window) return;
    if (scene.activationState != UISceneActivationStateForegroundActive) { self.mizarFoldUpdateOnActivation = YES; return; }
    self.mizarFoldUpdateOnActivation = NO;
    UIViewController *root = window.rootViewController, *top = root;
    while (top.presentedViewController) top = top.presentedViewController;
    [root setNeedsUpdateOfSupportedInterfaceOrientations];
    if (top != root) [top setNeedsUpdateOfSupportedInterfaceOrientations];
    UIInterfaceOrientationMask mask = [self supportedInterfaceOrientationsForWindowScene:scene] & top.supportedInterfaceOrientations;
    UIInterfaceOrientation current = scene.effectiveGeometry.interfaceOrientation;
    if (!mask || (current != UIInterfaceOrientationUnknown && (mask & (1UL << current)))) return;
    // 展开时交还原有方向范围，不强制横屏，也不覆盖播放器等页面已持有的方向。
    [scene requestGeometryUpdateWithPreferences:[[UIWindowSceneGeometryPreferencesIOS alloc] initWithInterfaceOrientations:mask] errorHandler:nil];
  });
}

- (void)windowScene:(UIWindowScene *)scene didUpdateEffectiveGeometry:(UIWindowSceneGeometry *)previous API_AVAILABLE(ios(26.0)) {
  if (@available(iOS 27.1, *)) {
    UIInterfaceOrientation current = scene.effectiveGeometry.interfaceOrientation;
    if (scene == self.window.windowScene && self.mizarFoldPortraitOnly && current != UIInterfaceOrientationUnknown && current != UIInterfaceOrientationPortrait)
      [self scheduleFoldOrientationUpdate];
  }
}
#endif
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
  if (![scene isKindOfClass:UIWindowScene.class] || ![session.role isEqual:UIWindowSceneSessionRoleApplication] || self.window) return;
  self.appEnterSource = [MizarAppEnterSource new];
  UIOpenURLContext *url = options.URLContexts.anyObject;
  NSUserActivity *activity = options.userActivities.anyObject;
  BOOL complete = options.URLContexts.count + options.userActivities.count <= 1 && options.shortcutItem == nil && options.notificationResponse == nil && options.cloudKitShareMetadata == nil;
  [self.appEnterSource captureLaunch:YES fields:[self entryFieldsForURL:url activity:url ? nil : activity scene:scene complete:complete]];
  self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
  self.window.rootViewController = [MizarViewController new];
  // Preserve the app delegate compatibility accessor, but it aliases this
  // scene-owned window; it never creates a separate/global fallback window.
  MizarAppDelegate *app = (MizarAppDelegate *)UIApplication.sharedApplication.delegate;
  app.window = self.window;
  [self.window makeKeyAndVisible];
#if __has_include(<UIKit/UIHingeInteraction.h>)
  if (@available(iOS 27.1, *)) [self observeFoldOfWindow:self.window];
#endif
}
- (NSDictionary *)entryFieldsForURL:(UIOpenURLContext *)context activity:(NSUserActivity *)activity scene:(UIScene *)scene complete:(BOOL)complete {
  NSURL *url = context ? context.URL : activity.webpageURL;
  NSMutableDictionary *parameters = [NSMutableDictionary new];
  if (context) {
    if (context.options.sourceApplication) parameters[@"sourceApplication"] = context.options.sourceApplication;
    parameters[@"openInPlace"] = @(context.options.openInPlace);
    if (context.options.annotation) parameters[@"annotation"] = context.options.annotation;
  }
  NSDictionary *ownedParameters = activity ? activity.userInfo ?: @{} : parameters;
  return @{@"url":url.absoluteString ?: (id)NSNull.null, @"path":url.path ?: (id)NSNull.null,
    @"action":activity.activityType ?: (id)NSNull.null, @"scene":scene.session.persistentIdentifier ?: (id)NSNull.null,
    @"parameters":ownedParameters, @"parametersComplete":@(complete)};
}
- (void)scene:(UIScene *)scene openURLContexts:(NSSet<UIOpenURLContext *> *)contexts {
  if (self.window.windowScene != scene || !self.appEnterSource.ready || !contexts.count) return;
  if (contexts.count > 64) [self.appEnterSource resume];
  else for (UIOpenURLContext *context in contexts) [self.appEnterSource captureLaunch:NO fields:[self entryFieldsForURL:context activity:nil scene:scene complete:YES]];
  if (self.entryBackground) self.entryDelivered = YES;
}
- (void)scene:(UIScene *)scene continueUserActivity:(NSUserActivity *)activity {
  if (self.window.windowScene != scene || !self.appEnterSource.ready) return;
  [self.appEnterSource captureLaunch:NO fields:[self entryFieldsForURL:nil activity:activity scene:scene complete:YES]];
  if (self.entryBackground) self.entryDelivered = YES;
}
- (void)sceneDidEnterBackground:(UIScene *)scene {
  if (self.window.windowScene != scene) return;
  self.entryBackground = YES; self.entryDelivered = NO;
}
- (void)sceneDidBecomeActive:(UIScene *)scene {
#if __has_include(<UIKit/UIHingeInteraction.h>)
  if (@available(iOS 27.1, *)) {
    if (scene == self.window.windowScene && (self.mizarFoldPortraitOnly || self.mizarFoldUpdateOnActivation)) [self scheduleFoldOrientationUpdate];
  }
#endif
  if (self.window.windowScene != scene || !self.appEnterSource.ready) return;
  if (self.entryBackground && !self.entryDelivered) [self.appEnterSource resume];
  self.entryBackground = NO; self.entryDelivered = NO;
}
- (void)sceneDidDisconnect:(UIScene *)scene {
  if (self.window.windowScene != scene) return;
  MizarViewController *controller = (MizarViewController *)self.window.rootViewController;
  [controller disconnectHost];
  [self.appEnterSource retire]; self.appEnterSource = nil;
  MizarAppDelegate *app = (MizarAppDelegate *)UIApplication.sharedApplication.delegate;
  if (app.window == self.window) app.window = nil;
  self.window.hidden = YES;
  self.window.rootViewController = nil;
  self.window = nil;
  self.mizarFoldPosture = nil;
  self.mizarFoldPortraitOnly = NO;
  self.mizarFoldUpdateOnActivation = NO;
}
@end
