#import "MizarWifiJoin.h"
#import <NetworkExtension/NetworkExtension.h>
#import <math.h>
static NSString *const JoinSource=@"ios-hotspot-configuration";
static NSDictionary *JoinFailure(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Wi-Fi join did not complete."}};}
static void JoinDeliver(void(^reply)(NSDictionary *),NSDictionary *result){@try{if(reply)reply(result);}@catch(__unused NSException *consumer){}}
static BOOL JoinKeys(id raw,NSArray *allowed){if(![raw isKindOfClass:NSDictionary.class])return NO;for(id key in raw)if(![allowed containsObject:key])return NO;return YES;}
static BOOL JoinSSID(id raw){if(![raw isKindOfClass:NSString.class]||![raw length]||![raw canBeConvertedToEncoding:NSUTF8StringEncoding]||[raw lengthOfBytesUsingEncoding:NSUTF8StringEncoding]>32)return NO;for(NSUInteger i=0;i<[raw length];i++){unichar c=[raw characterAtIndex:i];if(c<32||(c>=127&&c<=159)||c==0x2028||c==0x2029)return NO;}return YES;}
static BOOL JoinPassphrase(id raw){if(![raw isKindOfClass:NSString.class]||[raw length]<8||[raw length]>63)return NO;for(NSUInteger i=0;i<[raw length];i++){unichar c=[raw characterAtIndex:i];if(c<32||c>126)return NO;}return YES;}
static BOOL JoinId(id raw){return [raw isKindOfClass:NSString.class]&&[raw length]<=128&&[raw rangeOfString:@"^[A-Za-z0-9_.:-]{1,128}$" options:NSRegularExpressionSearch].location!=NSNotFound;}
static BOOL JoinTimeout(id raw){return [raw isKindOfClass:NSNumber.class]&&CFGetTypeID((__bridge CFTypeRef)raw)!=CFBooleanGetTypeID()&&isfinite([raw doubleValue])&&[raw doubleValue]==floor([raw doubleValue])&&[raw doubleValue]>=1&&[raw doubleValue]<=300000;}
@interface MizarHotspotJoinSource:NSObject<MizarWifiJoinSource> @end
@implementation MizarHotspotJoinSource
- (void)applySSID:(NSString *)ssid security:(NSString *)security passphrase:(NSString *)passphrase completion:(void (^)(NSString *))completion{
  NEHotspotConfiguration *configuration=[security isEqual:@"open"]?[[NEHotspotConfiguration alloc]initWithSSID:ssid]:[[NEHotspotConfiguration alloc]initWithSSID:ssid passphrase:passphrase isWEP:NO];configuration.joinOnce=YES;
  [NEHotspotConfigurationManager.sharedManager applyConfiguration:configuration completionHandler:^(NSError *error){
    NSString *code=nil;
    if(error){code=@"NETWORK_ERROR";if([error.domain isEqual:NEHotspotConfigurationErrorDomain])switch(error.code){
      case NEHotspotConfigurationErrorInvalid:case NEHotspotConfigurationErrorInvalidSSID:case NEHotspotConfigurationErrorInvalidWPAPassphrase:code=@"INVALID_ARGUMENT";break;
      case NEHotspotConfigurationErrorUserDenied:case NEHotspotConfigurationErrorApplicationIsNotInForeground:code=@"CANCELLED";break;
      case NEHotspotConfigurationErrorPending:code=@"RESOURCE_EXHAUSTED";break;
      case NEHotspotConfigurationErrorSystemConfiguration:case NEHotspotConfigurationErrorUserUnauthorized:case NEHotspotConfigurationErrorSystemDenied:code=@"PERMISSION_DENIED";break;
      // alreadyAssociated is not proof that this configuration was stored; never fabricate already-existing.
      default:break;
    }}
    completion(code);
  }];
}
@end
@class MizarWifiJoin;
@interface MizarWifiJoinTask:NSObject
@property(nonatomic,strong) MizarWifiJoin *owner;
@property(nonatomic,copy) NSString *identifier;
@property(nonatomic,copy,nullable) NSString *ended;
@property(nonatomic,copy,nullable) void(^reply)(NSDictionary *);
@property(nonatomic,strong,nullable) NSTimer *timer;
@property(nonatomic) BOOL finished;
@property(nonatomic) BOOL resultReceived;
@property(nonatomic) NSTimeInterval deadline;
@end
@implementation MizarWifiJoinTask @end
@interface MizarWifiJoin()
@property(nonatomic,strong) id<MizarWifiJoinSource> source;
@property(nonatomic,copy) BOOL(^foreground)(void);
@property(nonatomic,copy) BOOL(^alive)(void);
@property(nonatomic,strong,nullable) MizarWifiJoinTask *task;
@property(nonatomic) BOOL disposed;
@end
static MizarWifiJoinTask *JoinPhysical=nil; // main queue; retained until actual apply callback and timer retirement
@implementation MizarWifiJoin
+ (BOOL)handles:(NSString *)action{return [@[@"getWifiJoinCapabilities",@"requestWifiJoin",@"cancelWifiJoin"]containsObject:action];}
- (instancetype)initWithForeground:(BOOL (^)(void))foreground alive:(BOOL (^)(void))alive{return [self initWithSource:[MizarHotspotJoinSource new] foreground:foreground alive:alive];}
- (instancetype)initWithSource:(id<MizarWifiJoinSource>)source foreground:(BOOL (^)(void))foreground alive:(BOOL (^)(void))alive{if((self=[super init])){_source=source;_foreground=[foreground copy];_alive=[alive copy];}return self;}
- (void)mark:(MizarWifiJoinTask *)task code:(NSString *)code{if(task&&!task.finished&&!task.ended)task.ended=code;}
- (void)finish:(MizarWifiJoinTask *)task code:(NSString *)code{
  if(task.finished||task.resultReceived)return;task.resultReceived=YES;
  if(!task.ended&&NSProcessInfo.processInfo.systemUptime>=task.deadline)[self mark:task code:@"TIMEOUT"];
  @try{[task.timer invalidate];}@catch(__unused NSException *unknown){[self mark:task code:@"NETWORK_ERROR"];return;}
  task.finished=YES;task.timer=nil;if(JoinPhysical==task)JoinPhysical=nil;if(self.task==task)self.task=nil;
  NSString *ended=task.ended?:code;void(^reply)(NSDictionary *)=task.reply;task.reply=nil;task.owner=nil;
  if(ended||self.disposed||!self.alive()){JoinDeliver(reply,JoinFailure(ended?:@"CANCELLED"));return;}
  JoinDeliver(reply,@{@"data":@{@"source":JoinSource,@"scope":@"temporary-device",@"configuration":@"accepted",@"persistence":@"os-temporary",@"connection":@"not-verified",@"internet":@"not-verified",@"defaultRequestRouting":@"unchanged"}});
}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply{
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self invoke:action args:args reply:reply];});return;}
  if(!JoinKeys(args,@[@"mode",@"ssid",@"security",@"passphrase",@"acknowledgeSystemStorage",@"requestId",@"timeout"])||![self.class handles:action]){JoinDeliver(reply,JoinFailure(@"INVALID_ARGUMENT"));return;}
  if([action isEqual:@"getWifiJoinCapabilities"]){if(args.count){JoinDeliver(reply,JoinFailure(@"INVALID_ARGUMENT"));return;}if(self.disposed||!self.alive()){JoinDeliver(reply,JoinFailure(@"CANCELLED"));return;}JoinDeliver(reply,@{@"data":@{@"source":JoinSource,@"modes":@[@"temporary-device"],@"conditions":@[@"requires-foreground",@"requires-hotspot-configuration-entitlement",@"requires-system-user-confirmation"],@"appLocal":@NO,@"connectionVerification":@NO,@"defaultRequestRouting":@"unchanged"}});return;}
  if(!JoinId(args[@"requestId"])){JoinDeliver(reply,JoinFailure(@"INVALID_ARGUMENT"));return;}
  if([action isEqual:@"cancelWifiJoin"]){if(!JoinKeys(args,@[@"requestId"])||args.count!=1){JoinDeliver(reply,JoinFailure(@"INVALID_ARGUMENT"));return;}if([self.task.identifier isEqual:args[@"requestId"]])[self mark:self.task code:@"CANCELLED"];JoinDeliver(reply,@{@"data":NSNull.null});return;}
  NSString *mode=args[@"mode"];if(![@[@"temporary-device",@"device-configuration",@"app-local"]containsObject:mode?:NSNull.null]){JoinDeliver(reply,JoinFailure(@"INVALID_ARGUMENT"));return;}if(![mode isEqual:@"temporary-device"]){JoinDeliver(reply,JoinFailure(@"UNSUPPORTED"));return;}
  NSString *security=args[@"security"];if(!JoinSSID(args[@"ssid"])||!JoinTimeout(args[@"timeout"])||args[@"acknowledgeSystemStorage"]||![@[@"open",@"wpa2-personal",@"wpa3-personal"]containsObject:security?:NSNull.null]||([security isEqual:@"open"]?args[@"passphrase"]!=nil:!JoinPassphrase(args[@"passphrase"]))){JoinDeliver(reply,JoinFailure(@"INVALID_ARGUMENT"));return;}
  if([security isEqual:@"wpa3-personal"]){JoinDeliver(reply,JoinFailure(@"UNSUPPORTED"));return;} // No public SAE-only selector; never infer from the WPA initializer.
  if(self.disposed||!self.alive()||!self.foreground()){JoinDeliver(reply,JoinFailure(@"CANCELLED"));return;}if(JoinPhysical){JoinDeliver(reply,JoinFailure(@"RESOURCE_EXHAUSTED"));return;}
  MizarWifiJoinTask *task=[MizarWifiJoinTask new];task.owner=self;task.identifier=[args[@"requestId"]copy];task.reply=reply;JoinPhysical=task;self.task=task;
  task.deadline=NSProcessInfo.processInfo.systemUptime+[args[@"timeout"]doubleValue]/1000.0;
  __weak MizarWifiJoinTask *weakTask=task;
  @try{task.timer=[NSTimer scheduledTimerWithTimeInterval:[args[@"timeout"]doubleValue]/1000.0 repeats:NO block:^(__unused NSTimer *timer){MizarWifiJoinTask *pending=weakTask;if(pending)[pending.owner mark:pending code:@"TIMEOUT"];}];}
  @catch(__unused NSException *unknown){[self mark:task code:@"NETWORK_ERROR"];return;}
  @try{[self.source applySSID:args[@"ssid"] security:security passphrase:args[@"passphrase"] completion:^(NSString *code){dispatch_async(dispatch_get_main_queue(),^{[self finish:task code:code];});}];}
  @catch(__unused NSException *unknown){[self mark:task code:@"NETWORK_ERROR"];/* Source may already have dispatched; retain physical slot until original callback. */}
}
- (BOOL)pendingSystemAction{return self.task!=nil&&!self.task.resultReceived;}
- (void)dispose{self.disposed=YES;[self mark:self.task code:@"CANCELLED"];}
@end
