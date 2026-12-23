#import "MizarVideoPlayer.h"
#import "MizarFoldOrientation.h"
#import <AVKit/AVKit.h>
#import <AVFoundation/AVFoundation.h>
#import <sys/stat.h>
#import "MizarVideoSurface.h"
@class MizarVideoFullscreenController;
@interface MizarVideoController : AVPlayerViewController
@property(nonatomic,weak)UIWindowScene *sourceScene;
@property(nonatomic,copy) void(^closed)(void);
@end
@implementation MizarVideoController
- (UIInterfaceOrientationMask)supportedInterfaceOrientations {
  return MizarFoldPortraitOnly(self.viewIfLoaded.window.windowScene ?: self.sourceScene) ? UIInterfaceOrientationMaskPortrait : [super supportedInterfaceOrientations];
}
- (UIInterfaceOrientation)preferredInterfaceOrientationForPresentation {
  return MizarFoldPortraitOnly(self.viewIfLoaded.window.windowScene ?: self.sourceScene) ? UIInterfaceOrientationPortrait : [super preferredInterfaceOrientationForPresentation];
}
- (void)viewDidDisappear:(BOOL)animated { [super viewDidDisappear:animated]; if(self.closed)self.closed(); }
@end
@interface MizarVideoPlayer ()
@property(nonatomic,strong)id<MizarFontFiles>files;
@property(nonatomic,copy)UIViewController *(^presenter)(void);
@property(nonatomic,copy)BOOL(^active)(void);
@property(nonatomic,strong)NSDictionary *lease;
@property(nonatomic,copy)NSString *requestId;
@property(nonatomic,strong)AVURLAsset *asset;
@property(nonatomic,strong)AVPlayer *player;
@property(nonatomic,strong)MizarVideoController *controller;
@property(nonatomic,strong)MizarVideoFullscreenController *fullscreenController;
@property(nonatomic,copy)void(^fullscreenReply)(NSDictionary *);
@property(nonatomic)BOOL fullscreenTransition,fullscreenPresented,fullscreenExitPending;
@property(nonatomic)NSUInteger fullscreenGeneration;
@property(nonatomic,copy)NSString *terminalError,*terminalRequestId;
@property(nonatomic,strong)UIView *terminalSurface;
@property(nonatomic,weak)id viewOwner;
@property(nonatomic,strong)UIView *surface;
@property(nonatomic,copy)void(^prepareReply)(NSDictionary *);
@property(nonatomic,strong)NSTimer *timer;
@property(nonatomic,strong)NSTimer *eventTimer;
@property(nonatomic,strong)id endedObserver;
@property(nonatomic)BOOL muted,loop,ended;
@property(nonatomic,copy)NSString *objectFit;
@property(nonatomic,copy)NSString *lastPlaybackState;
@property(nonatomic)BOOL disposed,ready,preparing,presenting,closing,dismissing;
@property(nonatomic,strong)NSMutableArray *closeReplies;
@property(nonatomic)float rate;
@property(nonatomic)double duration;
@property(nonatomic)CGSize size;
@end
static __weak MizarVideoPlayer *MizarVisibleVideo;
static NSMutableSet<MizarVideoPlayer *> *MizarVideoCleanup;
static NSDictionary *MizarVideoFailure(NSString *code){return @{ @"error":@{@"code":code,@"message":@"Owned system video player did not complete."}};}
static NSURL *MizarNetworkVideoURL(id input) {
  if(![input isKindOfClass:NSString.class])return nil;
  NSString *value=input;
  if(!value.length||value.length>4096||[value rangeOfCharacterFromSet:NSCharacterSet.whitespaceAndNewlineCharacterSet].location!=NSNotFound||[value rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location!=NSNotFound||[value containsString:@"\\"])return nil;
  if([value rangeOfString:@"%(?![0-9A-Fa-f]{2})" options:NSRegularExpressionSearch].location!=NSNotFound)return nil;
  NSURLComponents *parts=[NSURLComponents componentsWithString:value];
  NSString *scheme=parts.scheme.lowercaseString;
  return ([@[@"http",@"https"]containsObject:scheme]&&parts.host.length&&!parts.user&&!parts.password)?parts.URL:nil;
}

// Only the presentation surface changes: the owning session keeps its one
// AVPlayer, AVPlayerItem, file lease and timeline throughout fullscreen.
@interface MizarVideoFullscreenController : UIViewController<UIGestureRecognizerDelegate>
@property(nonatomic,strong)AVPlayer *player;
@property(nonatomic,copy)NSString *objectFit;
@property(nonatomic,copy)NSDictionary *(^snapshot)(void);
@property(nonatomic,copy)void(^command)(NSString *,NSNumber *,void(^)(BOOL));
@property(nonatomic,copy)void(^leave)(void);
@property(nonatomic)UIInterfaceOrientation originalOrientation,targetOrientation;
@property(nonatomic)UIInterfaceOrientationMask allowedOrientations;
@property(nonatomic,weak)UIWindowScene *scene;
@property(nonatomic,weak)UIViewController *originalPresenter;
@property(nonatomic,strong)AVPlayerLayer *videoLayer;
@property(nonatomic,strong)UIView *chrome;
@property(nonatomic,strong)CAGradientLayer *topShade,*bottomShade;
@property(nonatomic,strong)UIButton *back,*play,*rateButton,*mute,*exitButton;
@property(nonatomic,strong)UILabel *titleLabel,*timeLabel;
@property(nonatomic,strong)UISlider *seek;
@property(nonatomic,strong)NSTimer *sampleTimer,*hideTimer;
@property(nonatomic)BOOL retired,busy,dragging,leaving,wasPlaying;
- (void)stop;
- (void)refresh;
- (void)restoreOrientation:(UIViewController *)presenter;
@end
@implementation MizarVideoFullscreenController
- (BOOL)prefersStatusBarHidden{return YES;}
- (UIStatusBarStyle)preferredStatusBarStyle{return UIStatusBarStyleLightContent;}
- (BOOL)prefersHomeIndicatorAutoHidden{return YES;}
- (BOOL)shouldAutorotate{return YES;}
- (UIInterfaceOrientationMask)supportedInterfaceOrientations{return MizarFoldPortraitOnly(self.scene)?UIInterfaceOrientationMaskPortrait:(self.allowedOrientations?:UIInterfaceOrientationMaskAllButUpsideDown);}
- (UIInterfaceOrientation)preferredInterfaceOrientationForPresentation{return MizarFoldPortraitOnly(self.scene)?UIInterfaceOrientationPortrait:self.targetOrientation;}
- (BOOL)canBecomeFirstResponder{return YES;}
- (NSArray<UIKeyCommand *> *)keyCommands{return @[[UIKeyCommand keyCommandWithInput:UIKeyInputEscape modifierFlags:0 action:@selector(requestLeave)]];}
- (UIButton *)button:(NSString *)symbol label:(NSString *)label action:(SEL)action {
  UIButton *button=[UIButton buttonWithType:UIButtonTypeSystem];
  [button setImage:[UIImage systemImageNamed:symbol withConfiguration:[UIImageSymbolConfiguration configurationWithPointSize:17 weight:UIImageSymbolWeightSemibold]] forState:UIControlStateNormal];
  button.tintColor=UIColor.whiteColor;button.accessibilityLabel=label;button.layer.cornerRadius=20;
  [button addTarget:self action:action forControlEvents:UIControlEventTouchUpInside];[self.chrome addSubview:button];return button;
}
- (void)viewDidLoad {
  [super viewDidLoad];self.view.backgroundColor=UIColor.blackColor;
  self.videoLayer=[AVPlayerLayer playerLayerWithPlayer:self.player];self.videoLayer.videoGravity=[self.objectFit isEqual:@"cover"]?AVLayerVideoGravityResizeAspectFill:[self.objectFit isEqual:@"fill"]?AVLayerVideoGravityResize:AVLayerVideoGravityResizeAspect;[self.view.layer addSublayer:self.videoLayer];
  self.chrome=[[UIView alloc]initWithFrame:self.view.bounds];self.chrome.backgroundColor=UIColor.clearColor;[self.view addSubview:self.chrome];
  self.topShade=[CAGradientLayer layer];self.topShade.colors=@[(id)[UIColor colorWithWhite:0 alpha:.72].CGColor,(id)UIColor.clearColor.CGColor];[self.chrome.layer addSublayer:self.topShade];
  self.bottomShade=[CAGradientLayer layer];self.bottomShade.colors=@[(id)UIColor.clearColor.CGColor,(id)[UIColor colorWithWhite:0 alpha:.88].CGColor];[self.chrome.layer addSublayer:self.bottomShade];
  self.back=[self button:@"chevron.left" label:@"退出全屏" action:@selector(requestLeave)];
  self.play=[self button:@"play.fill" label:@"播放" action:@selector(togglePlayback)];self.play.backgroundColor=[UIColor colorWithWhite:0 alpha:.32];self.play.layer.cornerRadius=22;
  self.mute=[self button:@"speaker.wave.2.fill" label:@"静音" action:@selector(toggleMute)];
  self.exitButton=[self button:@"arrow.down.right.and.arrow.up.left" label:@"退出全屏" action:@selector(requestLeave)];
  self.rateButton=[UIButton buttonWithType:UIButtonTypeSystem];self.rateButton.tintColor=UIColor.whiteColor;self.rateButton.titleLabel.font=[UIFont systemFontOfSize:12 weight:UIFontWeightSemibold];self.rateButton.layer.cornerRadius=14;self.rateButton.backgroundColor=[UIColor colorWithWhite:0 alpha:.32];self.rateButton.accessibilityLabel=@"切换播放倍速";[self.rateButton addTarget:self action:@selector(cycleRate) forControlEvents:UIControlEventTouchUpInside];[self.chrome addSubview:self.rateButton];
  self.titleLabel=[UILabel new];self.titleLabel.text=@"视频播放";self.titleLabel.textColor=UIColor.whiteColor;self.titleLabel.font=[UIFont systemFontOfSize:15 weight:UIFontWeightSemibold];[self.chrome addSubview:self.titleLabel];
  self.timeLabel=[UILabel new];self.timeLabel.textColor=UIColor.whiteColor;self.timeLabel.font=[UIFont monospacedDigitSystemFontOfSize:12 weight:UIFontWeightMedium];self.timeLabel.accessibilityLabel=@"播放进度";[self.chrome addSubview:self.timeLabel];
  self.seek=[UISlider new];self.seek.minimumValue=0;self.seek.minimumTrackTintColor=UIColor.whiteColor;self.seek.maximumTrackTintColor=[UIColor colorWithWhite:1 alpha:.28];self.seek.accessibilityLabel=@"视频进度";
  UIGraphicsImageRenderer *renderer=[[UIGraphicsImageRenderer alloc]initWithSize:CGSizeMake(12,12)];UIImage *thumb=[renderer imageWithActions:^(UIGraphicsImageRendererContext *context){[UIColor.whiteColor setFill];[[UIBezierPath bezierPathWithOvalInRect:CGRectMake(0,0,12,12)]fill];}];[self.seek setThumbImage:thumb forState:UIControlStateNormal];
  [self.seek addTarget:self action:@selector(beginSeek) forControlEvents:UIControlEventTouchDown];[self.seek addTarget:self action:@selector(changeSeek) forControlEvents:UIControlEventValueChanged];[self.seek addTarget:self action:@selector(finishSeek) forControlEvents:UIControlEventTouchUpInside|UIControlEventTouchUpOutside];[self.seek addTarget:self action:@selector(cancelSeek) forControlEvents:UIControlEventTouchCancel];[self.chrome addSubview:self.seek];
  UITapGestureRecognizer *tap=[[UITapGestureRecognizer alloc]initWithTarget:self action:@selector(toggleChrome)];tap.delegate=self;tap.cancelsTouchesInView=NO;[self.view addGestureRecognizer:tap];
  UIScreenEdgePanGestureRecognizer *edge=[[UIScreenEdgePanGestureRecognizer alloc]initWithTarget:self action:@selector(backEdge:)];edge.edges=UIRectEdgeLeft;[self.view addGestureRecognizer:edge];
  __weak typeof(self) weak=self;self.sampleTimer=[NSTimer scheduledTimerWithTimeInterval:.25 repeats:YES block:^(NSTimer *timer){[weak refresh];}];[self refresh];
}
- (void)viewDidLayoutSubviews {
  [super viewDidLayoutSubviews];CGRect bounds=self.view.bounds;self.videoLayer.frame=bounds;self.chrome.frame=bounds;
  UIEdgeInsets safe=self.view.safeAreaInsets;CGFloat left=MAX(20,safe.left+16),right=MAX(20,safe.right+16),bottom=bounds.size.height-MAX(12,safe.bottom)-52;
  self.topShade.frame=CGRectMake(0,0,bounds.size.width,MAX(100,safe.top+74));self.bottomShade.frame=CGRectMake(0,MAX(0,bottom-60),bounds.size.width,bounds.size.height-MAX(0,bottom-60));
  self.back.frame=CGRectMake(left-8,safe.top+5,40,40);self.titleLabel.frame=CGRectMake(left+38,safe.top+7,MAX(0,bounds.size.width-left-right-42),36);
  self.seek.frame=CGRectMake(left,bottom-42,MAX(0,bounds.size.width-left-right),36);
  self.play.frame=CGRectMake(left,bottom,44,44);self.exitButton.frame=CGRectMake(bounds.size.width-right-36,bottom+2,36,40);self.mute.frame=CGRectMake(CGRectGetMinX(self.exitButton.frame)-46,bottom+2,36,40);self.rateButton.frame=CGRectMake(CGRectGetMinX(self.mute.frame)-54,bottom+8,46,28);
  self.timeLabel.frame=CGRectMake(left+56,bottom+7,MAX(0,CGRectGetMinX(self.rateButton.frame)-left-64),30);
}
- (void)viewDidAppear:(BOOL)animated {
  [super viewDidAppear:animated];[self becomeFirstResponder];[self setNeedsStatusBarAppearanceUpdate];
  if(@available(iOS 16.0,*)){[self setNeedsUpdateOfSupportedInterfaceOrientations];UIInterfaceOrientationMask mask=(UIInterfaceOrientationMask)(1<<self.preferredInterfaceOrientationForPresentation);__weak typeof(self) weak=self;[self.scene requestGeometryUpdateWithPreferences:[[UIWindowSceneGeometryPreferencesIOS alloc]initWithInterfaceOrientations:mask] errorHandler:^(NSError *error){dispatch_async(dispatch_get_main_queue(),^{MizarVideoFullscreenController *owner=weak;if(owner&&!owner.retired)owner.titleLabel.text=@"视频播放 · 可旋转设备";});}];}
  else [UIViewController attemptRotationToDeviceOrientation];
}
- (void)viewDidDisappear:(BOOL)animated {[super viewDidDisappear:animated];if(!self.retired&&!self.presentingViewController)[self requestLeave];}
- (void)restoreOrientation:(UIViewController *)presenter {
  if(!presenter.view.window||presenter.view.window.windowScene!=self.scene)return;
  if(@available(iOS 16.0,*)){[presenter setNeedsUpdateOfSupportedInterfaceOrientations];UIInterfaceOrientation restore=MizarFoldPortraitOnly(self.scene)?UIInterfaceOrientationPortrait:self.originalOrientation;if(restore!=UIInterfaceOrientationUnknown){[self.scene requestGeometryUpdateWithPreferences:[[UIWindowSceneGeometryPreferencesIOS alloc]initWithInterfaceOrientations:(UIInterfaceOrientationMask)(1<<restore)] errorHandler:^(__unused NSError *error){ /* Root policy stays intact if the system rejects restoration. */ }];}}
  else [UIViewController attemptRotationToDeviceOrientation];
  [presenter setNeedsStatusBarAppearanceUpdate];[presenter setNeedsUpdateOfHomeIndicatorAutoHidden];
}
- (BOOL)gestureRecognizer:(UIGestureRecognizer *)recognizer shouldReceiveTouch:(UITouch *)touch {for(UIView *view=touch.view;view;view=view.superview)if([view isKindOfClass:UIControl.class])return NO;return YES;}
- (void)backEdge:(UIScreenEdgePanGestureRecognizer *)gesture {if(gesture.state==UIGestureRecognizerStateEnded&&([gesture translationInView:self.view].x>60||[gesture velocityInView:self.view].x>500))[self requestLeave];}
static NSString *MizarVideoClock(double value){NSUInteger seconds=(NSUInteger)MAX(0,floor(isfinite(value)?value:0));return seconds>=3600?[NSString stringWithFormat:@"%lu:%02lu:%02lu",(unsigned long)(seconds/3600),(unsigned long)(seconds/60%60),(unsigned long)(seconds%60)]:[NSString stringWithFormat:@"%02lu:%02lu",(unsigned long)(seconds/60),(unsigned long)(seconds%60)];}
- (void)refresh {
  if(self.retired||!self.snapshot)return;NSDictionary *value=self.snapshot();if(!value)return;
  BOOL playing=[value[@"state"]isEqual:@"playing"];double duration=[value[@"duration"]doubleValue],current=self.dragging?self.seek.value:[value[@"currentTime"]doubleValue];
  if(!self.dragging){self.seek.maximumValue=isfinite(duration)&&duration>0?(float)duration:0;self.seek.value=isfinite(current)?(float)current:0;}
  self.timeLabel.text=[NSString stringWithFormat:@"%@ / %@",MizarVideoClock(current),MizarVideoClock(duration)];
  [self.play setImage:[UIImage systemImageNamed:playing?@"pause.fill":@"play.fill"] forState:UIControlStateNormal];self.play.accessibilityLabel=playing?@"暂停":@"播放";
  BOOL muted=[value[@"muted"]boolValue];[self.mute setImage:[UIImage systemImageNamed:muted?@"speaker.slash.fill":@"speaker.wave.2.fill"] forState:UIControlStateNormal];self.mute.accessibilityLabel=muted?@"取消静音":@"静音";
  [self.rateButton setTitle:[NSString stringWithFormat:@"%gx",[value[@"playbackRate"]doubleValue]] forState:UIControlStateNormal];
  self.play.enabled=self.rateButton.enabled=self.mute.enabled=!self.busy;self.seek.enabled=!self.busy&&duration>0;
  if(!playing||playing!=self.wasPlaying)[self reveal];self.wasPlaying=playing;
}
- (void)reveal {self.chrome.hidden=NO;[self.hideTimer invalidate];self.hideTimer=nil;if(!self.retired&&!self.busy&&!self.dragging&&[self.snapshot()[@"state"]isEqual:@"playing"]){__weak typeof(self) weak=self;self.hideTimer=[NSTimer scheduledTimerWithTimeInterval:3 repeats:NO block:^(NSTimer *timer){MizarVideoFullscreenController *owner=weak;if(owner&&!owner.retired&&!owner.busy&&!owner.dragging)owner.chrome.hidden=YES;}];}}
- (void)toggleChrome {if(self.retired||!self.snapshot)return;if(self.chrome.hidden)[self reveal];else if([self.snapshot()[@"state"]isEqual:@"playing"]&&!self.busy&&!self.dragging){self.chrome.hidden=YES;[self.hideTimer invalidate];self.hideTimer=nil;}}
- (void)run:(NSString *)name value:(NSNumber *)value {if(self.retired||self.busy||!self.command)return;self.busy=YES;[self reveal];[self refresh];__weak typeof(self) weak=self;self.command(name,value,^(BOOL completed){MizarVideoFullscreenController *owner=weak;if(!owner||owner.retired)return;owner.busy=NO;[owner refresh];if(!completed)owner.titleLabel.text=@"操作未完成，请重试";[owner reveal];});}
- (void)togglePlayback {if(!self.retired&&self.snapshot)[self run:[self.snapshot()[@"state"]isEqual:@"playing"]?@"pause":@"play" value:nil];}
- (void)toggleMute {if(!self.retired&&self.snapshot)[self run:@"muted" value:@(![self.snapshot()[@"muted"]boolValue])];}
- (void)cycleRate {if(self.retired||!self.snapshot)return;NSArray *rates=@[@.5,@.75,@1,@1.25,@1.5,@2];NSNumber *actual=self.snapshot()[@"playbackRate"];NSUInteger index=[rates indexOfObject:actual];[self run:@"rate" value:rates[index==NSNotFound?2:(index+1)%rates.count]];}
- (void)beginSeek {if(self.busy)return;self.dragging=YES;[self reveal];}
- (void)changeSeek {[self refresh];}
- (void)finishSeek {if(!self.dragging)return;self.dragging=NO;[self run:@"seek" value:@(self.seek.value)];}
- (void)cancelSeek {self.dragging=NO;[self refresh];[self reveal];}
- (void)requestLeave {if(self.retired||self.leaving)return;self.leaving=YES;[self.hideTimer invalidate];if(self.leave)self.leave();}
- (void)stop {if(self.retired)return;self.retired=YES;[self.sampleTimer invalidate];self.sampleTimer=nil;[self.hideTimer invalidate];self.hideTimer=nil;self.videoLayer.player=nil;self.player=nil;self.snapshot=nil;self.command=nil;self.leave=nil;}
- (void)dealloc {[self.sampleTimer invalidate];[self.hideTimer invalidate];}
@end

@implementation MizarVideoPlayer
- (void)emit:(NSString *)event {if(self.surface&&self.ready)MizarEmitVideoSurfaceEvent(self.surface,@{@"event":event,@"state":[self state]});}
- (void)sample {
  if(!self.ready||!self.player||self.closing)return;
  if(self.player.currentItem.status==AVPlayerItemStatusFailed){[self failure:[self.player.currentItem.error.domain isEqual:NSURLErrorDomain]?@"NETWORK_ERROR":@"MEDIA_ERROR"];return;}
  NSString *state=[self state][@"state"];
  if(![state isEqual:self.lastPlaybackState]){self.lastPlaybackState=state;if([state isEqual:@"playing"]||[state isEqual:@"paused"])[self emit:[state isEqual:@"playing"]?@"play":@"pause"];}
  [self emit:@"timeupdate"];
}
- (void)emitFullscreen:(BOOL)value {
  if(self.fullscreenPresented==value)return;self.fullscreenPresented=value;
  if(self.surface&&self.ready&&self.requestId)MizarEmitVideoSurfaceEvent(self.surface,@{@"event":@"fullscreenchange",@"fullscreen":@(value),@"state":[self state]});
}
- (void)completeFullscreen:(NSString *)code {
  void(^reply)(NSDictionary *)=self.fullscreenReply;self.fullscreenReply=nil;
  if(reply)reply(code?MizarVideoFailure(code):self.ready&&self.requestId?@{@"data":[self state]}:MizarVideoFailure(@"CANCELLED"));
}
- (void)emitTerminalError {
  NSString *code=self.terminalError,*identifier=self.terminalRequestId;UIView *surface=self.terminalSurface;
  self.terminalError=nil;self.terminalRequestId=nil;self.terminalSurface=nil;
  if(code&&identifier&&surface)MizarEmitVideoSurfaceEvent(surface,@{@"event":@"error",@"requestId":identifier,@"code":code});
}
- (void)restoreInlineFrom:(MizarVideoFullscreenController *)controller {
  if(self.fullscreenController!=controller)return;
  [controller stop];self.fullscreenController=nil;self.fullscreenTransition=NO;self.fullscreenExitPending=NO;
  if(self.surface&&self.ready&&!self.closing&&!self.disposed&&self.active()&&self.surface.window){__weak typeof(self) weak=self;MizarBindVideoSurface(self.surface,self.player,^{[weak close];});MizarSetVideoSurfaceFit(self.surface,self.objectFit);}
  [self emitFullscreen:NO];[controller restoreOrientation:controller.originalPresenter];
}
- (void)requestFullscreenExit {
  if(!self.fullscreenController||self.closing)return;
  if(self.fullscreenTransition){if(!self.fullscreenPresented)self.fullscreenExitPending=YES;return;}
  __weak typeof(self) weak=self;[self setFullscreen:NO reply:^(NSDictionary *result){MizarVideoPlayer *owner=weak;if(owner&&result[@"error"]&&!owner.closing)[owner failure:result[@"error"][@"code"]?:@"MEDIA_ERROR"];}];
}
- (void)setFullscreen:(BOOL)enter reply:(void(^)(NSDictionary *))reply {
  if(!self.surface){if(reply)reply(MizarVideoFailure(@"UNSUPPORTED"));return;}
  if(self.fullscreenTransition){if(reply)reply(MizarVideoFailure(@"RESOURCE_EXHAUSTED"));return;}
  if((enter&&self.fullscreenController)||(!enter&&!self.fullscreenController)){if(reply)reply(@{@"data":[self state]});return;}
  if(!self.ready||self.closing||self.disposed||!self.active()||!self.surface.window){if(reply)reply(MizarVideoFailure(@"CANCELLED"));return;}
  self.fullscreenReply=[reply copy];
  NSUInteger transition=++self.fullscreenGeneration;
  if(!enter){
    MizarVideoFullscreenController *controller=self.fullscreenController;self.fullscreenTransition=YES;controller.leaving=YES;
    void(^done)(void)=^{if(self.fullscreenController!=controller)return;void(^callback)(NSDictionary *)=self.fullscreenReply;self.fullscreenReply=nil;[self restoreInlineFrom:controller];if(callback)callback(!self.closing&&self.ready&&self.requestId?@{@"data":[self state]}:MizarVideoFailure(@"CANCELLED"));if(self.closing)[self close];};
    if(controller.presentingViewController){[controller dismissViewControllerAnimated:YES completion:done];}else done();
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,(int64_t)(3*NSEC_PER_SEC)),dispatch_get_main_queue(),^{if(self.fullscreenController==controller&&self.fullscreenTransition&&self.fullscreenGeneration==transition){if(!controller.presentingViewController&&!controller.view.window)done();else{[self completeFullscreen:@"TIMEOUT"];self.fullscreenTransition=NO;[self close];}}});return;
  }
  UIViewController *presenter=self.presenter();UIWindowScene *scene=presenter.view.window.windowScene;
  if(!presenter||!scene||presenter.presentedViewController){[self completeFullscreen:@"RESOURCE_EXHAUSTED"];return;}
  MizarVideoFullscreenController *controller=[MizarVideoFullscreenController new];controller.player=self.player;controller.objectFit=self.objectFit;controller.scene=scene;controller.originalPresenter=presenter;
  controller.originalOrientation=scene.interfaceOrientation;
  if(@available(iOS 16.0,*))controller.originalOrientation=scene.effectiveGeometry.interfaceOrientation;
  NSArray *names=NSBundle.mainBundle.infoDictionary[presenter.traitCollection.userInterfaceIdiom==UIUserInterfaceIdiomPad&&NSBundle.mainBundle.infoDictionary[@"UISupportedInterfaceOrientations~ipad"]?@"UISupportedInterfaceOrientations~ipad":@"UISupportedInterfaceOrientations"];
  UIInterfaceOrientationMask allowed=0;for(NSString *name in names){if([name isEqual:@"UIInterfaceOrientationPortrait"])allowed|=UIInterfaceOrientationMaskPortrait;else if([name isEqual:@"UIInterfaceOrientationLandscapeLeft"])allowed|=UIInterfaceOrientationMaskLandscapeLeft;else if([name isEqual:@"UIInterfaceOrientationLandscapeRight"])allowed|=UIInterfaceOrientationMaskLandscapeRight;else if([name isEqual:@"UIInterfaceOrientationPortraitUpsideDown"])allowed|=UIInterfaceOrientationMaskPortraitUpsideDown;}controller.allowedOrientations=allowed?:UIInterfaceOrientationMaskPortrait;
  UIInterfaceOrientation target=controller.originalOrientation;
  if(self.size.width>self.size.height&&(allowed&UIInterfaceOrientationMaskLandscape))target=UIInterfaceOrientationIsLandscape(target)?target:(allowed&UIInterfaceOrientationMaskLandscapeRight?UIInterfaceOrientationLandscapeRight:UIInterfaceOrientationLandscapeLeft);
  if(target==UIInterfaceOrientationUnknown||!(controller.allowedOrientations&(1<<target)))target=controller.allowedOrientations&UIInterfaceOrientationMaskPortrait?UIInterfaceOrientationPortrait:controller.allowedOrientations&UIInterfaceOrientationMaskLandscapeRight?UIInterfaceOrientationLandscapeRight:UIInterfaceOrientationLandscapeLeft;
  controller.targetOrientation=target;controller.modalPresentationStyle=UIModalPresentationOverFullScreen;controller.modalPresentationCapturesStatusBarAppearance=YES;controller.modalInPresentation=YES;
  __weak typeof(self) weak=self;__weak MizarVideoFullscreenController *weakController=controller;NSString *identifier=self.requestId;
  controller.snapshot=^NSDictionary *{MizarVideoPlayer *owner=weak;return owner&&owner.ready&&!owner.closing&&[owner.requestId isEqual:identifier]?[owner state]:nil;};
  controller.command=^(NSString *command,NSNumber *value,void(^done)(BOOL)){MizarVideoPlayer *owner=weak;if(!owner||owner.fullscreenController!=weakController||owner.closing){done(NO);return;}NSMutableDictionary *args=[@{@"requestId":identifier,@"command":command}mutableCopy];if(value)args[@"value"]=value;[owner invoke:@"controlVideoPlayer" args:args reply:^(NSDictionary *result){done(result[@"error"]==nil);}];};
  controller.leave=^{MizarVideoPlayer *owner=weak;if(owner&&owner.fullscreenController==weakController)[owner requestFullscreenExit];};
  self.fullscreenController=controller;self.fullscreenTransition=YES;
  // Keep the registered inline view/placeholder in its original hierarchy.
  // overFullScreen does not remove the underlying Lynx viewport or emit hide.
  MizarBindVideoSurface(self.surface,nil,^{[weak close];});
  @try {[presenter presentViewController:controller animated:YES completion:^{if(self.fullscreenController!=controller)return;self.fullscreenTransition=NO;if(self.closing||self.disposed||!self.active()){[self completeFullscreen:@"CANCELLED"];[self close];return;}if(!controller.presentingViewController||!controller.view.window){[self restoreInlineFrom:controller];[self completeFullscreen:@"SYSTEM_ERROR"];return;}void(^callback)(NSDictionary *)=self.fullscreenReply;self.fullscreenReply=nil;[self emitFullscreen:YES];if(callback)callback(!self.closing&&self.ready&&self.requestId?@{@"data":[self state]}:MizarVideoFailure(@"CANCELLED"));if(self.fullscreenExitPending){self.fullscreenExitPending=NO;[self requestFullscreenExit];}}];}
  @catch(__unused NSException *error){[self restoreInlineFrom:controller];[self completeFullscreen:@"SYSTEM_ERROR"];}
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW,(int64_t)(3*NSEC_PER_SEC)),dispatch_get_main_queue(),^{if(self.fullscreenController==controller&&self.fullscreenTransition&&self.fullscreenGeneration==transition){[self completeFullscreen:@"TIMEOUT"];self.fullscreenTransition=NO;[self close];}});
}
- (instancetype)initWithFiles:(id<MizarFontFiles>)files presenter:(UIViewController *(^)(void))presenter active:(BOOL(^)(void))active{return [self initWithFiles:files presenter:presenter active:active viewOwner:nil];}
- (instancetype)initWithFiles:(id<MizarFontFiles>)files presenter:(UIViewController *(^)(void))presenter active:(BOOL(^)(void))active viewOwner:(id)viewOwner{if((self=[super init])){_files=files;_presenter=[presenter copy];_active=[active copy];_viewOwner=viewOwner;_closeReplies=[NSMutableArray new];[NSNotificationCenter.defaultCenter addObserver:self selector:@selector(background:) name:UIApplicationDidEnterBackgroundNotification object:nil];}return self;}
+ (BOOL)handles:(NSString*)action{return [@[@"createVideoPlayer",@"controlVideoPlayer",@"closeVideoPlayer"]containsObject:action];}
- (void)background:(NSNotification*)note{[self close];}
- (void)background{[self close];}
- (NSDictionary*)state{double current=CMTimeGetSeconds(self.player.currentTime);if(!isfinite(current)||current<0)current=0;NSString *state=self.ended?@"ended":self.player.rate>0?@"playing":@"paused";return @{@"id":self.requestId,@"state":state,@"currentTime":@(MIN(current,self.duration)),@"duration":@(self.duration),@"width":@(self.size.width),@"height":@(self.size.height),@"playbackRate":@(self.rate),@"muted":@(self.muted),@"loop":@(self.loop)};}
- (void)failure:(NSString*)code{if(self.requestId&&!self.terminalError){self.terminalError=code;self.terminalRequestId=self.requestId;self.terminalSurface=self.surface;}void(^reply)(NSDictionary*)=self.prepareReply;self.prepareReply=nil;[self close];if(reply)reply(MizarVideoFailure(code));}
- (void)invoke:(NSString*)action args:(NSDictionary*)args reply:(void(^)(NSDictionary*))reply{if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self invoke:action args:args reply:reply];});return;}NSArray *allowed=[action isEqual:@"createVideoPlayer"]?@[@"requestId",@"fileId",@"src",@"autoplay",@"viewId",@"muted",@"loop",@"objectFit"]:[action isEqual:@"controlVideoPlayer"]?@[@"requestId",@"command",@"value"]:@[@"requestId"];if(![args isKindOfClass:NSDictionary.class]||![args[@"requestId"]isKindOfClass:NSString.class]||![args[@"requestId"]length]||[args[@"requestId"]length]>256){reply(MizarVideoFailure(@"INVALID_ARGUMENT"));return;}for(NSString *key in args)if(![allowed containsObject:key]){reply(MizarVideoFailure(@"INVALID_ARGUMENT"));return;}NSString *identifier=args[@"requestId"];
  if([action isEqual:@"closeVideoPlayer"]){if(![self.requestId isEqual:identifier]){reply(@{@"data":NSNull.null});return;}[self.closeReplies addObject:[reply copy]];[self close];return;}
  if(self.disposed||self.closing||!self.active()){reply(MizarVideoFailure(@"CANCELLED"));return;}
  if([action isEqual:@"createVideoPlayer"]){if((args[@"fileId"]!=nil)==(args[@"src"]!=nil)||(![args[@"fileId"]isKindOfClass:NSString.class]&&![args[@"src"]isKindOfClass:NSString.class])||![args[@"autoplay"]isKindOfClass:NSNumber.class]||(args[@"muted"]&&CFGetTypeID((__bridge CFTypeRef)args[@"muted"])!=CFBooleanGetTypeID())||(args[@"loop"]&&CFGetTypeID((__bridge CFTypeRef)args[@"loop"])!=CFBooleanGetTypeID())||(args[@"objectFit"]&&![@[@"contain",@"cover",@"fill"]containsObject:args[@"objectFit"]])||(args[@"viewId"]&&![args[@"viewId"]isKindOfClass:NSString.class])){reply(MizarVideoFailure(@"INVALID_ARGUMENT"));return;}if(MizarVisibleVideo){reply(MizarVideoFailure(@"RESOURCE_EXHAUSTED"));return;}UIViewController *presenter=self.presenter();UIView *surface=args[@"viewId"]?MizarResolveVideoSurface(self.viewOwner,args[@"viewId"]):nil;if(args[@"viewId"]&&!surface){reply(MizarVideoFailure(@"CANCELLED"));return;}if(!surface&&(!presenter||presenter.presentedViewController)){reply(MizarVideoFailure(@"RESOURCE_EXHAUSTED"));return;}NSURL *remote=args[@"src"]?MizarNetworkVideoURL(args[@"src"]):nil;if(args[@"src"]&&!remote){reply(MizarVideoFailure(@"INVALID_ARGUMENT"));return;}self.surface=surface;NSDictionary *lease=remote?nil:[self.files fontAcquireFile:args[@"fileId"]];NSURL *url=remote?:lease[@"url"];if(!remote&&(!lease||![url isKindOfClass:NSURL.class]||!url.isFileURL)){self.surface=nil;reply(MizarVideoFailure(@"INVALID_ARGUMENT"));return;}self.lease=lease;self.requestId=identifier;self.prepareReply=reply;MizarVisibleVideo=self;self.rate=1;self.ended=NO;self.muted=[args[@"muted"]boolValue];self.loop=[args[@"loop"]boolValue];self.objectFit=args[@"objectFit"]?:@"contain";struct stat info;if(!remote&&(lstat(url.fileSystemRepresentation,&info)||!S_ISREG(info.st_mode)||info.st_nlink!=1||info.st_size<=0||info.st_size>52428800)){[self failure:@"MEDIA_ERROR"];return;}self.asset=[AVURLAsset URLAssetWithURL:url options:nil];AVURLAsset *asset=self.asset;__weak typeof(self) weak=self;if(surface)MizarBindVideoSurface(surface,nil,^{[weak close];});
    self.preparing=YES;self.timer=[NSTimer scheduledTimerWithTimeInterval:30 repeats:NO block:^(NSTimer *timer){[weak failure:@"TIMEOUT"];}];
    [asset loadValuesAsynchronouslyForKeys:@[@"tracks",@"duration",@"playable"] completionHandler:^{dispatch_async(dispatch_get_main_queue(),^{MizarVideoPlayer *owner=weak;if(!owner||owner.asset!=asset)return;owner.preparing=NO;if(owner.closing){[owner close];return;}if(owner.disposed||!owner.active()||(owner.surface&&!owner.surface.window)){[owner failure:@"CANCELLED"];return;}NSError *error=nil;for(NSString *key in @[@"tracks",@"duration",@"playable"])if([asset statusOfValueForKey:key error:&error]!=AVKeyValueStatusLoaded){[owner failure:[error.domain isEqual:NSURLErrorDomain]?@"NETWORK_ERROR":@"MEDIA_ERROR"];return;}AVAssetTrack *track=[asset tracksWithMediaType:AVMediaTypeVideo].firstObject;double duration=CMTimeGetSeconds(asset.duration);CGSize size=CGSizeApplyAffineTransform(track.naturalSize,track.preferredTransform);size=CGSizeMake(fabs(size.width),fabs(size.height));if(!asset.playable||!track||!isfinite(duration)||duration<=0||size.width<=0||size.height<=0){[owner failure:@"MEDIA_ERROR"];return;}owner.duration=duration;owner.size=size;owner.player=[AVPlayer playerWithPlayerItem:[AVPlayerItem playerItemWithAsset:asset]];owner.player.muted=owner.muted;owner.endedObserver=[NSNotificationCenter.defaultCenter addObserverForName:AVPlayerItemDidPlayToEndTimeNotification object:owner.player.currentItem queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *note){MizarVideoPlayer *actual=weak;AVPlayer *playing=actual.player;if(!actual||actual.closing||!playing)return;if(actual.loop){[playing seekToTime:kCMTimeZero toleranceBefore:kCMTimeZero toleranceAfter:kCMTimeZero completionHandler:^(BOOL finished){dispatch_async(dispatch_get_main_queue(),^{if(finished&&actual.player==playing&&!actual.closing&&!actual.disposed)playing.rate=actual.rate;});}];}else{actual.ended=YES;[actual emit:@"ended"];}}];void(^prepared)(void)=^{MizarVideoPlayer *actual=weak;if(!actual||actual.asset!=asset)return;actual.presenting=NO;if(actual.closing||actual.disposed||!actual.active()){[actual failure:@"CANCELLED"];return;}actual.ready=YES;if(actual.surface)MizarSetVideoSurfaceFit(actual.surface,actual.objectFit);[actual.timer invalidate];actual.timer=nil;if([args[@"autoplay"]boolValue])[actual.player play];void(^callback)(NSDictionary*)=actual.prepareReply;actual.prepareReply=nil;if(callback)callback(@{@"data":[actual state]});[actual emit:@"ready"];actual.eventTimer=[NSTimer scheduledTimerWithTimeInterval:.25 repeats:YES block:^(NSTimer *timer){[weak sample];}];[actual sample];};if(owner.surface){MizarBindVideoSurface(owner.surface,owner.player,^{[weak close];});prepared();}else{owner.controller=[MizarVideoController new];owner.controller.sourceScene=presenter.view.window.windowScene;owner.controller.player=owner.player;owner.controller.videoGravity=[owner.objectFit isEqual:@"cover"]?AVLayerVideoGravityResizeAspectFill:[owner.objectFit isEqual:@"fill"]?AVLayerVideoGravityResize:AVLayerVideoGravityResizeAspect;owner.controller.allowsPictureInPicturePlayback=NO;owner.controller.modalPresentationStyle=UIModalPresentationFullScreen;owner.controller.closed=^{[weak close];};owner.presenting=YES;[presenter presentViewController:owner.controller animated:YES completion:prepared];}});}];return;
  }
  if(!self.ready||![self.requestId isEqual:identifier]){reply(MizarVideoFailure(@"CANCELLED"));return;}NSString *command=args[@"command"];if([command isEqual:@"fullscreen"]||[command isEqual:@"requestFullscreen"]||[command isEqual:@"exitFullscreen"]){[self setFullscreen:![command isEqual:@"exitFullscreen"] reply:reply];return;}if([command isEqual:@"play"]){self.ended=NO;self.player.rate=self.rate;}else if([command isEqual:@"pause"])[self.player pause];else if([command isEqual:@"seek"]){NSNumber *value=args[@"value"];if(![value isKindOfClass:NSNumber.class]||!isfinite(value.doubleValue)||value.doubleValue<0||value.doubleValue>self.duration){reply(MizarVideoFailure(@"INVALID_ARGUMENT"));return;}AVPlayer *player=self.player;self.ended=NO;[player seekToTime:CMTimeMakeWithSeconds(value.doubleValue,600) toleranceBefore:kCMTimeZero toleranceAfter:kCMTimeZero completionHandler:^(BOOL finished){dispatch_async(dispatch_get_main_queue(),^{reply(finished&&self.player==player?@{@"data":[self state]}:MizarVideoFailure(@"CANCELLED"));});}];return;}else if([command isEqual:@"rate"]){NSNumber *value=args[@"value"];if(![@[@.5,@.75,@1,@1.25,@1.5,@2]containsObject:value]){reply(MizarVideoFailure(@"INVALID_ARGUMENT"));return;}self.rate=value.floatValue;if(self.player.rate>0)self.player.rate=self.rate;}else if([command isEqual:@"muted"]||[command isEqual:@"loop"]){id value=args[@"value"];if(!value||CFGetTypeID((__bridge CFTypeRef)value)!=CFBooleanGetTypeID()){reply(MizarVideoFailure(@"INVALID_ARGUMENT"));return;}if([command isEqual:@"muted"]){self.muted=[value boolValue];self.player.muted=self.muted;}else self.loop=[value boolValue];}else if([command isEqual:@"objectFit"]){NSString *fit=args[@"value"];if(![@[@"contain",@"cover",@"fill"]containsObject:fit]){reply(MizarVideoFailure(@"INVALID_ARGUMENT"));return;}self.objectFit=fit;self.fullscreenController.videoLayer.videoGravity=[fit isEqual:@"cover"]?AVLayerVideoGravityResizeAspectFill:[fit isEqual:@"fill"]?AVLayerVideoGravityResize:AVLayerVideoGravityResizeAspect;if(self.surface)MizarSetVideoSurfaceFit(self.surface,fit);self.controller.videoGravity=[fit isEqual:@"cover"]?AVLayerVideoGravityResizeAspectFill:[fit isEqual:@"fill"]?AVLayerVideoGravityResize:AVLayerVideoGravityResizeAspect;}else if(![command isEqual:@"state"]){reply(MizarVideoFailure(@"INVALID_ARGUMENT"));return;}[self sample];reply(self.ready?@{@"data":[self state]}:MizarVideoFailure(@"CANCELLED"));
}
- (void)close {
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self close];});return;}
  self.closing=YES;if(!MizarVideoCleanup)MizarVideoCleanup=[NSMutableSet new];[MizarVideoCleanup addObject:self];
  [self completeFullscreen:@"CANCELLED"];
  void(^reply)(NSDictionary*)=self.prepareReply;self.prepareReply=nil;[self.timer invalidate];self.timer=nil;[self.eventTimer invalidate];self.eventTimer=nil;if(self.endedObserver){[NSNotificationCenter.defaultCenter removeObserver:self.endedObserver];self.endedObserver=nil;}
  [self.asset cancelLoading];[self.player pause];[self.player.currentItem cancelPendingSeeks];
  if(reply)reply(MizarVideoFailure(@"CANCELLED"));
  // Actual asset callback and UIKit transition completion own the close barrier.
  if(self.preparing||self.presenting||self.dismissing||self.fullscreenTransition)return;
  if(self.fullscreenController){MizarVideoFullscreenController *fullscreen=self.fullscreenController;[fullscreen stop];self.dismissing=YES;void(^finished)(void)=^{self.dismissing=NO;[self restoreInlineFrom:fullscreen];[self close];};if(fullscreen.presentingViewController)[fullscreen dismissViewControllerAnimated:NO completion:finished];else finished();return;}
  [self.player replaceCurrentItemWithPlayerItem:nil];self.player=nil;self.controller.player=nil;self.controller.closed=nil;
  if(self.surface){MizarBindVideoSurface(self.surface,nil,nil);self.surface=nil;}
  // A terminal error is delivered after fullscreen:false and decoder teardown,
  // never followed by a ready fullscreen snapshot reviving the failed session.
  [self emitTerminalError];
  MizarVideoController *controller=self.controller;
  if(controller.presentingViewController){self.dismissing=YES;[controller dismissViewControllerAnimated:NO completion:^{self.dismissing=NO;self.controller=nil;[self finishClose];}];return;}
  self.controller=nil;[self finishClose];
}
- (void)finishClose {
  if(self.lease&&![self.files fontReleaseLease:self.lease[@"token"]]){for(void(^reply)(NSDictionary*) in self.closeReplies)reply(MizarVideoFailure(@"MEDIA_ERROR"));[self.closeReplies removeAllObjects];return;}
  self.lease=nil;self.asset=nil;self.ready=NO;self.closing=NO;self.requestId=nil;if(MizarVisibleVideo==self)MizarVisibleVideo=nil;
  for(void(^reply)(NSDictionary*) in self.closeReplies)reply(@{@"data":NSNull.null});[self.closeReplies removeAllObjects];
  if(self.disposed)self.files=nil;[MizarVideoCleanup removeObject:self];
}
- (void)dispose{self.disposed=YES;[self close];[NSNotificationCenter.defaultCenter removeObserver:self];}
- (void)dealloc{[NSNotificationCenter.defaultCenter removeObserver:self];}
@end
