#import "MizarScreenPrivacy.h"
#import "MizarSceneLifecycle.h"
static NSDictionary *SPError(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Screen privacy operation did not complete."}};}
static BOOL SPKeys(NSDictionary *args,NSArray *keys){if(![args isKindOfClass:NSDictionary.class]||args.count!=keys.count)return NO;for(id key in args)if(![keys containsObject:key])return NO;return YES;}
static BOOL SPIdentifier(id value){return [value isKindOfClass:NSString.class]&&[value length]>0&&[value length]<=160&&[value rangeOfCharacterFromSet:[[NSCharacterSet characterSetWithCharactersInString:@"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_.:-"] invertedSet]].location==NSNotFound;}
@class SPCover;
@interface MizarScreenPrivacy()
@property(nonatomic,weak) UIView *view;
@property(nonatomic,copy) BOOL(^foreground)(void);
@property(nonatomic,copy) void(^emit)(NSDictionary *);
@property(nonatomic,strong) NSMutableDictionary<NSString *,NSString *> *watches;
@property(nonatomic,strong) NSMutableSet<NSString *> *masks;
@property(nonatomic,strong) NSMutableArray *observers;
@property(nonatomic,strong) SPCover *cover;
@property(nonatomic,assign) BOOL disposed,inactive;
- (void)syncCover;
@end
@interface SPCover:NSObject
@property(nonatomic,weak) UIWindow *window;
@property(nonatomic,strong) UIView *view;
@property(nonatomic,strong) NSHashTable<MizarScreenPrivacy *> *owners;
@end
@implementation SPCover @end
static NSMapTable<UIWindow *,SPCover *> *SPCovers(void){static NSMapTable *covers;static dispatch_once_t once;dispatch_once(&once,^{covers=[NSMapTable weakToStrongObjectsMapTable];});return covers;}
@implementation MizarScreenPrivacy
+ (BOOL)handles:(NSString *)action{return [@[@"getScreenPrivacyCapabilities",@"getScreenCaptureState",@"startScreenPrivacyListener",@"stopScreenPrivacyListener",@"configureBackgroundPrivacyMask"] containsObject:action];}
- (instancetype)initWithView:(UIView *)view foreground:(BOOL(^)(void))foreground emit:(void(^)(NSDictionary *))emit{if((self=[super init])){self.view=view;self.foreground=foreground;self.emit=emit;self.watches=[NSMutableDictionary dictionary];self.masks=[NSMutableSet set];self.observers=[NSMutableArray array];__weak typeof(self) weak=self;
  [self.observers addObject:[NSNotificationCenter.defaultCenter addObserverForName:UIApplicationUserDidTakeScreenshotNotification object:nil queue:NSOperationQueue.mainQueue usingBlock:^(__unused NSNotification *notification){MizarScreenPrivacy *owner=weak;[owner publish:@{@"kind":@"screenshot",@"source":@"ios-uikit",@"scope":@"application"} kind:@"screenshot"];}]];
  [self.observers addObject:[NSNotificationCenter.defaultCenter addObserverForName:UIScreenCapturedDidChangeNotification object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *notification){MizarScreenPrivacy *owner=weak;if(owner.view.window.screen&&notification.object==owner.view.window.screen){NSMutableDictionary *event=[[owner state] mutableCopy];event[@"kind"]=@"capture";[owner publish:event kind:@"capture"];}}]];
  [self.observers addObject:[NSNotificationCenter.defaultCenter addObserverForName:UISceneWillDeactivateNotification object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *notification){MizarScreenPrivacy *owner=weak;if(MizarSceneNotificationOwnsView(notification,owner.view)){owner.inactive=YES;[owner syncCover];}}]];
  [self.observers addObject:[NSNotificationCenter.defaultCenter addObserverForName:UISceneDidActivateNotification object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *notification){MizarScreenPrivacy *owner=weak;if(MizarSceneNotificationOwnsView(notification,owner.view)){owner.inactive=NO;[owner syncCover];}}]];
 }return self;}
- (NSDictionary *)capabilities{return @{@"source":@"ios-uikit",@"screenshotEvents":@YES,@"captureState":@YES,@"captureEvents":@YES,@"backgroundMask":@(self.view.window!=nil),@"screenshotScope":@"application",@"captureScope":@"owned-screen",@"captureIncludesMirroring":@YES,@"screenshotPrevention":@NO};}
- (NSDictionary *)state{return @{@"source":@"ios-uikit",@"captured":@(self.view.window.screen.isCaptured),@"scope":@"owned-screen",@"includesMirroring":@YES};}
- (void)publish:(NSDictionary *)event kind:(NSString *)kind{if(self.disposed||!self.foreground())return;for(NSString *identifier in self.watches.allKeys)if([self.watches[identifier] isEqual:kind]){@try{self.emit(@{@"subscriptionId":identifier,@"event":event});}@catch(__unused NSException *error){}}}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply{
  BOOL stop=[action isEqual:@"stopScreenPrivacyListener"],mask=[action isEqual:@"configureBackgroundPrivacyMask"];if(self.disposed&&!stop&&!mask){reply(SPError(@"CANCELLED"));return;}
  if([action isEqual:@"getScreenPrivacyCapabilities"]||[action isEqual:@"getScreenCaptureState"]){if(!SPKeys(args,@[])){reply(SPError(@"INVALID_ARGUMENT"));return;}BOOL query=[action isEqual:@"getScreenCaptureState"];if(query&&(!self.view.window.screen||!self.foreground())){reply(SPError(@"CANCELLED"));return;}reply(@{@"data":query?[self state]:[self capabilities]});return;}
  if(mask){NSNumber *enabled=args[@"enabled"];if(!SPKeys(args,@[@"ownerId",@"enabled"])||!SPIdentifier(args[@"ownerId"])||![enabled isKindOfClass:NSNumber.class]||CFGetTypeID((__bridge CFTypeRef)enabled)!=CFBooleanGetTypeID()){reply(SPError(@"INVALID_ARGUMENT"));return;}NSString *identifier=args[@"ownerId"];if(enabled.boolValue){if(self.disposed||!self.foreground()||!self.view.window){reply(SPError(@"CANCELLED"));return;}if(![self.masks containsObject:identifier]&&self.masks.count>=16){reply(SPError(@"RESOURCE_EXHAUSTED"));return;}[self.masks addObject:identifier];}else[self.masks removeObject:identifier];[self syncCover];reply(@{@"data":@{@"configured":@YES,@"enabled":enabled,@"source":@"ios-uikit",@"behavior":@"background-overlay",@"screenshotPrevention":@NO}});return;}
  if(!SPKeys(args,stop?@[@"subscriptionId"]:@[@"subscriptionId",@"kind"])||!SPIdentifier(args[@"subscriptionId"])){reply(SPError(@"INVALID_ARGUMENT"));return;}NSString *identifier=args[@"subscriptionId"];if(stop){[self.watches removeObjectForKey:identifier];reply(@{@"data":NSNull.null});return;}
  if(![action isEqual:@"startScreenPrivacyListener"]||![@[@"screenshot",@"capture"] containsObject:args[@"kind"]]){reply(SPError(@"INVALID_ARGUMENT"));return;}if(self.disposed||!self.foreground()||!self.view.window.screen){reply(SPError(@"CANCELLED"));return;}if(self.watches[identifier]||self.watches.count>=32){reply(SPError(@"RESOURCE_EXHAUSTED"));return;}self.watches[identifier]=args[@"kind"];reply(@{@"data":NSNull.null});
}
- (void)syncCover{UIWindow *window=self.view.window?:self.cover.window;if(!window)return;if(self.masks.count&&!self.disposed){if(!self.cover){SPCover *cover=[SPCovers() objectForKey:window];if(!cover){cover=[SPCover new];cover.window=window;cover.view=[[UIView alloc] initWithFrame:window.bounds];cover.view.backgroundColor=UIColor.whiteColor;cover.view.autoresizingMask=UIViewAutoresizingFlexibleWidth|UIViewAutoresizingFlexibleHeight;cover.view.accessibilityElementsHidden=YES;cover.owners=[NSHashTable weakObjectsHashTable];[SPCovers() setObject:cover forKey:window];}self.cover=cover;[cover.owners addObject:self];}}else[self.cover.owners removeObject:self];
  SPCover *cover=self.cover;if(!cover)return;BOOL show=NO;for(MizarScreenPrivacy *owner in cover.owners)if(!owner.disposed&&owner.inactive&&owner.masks.count)show=YES;
  if(show){cover.view.frame=window.bounds;if(cover.view.superview!=window)[window addSubview:cover.view];[window bringSubviewToFront:cover.view];}else[cover.view removeFromSuperview];if(!cover.owners.count){[SPCovers() removeObjectForKey:window];self.cover=nil;}}
- (void)dispose{if(self.disposed)return;self.disposed=YES;[self.watches removeAllObjects];[self.masks removeAllObjects];[self syncCover];for(id observer in self.observers)[NSNotificationCenter.defaultCenter removeObserver:observer];[self.observers removeAllObjects];}
@end
