#import "MizarWindowControls.h"
#import "MizarFoldOrientation.h"
#import "MizarSceneLifecycle.h"
@interface MizarUIKitWindowPort : NSObject<MizarWindowPolicyPort>
@property(nonatomic,weak) UIViewController<MizarOwnedWindowController> *controller;
@property(nonatomic,weak) UIWindowScene *scene;
@end
@interface MizarStatusBarWork : NSObject
@property(nonatomic,weak) MizarUIKitWindowPort *port;
@property(nonatomic,strong) UIWindowScene *scene;
@property(nonatomic,strong) UIViewController<MizarOwnedWindowController> *controller;
@property(nonatomic,strong) UIStatusBarManager *manager;
@property(nonatomic,copy) MizarWindowPolicyDone done;
@property(nonatomic,assign) UIStatusBarStyle style;
@property(nonatomic,assign) BOOL hidden,checkStyle,checkHidden,terminal;
@property(nonatomic,assign) NSTimeInterval deadline;
- (void)complete:(NSString * _Nullable)error;
- (void)poll;
@end
@implementation MizarStatusBarWork
- (void)complete:(NSString *)error {
  if(self.terminal)return;self.terminal=YES;
  MizarWindowPolicyDone done=self.done;self.done=nil;
  self.controller=nil;self.scene=nil;self.manager=nil;self.port=nil;
  @try { if(done)done(error); } @catch(__unused NSException *exception) {}
}
- (void)poll {
  if(self.terminal)return;
  BOOL observed=NO;
  @try {
    MizarUIKitWindowPort *port=self.port;
    if(!port||!port.alive||port.controller!=self.controller||port.scene!=self.scene||self.scene.statusBarManager!=self.manager){[self complete:@"CANCELLED"];return;}
    if(NSProcessInfo.processInfo.systemUptime>=self.deadline){[self complete:@"CANCELLED"];return;}
    // Another native owner changing the effective policy cannot turn a stale
    // manager match into an acknowledgement of this work's captured target.
    if((self.checkStyle&&self.controller.preferredStatusBarStyle!=self.style)||(self.checkHidden&&self.controller.prefersStatusBarHidden!=self.hidden)){[self complete:@"CANCELLED"];return;}
    UIStatusBarManager *manager=self.manager;
    BOOL matched=(!self.checkStyle||manager.statusBarStyle==self.style)&&(!self.checkHidden||manager.statusBarHidden==self.hidden);
    NSTimeInterval remaining=self.deadline-NSProcessInfo.processInfo.systemUptime;
    if(remaining<=0){[self complete:@"CANCELLED"];return;}
    if(matched){observed=YES;[self.controller mizarWindowChanged];[self complete:nil];return;}
    NSTimeInterval delay=remaining<.05?remaining:.05;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,(int64_t)(delay*NSEC_PER_SEC)),dispatch_get_main_queue(),^{[self poll];});
  } @catch(__unused NSException *exception) { [self complete:observed?@"SYSTEM_ERROR":@"CANCELLED"]; }
}
@end
@interface MizarOrientationWork : NSObject
@property(nonatomic,weak) MizarUIKitWindowPort *port;
@property(nonatomic,strong) UIWindowScene *scene;
@property(nonatomic,strong) UIViewController<MizarOwnedWindowController> *controller;
@property(nonatomic,copy) NSString *mode;
@property(nonatomic,copy) MizarWindowPolicyDone done;
@property(nonatomic,assign) NSUInteger ticks;
@property(nonatomic,assign) NSTimeInterval deadline;
@property(nonatomic,assign) BOOL terminal;
- (void)complete:(NSString * _Nullable)error;
- (void)poll;
@end
@implementation MizarOrientationWork
- (void)complete:(NSString *)error { if(self.terminal)return;self.terminal=YES;MizarWindowPolicyDone done=self.done;self.done=nil;self.controller=nil;self.scene=nil;self.mode=nil;self.port=nil;@try{if(done)done(error);}@catch(__unused NSException *exception){} }
- (void)poll {
  if(self.terminal)return;BOOL observed=NO;
  @try { MizarUIKitWindowPort *port=self.port;
    if(!port||!port.alive||port.scene!=self.scene||port.controller!=self.controller){[self complete:@"CANCELLED"];return;}
    if(NSProcessInfo.processInfo.systemUptime>=self.deadline){[self complete:@"CANCELLED"];return;}
    BOOL matched=[port.orientation isEqual:self.mode];
    if(NSProcessInfo.processInfo.systemUptime>=self.deadline){[self complete:@"CANCELLED"];return;}
    if(matched){observed=YES;[self.controller mizarWindowChanged];[self complete:nil];return;}
    if(self.ticks++>=40){[self complete:@"CANCELLED"];return;}
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,50*NSEC_PER_MSEC),dispatch_get_main_queue(),^{[self poll];});
  } @catch(__unused NSException *exception){[self complete:observed?@"SYSTEM_ERROR":@"CANCELLED"];}
}
@end
@implementation MizarUIKitWindowPort
- (BOOL)alive { return self.controller && self.scene && [self.controller mizarWindowAlive] && self.controller.view.window.windowScene==self.scene; }
- (BOOL)foreground { return self.alive && [self.controller mizarWindowForeground] && self.scene.activationState==UISceneActivationStateForegroundActive && !self.controller.presentedViewController; }
- (BOOL)supported:(NSString *)field { return self.alive && self.scene.statusBarManager && [@[@"statusBar.style",@"statusBar.hidden"] containsObject:field]; }
- (BOOL)immediateRotation { if(@available(iOS 16.0,*))return YES;return NO; }
- (UIInterfaceOrientationMask)declaredMask {
  return MizarDeclaredOrientationMask(NSBundle.mainBundle.infoDictionary, self.controller.traitCollection.userInterfaceIdiom);
}
- (UIInterfaceOrientationMask)allowedMask {
  return MizarFoldPortraitOnly(self.scene) ? UIInterfaceOrientationMaskPortrait : self.declaredMask;
}
- (BOOL)supportsOrientation:(NSString *)mode { if(!self.alive)return NO;UIInterfaceOrientationMask mask=[mode isEqual:@"portrait"]?UIInterfaceOrientationMaskPortrait:UIInterfaceOrientationMaskLandscape;return (self.allowedMask&mask)!=0; }
- (UIInterfaceOrientation)actual { if(@available(iOS 16.0,*))return self.scene.effectiveGeometry.interfaceOrientation;return self.scene.interfaceOrientation; }
- (NSString *)orientation { if(!self.alive)return nil;UIInterfaceOrientation actual=self.actual;if(UIInterfaceOrientationIsPortrait(actual))return @"portrait";if(UIInterfaceOrientationIsLandscape(actual))return @"landscape";return nil; }
- (NSString *)orientationPolicy { NSNumber *value=self.controller.mizarOrientationMask;if(!value)return nil;UIInterfaceOrientationMask mask=value.unsignedIntegerValue;if((mask&UIInterfaceOrientationMaskLandscape)==0&&(mask&UIInterfaceOrientationMaskPortrait))return @"portrait";if((mask&(UIInterfaceOrientationMaskPortrait|UIInterfaceOrientationMaskPortraitUpsideDown))==0&&(mask&UIInterfaceOrientationMaskLandscape))return @"landscape";return nil; }
- (NSDictionary *)bars { if(!self.alive)return @{};UIStatusBarManager *manager=self.scene.statusBarManager;if(!manager)return @{};id style=NSNull.null;if(manager.statusBarStyle==UIStatusBarStyleLightContent)style=@"light";else if(manager.statusBarStyle==UIStatusBarStyleDarkContent)style=@"dark";return @{@"statusBar.style":style,@"statusBar.hidden":@(manager.statusBarHidden)}; }
- (NSDictionary *)baselineBars { if(!self.alive||!self.scene.statusBarManager)return @{};return @{@"statusBar.style":@{@"original":self.controller.mizarStatusStyle?:NSNull.null},@"statusBar.hidden":@{@"original":self.controller.mizarStatusHidden?:NSNull.null}}; }
- (id)orientationBaseline { if(!self.alive||!self.allowedMask)return nil;return @{@"original":self.controller.mizarOrientationMask?:NSNull.null}; }
- (void)applyBars:(NSDictionary *)fields done:(MizarWindowPolicyDone)done {
  if(!self.alive){done(@"CANCELLED");return;}UIViewController<MizarOwnedWindowController> *controller=self.controller;UIWindowScene *scene=self.scene;UIStatusBarManager *manager=scene.statusBarManager;
  if(!manager){done(@"CANCELLED");return;}
  for(NSString *field in fields)if(![@[@"statusBar.style",@"statusBar.hidden"] containsObject:field]){done(@"UNSUPPORTED");return;}
  MizarStatusBarWork *work=[MizarStatusBarWork new];work.port=self;work.scene=scene;work.controller=controller;work.manager=manager;work.done=done;work.deadline=NSProcessInfo.processInfo.systemUptime+2;
  work.checkStyle=fields[@"statusBar.style"]!=nil;work.checkHidden=fields[@"statusBar.hidden"]!=nil;
  for(NSString *field in fields){id value=fields[field];BOOL restore=[value isKindOfClass:NSDictionary.class]&&[value allKeys].count==1&&value[@"original"];
    if([field isEqual:@"statusBar.style"]){controller.mizarStatusStyle=restore?(value[@"original"]==NSNull.null?nil:value[@"original"]):@([value isEqual:@"light"]?UIStatusBarStyleLightContent:UIStatusBarStyleDarkContent);}
    else if([field isEqual:@"statusBar.hidden"]){controller.mizarStatusHidden=restore?(value[@"original"]==NSNull.null?nil:value[@"original"]):value;}}
  // UIKit refreshes the scene manager asynchronously. Neither setting the
  // controller override nor setNeedsStatusBarAppearanceUpdate is a physical
  // completion receipt. Default is deliberately not normalized to Dark.
  work.style=controller.preferredStatusBarStyle;work.hidden=controller.prefersStatusBarHidden;
  [controller setNeedsStatusBarAppearanceUpdate];
  dispatch_async(dispatch_get_main_queue(),^{[work poll];});
}
- (void)applyOrientation:(id)value done:(MizarWindowPolicyDone)done {
  if(!self.alive){done(@"CANCELLED");return;}UIViewController<MizarOwnedWindowController> *controller=self.controller;UIWindowScene *scene=self.scene;
  BOOL restore=[value isKindOfClass:NSDictionary.class]&&[value allKeys].count==1&&value[@"original"];
  NSNumber *next=restore?(value[@"original"]==NSNull.null?nil:value[@"original"]):@(([value isEqual:@"portrait"]?UIInterfaceOrientationMaskPortrait:UIInterfaceOrientationMaskLandscape)&self.declaredMask);
  if(!restore&&(![value isKindOfClass:NSString.class]||!next.unsignedIntegerValue)){done(@"UNSUPPORTED");return;}
  controller.mizarOrientationMask=next;
  if(@available(iOS 16.0,*)){
    [controller setNeedsUpdateOfSupportedInterfaceOrientations];
    // 新横屏请求已在 supportsOrientation 被拒；交还先前租约时只恢复声明，不在外屏强转。
    if(restore || (MizarFoldPortraitOnly(scene) && [value isEqual:@"landscape"]) || [self.orientation isEqual:value]){[controller mizarWindowChanged];done(nil);return;}
    // This API has only an error callback. Never invent a success callback:
    // acknowledge only an observed geometry match, a real OS rejection, or a
    // bounded failure; the public query still reports actual orientation.
    MizarOrientationWork *work=[MizarOrientationWork new];work.port=self;work.scene=scene;work.controller=controller;work.mode=value;work.done=done;work.deadline=NSProcessInfo.processInfo.systemUptime+2;__weak MizarOrientationWork *weak=work;
    [scene requestGeometryUpdateWithPreferences:[[UIWindowSceneGeometryPreferencesIOS alloc] initWithInterfaceOrientations:next.unsignedIntegerValue] errorHandler:^(__unused NSError *error){dispatch_async(dispatch_get_main_queue(),^{MizarOrientationWork *current=weak;if(!current)return;@try{MizarUIKitWindowPort *port=current.port;[current complete:port&&port.alive&&port.scene==current.scene&&port.controller==current.controller?@"SYSTEM_ERROR":@"CANCELLED"];}@catch(__unused NSException *exception){[current complete:@"CANCELLED"];} });}];
    [work poll];return;
  }
  // iOS 15 supports a future policy, not a forced/immediate rotation.
  [UIViewController attemptRotationToDeviceOrientation];[controller mizarWindowChanged];done(nil);
}
@end
@interface MizarWindowControls ()
@property(nonatomic,strong) MizarUIKitWindowPort *port;
@property(nonatomic,strong) MizarWindowControlPolicy *policy;
@end
@implementation MizarWindowControls
+ (instancetype)forViewport:(UIView *)viewport {
  NSAssert(NSThread.isMainThread,@"Owned window lookup must use the main queue.");
  UIResponder *responder=viewport;while(responder && ![responder conformsToProtocol:@protocol(MizarOwnedWindowController)])responder=responder.nextResponder;
  if(![responder isKindOfClass:UIViewController.class]||!viewport.window.windowScene)return nil;
  UIViewController<MizarOwnedWindowController> *controller=(id)responder;if(![controller mizarWindowAlive]||controller.view.window!=viewport.window)return nil;
  MizarWindowControls *source=controller.mizarWindowControls;
  if(source && source.port.scene!=viewport.window.windowScene){[source retire];controller.mizarWindowControls=nil;source=nil;}
  if(!source){source=[MizarWindowControls new];source.port=[MizarUIKitWindowPort new];source.port.controller=controller;source.port.scene=viewport.window.windowScene;source.policy=[[MizarWindowControlPolicy alloc]initWithPort:source.port];controller.mizarWindowControls=source;}return source;
}
- (MizarWindowPolicyOwner *)owner { return [self.policy owner]; }
- (BOOL)ownsViewport:(UIView *)viewport {
  NSAssert(NSThread.isMainThread,@"Owned window identity must use the main queue.");
  if(!viewport||!viewport.window||!self.port.alive)return NO;
  UIResponder *responder=viewport;while(responder&&![responder conformsToProtocol:@protocol(MizarOwnedWindowController)])responder=responder.nextResponder;
  return responder==self.port.controller&&self.port.controller.view.window==viewport.window&&self.port.scene==viewport.window.windowScene;
}
- (void)background { [self.policy background]; }
- (void)retire { [self.policy retire]; }
@end
