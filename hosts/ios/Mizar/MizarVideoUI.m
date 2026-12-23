#import "MizarVideoUI.h"
#import <Lynx/LynxPropsProcessor.h>
#import <Lynx/LynxUIContext.h>
#import <Lynx/LynxEventEmitter.h>
#import <Lynx/LynxEvent.h>

@interface MizarVideoSurface:UIView
@property(nonatomic,weak)id owner;
@property(nonatomic,copy)NSString *token;
@property(nonatomic,copy)void(^invalidated)(void);
@property(nonatomic,copy)void(^event)(NSDictionary *);
@end
static NSMapTable *VideoSurfaces;
static NSMapTable *VideoMap(id owner,BOOL create){if(!owner)return nil;if(!VideoSurfaces)VideoSurfaces=[NSMapTable weakToStrongObjectsMapTable];NSMapTable *map=[VideoSurfaces objectForKey:owner];if(!map&&create){map=[NSMapTable strongToWeakObjectsMapTable];[VideoSurfaces setObject:map forKey:owner];}return map;}
UIView *MizarResolveVideoSurface(id owner,NSString *token){MizarVideoSurface *view=[VideoMap(owner,NO)objectForKey:token];return view.window?view:nil;}
void MizarBindVideoSurface(UIView *surface,AVPlayer *player,void(^invalidated)(void)){if(![surface isKindOfClass:MizarVideoSurface.class])return;MizarVideoSurface *view=(MizarVideoSurface *)surface;view.invalidated=invalidated;((AVPlayerLayer *)view.layer).player=player;}
void MizarEmitVideoSurfaceEvent(UIView *surface,NSDictionary *detail){if([surface isKindOfClass:MizarVideoSurface.class]){MizarVideoSurface *view=(MizarVideoSurface *)surface;if(view.event)view.event(detail);}}
void MizarSetVideoSurfaceFit(UIView *surface,NSString *fit){if([surface isKindOfClass:MizarVideoSurface.class])((AVPlayerLayer *)surface.layer).videoGravity=[fit isEqual:@"cover"]?AVLayerVideoGravityResizeAspectFill:[fit isEqual:@"fill"]?AVLayerVideoGravityResize:AVLayerVideoGravityResizeAspect;}
@implementation MizarVideoSurface
+ (Class)layerClass{return AVPlayerLayer.class;}
- (instancetype)initWithFrame:(CGRect)frame{if((self=[super initWithFrame:frame])){self.backgroundColor=UIColor.blackColor;self.clipsToBounds=YES;((AVPlayerLayer *)self.layer).videoGravity=AVLayerVideoGravityResizeAspect;}return self;}
- (void)didMoveToWindow{[super didMoveToWindow];if(self.event)self.event(@{@"mounted":@(self.window!=nil)});if(!self.window){void(^callback)(void)=self.invalidated;self.invalidated=nil;if(callback)callback();}}
- (void)remove{void(^callback)(void)=self.invalidated;self.invalidated=nil;if(callback)callback();((AVPlayerLayer *)self.layer).player=nil;NSMapTable *map=VideoMap(self.owner,NO);if([map objectForKey:self.token]==self)[map removeObjectForKey:self.token];if(self.event)self.event(@{@"mounted":@NO});self.event=nil;}
@end
@implementation MizarVideoUI
- (UIView *)createView{MizarVideoSurface *view=[[MizarVideoSurface alloc]initWithFrame:CGRectZero];__weak typeof(self) weak=self;view.event=^(NSDictionary *detail){MizarVideoUI *owner=weak;if(owner){LynxCustomEvent *event=[[LynxDetailEvent alloc]initWithName:@"videostate" targetSign:owner.sign detail:detail];[owner.context.eventEmitter dispatchCustomEvent:event];}};return view;}
LYNX_PROP_SETTER("video-token",setVideoToken,NSString *){MizarVideoSurface *view=(MizarVideoSurface *)self.view;id scope=self.context.lynxModuleExtraData;if([view.token isEqual:value]&&view.owner==scope)return;if(view.token||!scope||!value.length||value.length>160||[value rangeOfString:@"^[A-Za-z0-9_.:-]+$" options:NSRegularExpressionSearch].location==NSNotFound){if(view.event)view.event(@{@"mounted":@NO});return;}NSMapTable *map=VideoMap(scope,YES);MizarVideoSurface *old=[map objectForKey:value];if(old&&old!=view){if(view.event)view.event(@{@"mounted":@NO});return;}view.owner=scope;view.token=value;[map setObject:view forKey:value];if(view.window&&view.event)view.event(@{@"mounted":@YES});}
- (void)onNodeRemoved{[(MizarVideoSurface *)self.view remove];[super onNodeRemoved];}
@end
