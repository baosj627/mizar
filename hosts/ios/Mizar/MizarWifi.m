#import "MizarWifi.h"
#import <NetworkExtension/NetworkExtension.h>
#import <math.h>
static NSDictionary *WifiFailure(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Wi-Fi operation did not complete."}};}
static NSString *WifiText(id raw,NSUInteger maximum){if(![raw isKindOfClass:NSString.class]||![raw length]||![raw canBeConvertedToEncoding:NSUTF8StringEncoding]||[raw lengthOfBytesUsingEncoding:NSUTF8StringEncoding]>maximum)return nil;for(NSUInteger i=0;i<[raw length];i++){unichar c=[raw characterAtIndex:i];if(c<=31||c==127)return nil;}return raw;}
static NSString *WifiAddress(id raw){NSString *value=WifiText(raw,17);if(!value||[value rangeOfString:@"^([0-9a-f]{2}:){5}[0-9a-f]{2}$" options:NSRegularExpressionSearch|NSCaseInsensitiveSearch].location==NSNotFound)return nil;value=value.lowercaseString;return [value isEqual:@"02:00:00:00:00:00"]||[value isEqual:@"00:00:00:00:00:00"]?nil:value;}
@interface MizarHotspotWifiSource:NSObject<MizarWifiSource> @end
@implementation MizarHotspotWifiSource
- (void)fetch:(void (^)(NSDictionary * _Nullable))completion{
  // iOS14 fetch and iOS15 securityType, compatible with the framework's iOS15
  // floor. Wi-Fi-info entitlement + one documented OS eligibility is required.
  [NEHotspotNetwork fetchCurrentWithCompletionHandler:^(NEHotspotNetwork *network){if(!network){completion(nil);return;}NSString *security=@"unknown";switch(network.securityType){case NEHotspotNetworkSecurityTypeOpen:security=@"open";break;case NEHotspotNetworkSecurityTypeWEP:security=@"wep";break;case NEHotspotNetworkSecurityTypePersonal:security=@"personal";break;case NEHotspotNetworkSecurityTypeEnterprise:security=@"enterprise";break;case NEHotspotNetworkSecurityTypeUnknown:break;}
    completion(@{@"ssid":network.SSID?:NSNull.null,@"bssid":network.BSSID?:NSNull.null,@"security":security});}];
}
@end
@class MizarWifi;
@interface MizarWifiTask:NSObject
@property(nonatomic,copy) NSString *identifier;
@property(nonatomic,copy,nullable) void(^reply)(NSDictionary *);
@property(nonatomic,strong,nullable) NSTimer *timer;
@property(nonatomic,strong) MizarWifi *owner;
@property(nonatomic) BOOL terminal;
@property(nonatomic) BOOL finished;
@end
@implementation MizarWifiTask @end
@interface MizarWifi()
@property(nonatomic,strong) id<MizarWifiSource> source;
@property(nonatomic,copy) BOOL(^foreground)(void);
@property(nonatomic,strong) NSMutableSet<MizarWifiTask *> *owned;
@property(nonatomic) BOOL disposed;
@end
@implementation MizarWifi
+ (NSMutableSet<MizarWifiTask *> *)jobs{static NSMutableSet *jobs;static dispatch_once_t once;dispatch_once(&once,^{jobs=[NSMutableSet new];});return jobs;}
+ (BOOL)handles:(NSString *)action{return [@[@"getWifiCapabilities",@"getConnectedWifi",@"getWifiList",@"scanWifi",@"cancelWifiTask"]containsObject:action];}
- (instancetype)initWithForeground:(BOOL (^)(void))foreground{return [self initWithSource:[MizarHotspotWifiSource new] foreground:foreground];}
- (instancetype)initWithSource:(id<MizarWifiSource>)source foreground:(BOOL (^)(void))foreground{if((self=[super init])){_source=source;_foreground=[foreground copy];_owned=[NSMutableSet new];}return self;}
- (void)settle:(MizarWifiTask *)task result:(NSDictionary *)result{if(task.terminal)return;task.terminal=YES;[task.timer invalidate];task.timer=nil;void(^reply)(NSDictionary *)=task.reply;task.reply=nil;@try{if(reply)reply(result);}@catch(__unused NSException *failedConsumer){/* Delivery cannot block physical retirement. */}}
- (void)finish:(MizarWifiTask *)task network:(NSDictionary *)network{
  if(task.finished)return;task.finished=YES;[MizarWifi.jobs removeObject:task];[self.owned removeObject:task];task.owner=nil;
  if(task.terminal)return;if(self.disposed||!self.foreground()){[self settle:task result:WifiFailure(@"CANCELLED")];return;}
  // nil/redaction says nothing about the Wi-Fi switch or connected state.
  if(!network){[self settle:task result:@{@"data":@{@"enabled":NSNull.null,@"connected":NSNull.null,@"wifi":NSNull.null,@"metadata":@"redacted",@"source":@"ios-hotspot-network"}}];return;}
  NSString *ssid=WifiText(network[@"ssid"],32),*address=WifiAddress(network[@"bssid"]),*security=network[@"security"];
  if(![security isKindOfClass:NSString.class]||![@[@"open",@"wep",@"personal",@"enterprise",@"unknown"]containsObject:security])security=@"unknown";
  NSDictionary *record=@{@"ssid":ssid?:NSNull.null,@"bssid":address?:NSNull.null,@"bssidKind":address?@"unknown":@"redacted",@"security":security,@"rssiDbm":NSNull.null,@"frequencyMHz":NSNull.null};
  [self settle:task result:@{@"data":@{@"enabled":NSNull.null,@"connected":@YES,@"wifi":record,@"metadata":ssid?@"available":@"redacted",@"source":@"ios-hotspot-network"}}];
}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply{
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self invoke:action args:args reply:reply];});return;}
  if(![args isKindOfClass:NSDictionary.class]||![self.class handles:action]){reply(WifiFailure(@"INVALID_ARGUMENT"));return;}
  if([action isEqual:@"getWifiCapabilities"]){if(args.count){reply(WifiFailure(@"INVALID_ARGUMENT"));return;}if(self.disposed){reply(WifiFailure(@"CANCELLED"));return;}reply(@{@"data":@{@"currentInfo":@{@"supported":@YES,@"reason":@"requires-wifi-info-entitlement-and-os-eligibility"},@"cachedList":@{@"supported":@NO,@"reason":@"os-not-supported"},@"activeScan":@{@"supported":@NO,@"reason":@"os-not-supported"},@"connection":@{@"supported":@NO,@"reason":@"not-implemented",@"scopes":@[]},@"source":@"ios-hotspot-network"}});return;}
  BOOL cancel=[action isEqual:@"cancelWifiTask"],list=[action isEqual:@"getWifiList"]||[action isEqual:@"scanWifi"];NSSet *expected=[NSSet setWithArray:cancel?@[@"requestId"]:list?@[@"requestId",@"timeout",@"limit"]:@[@"requestId",@"timeout"]];NSString *identifier=args[@"requestId"];
  if(![[NSSet setWithArray:args.allKeys]isEqual:expected]||![identifier isKindOfClass:NSString.class]||identifier.length>128||[identifier rangeOfString:@"^[A-Za-z0-9_.:-]+$" options:NSRegularExpressionSearch].location==NSNotFound){reply(WifiFailure(@"INVALID_ARGUMENT"));return;}
  if(cancel){for(MizarWifiTask *task in self.owned.copy)if([task.identifier isEqual:identifier])[self settle:task result:WifiFailure(@"CANCELLED")];reply(@{@"data":NSNull.null});return;}
  for(NSString *key in list?@[@"timeout",@"limit"]:@[@"timeout"]){id raw=args[key];if(![raw isKindOfClass:NSNumber.class]||CFGetTypeID((__bridge CFTypeRef)raw)==CFBooleanGetTypeID()){reply(WifiFailure(@"INVALID_ARGUMENT"));return;}double value=[raw doubleValue];if(!isfinite(value)||value!=floor(value)||value<1||value>([key isEqual:@"timeout"]?30000:64)){reply(WifiFailure(@"INVALID_ARGUMENT"));return;}}
  if(self.disposed||!self.foreground()){reply(WifiFailure(@"CANCELLED"));return;}if(list){reply(WifiFailure(@"UNSUPPORTED"));return;}if(MizarWifi.jobs.count>=8){reply(WifiFailure(@"RESOURCE_EXHAUSTED"));return;}for(MizarWifiTask *old in self.owned)if([old.identifier isEqual:identifier]){reply(WifiFailure(@"INVALID_ARGUMENT"));return;}
  MizarWifiTask *task=[MizarWifiTask new];task.identifier=identifier;task.reply=reply;task.owner=self;[MizarWifi.jobs addObject:task];[self.owned addObject:task];
  __weak MizarWifiTask *weakTask=task;task.timer=[NSTimer scheduledTimerWithTimeInterval:[args[@"timeout"]doubleValue]/1000.0 repeats:NO block:^(__unused NSTimer *timer){MizarWifiTask *pending=weakTask;if(pending)[pending.owner settle:pending result:WifiFailure(@"TIMEOUT")];}];
  @try{[self.source fetch:^(NSDictionary *network){dispatch_async(dispatch_get_main_queue(),^{[self finish:task network:network];});}];}@catch(__unused NSException *failedSource){
    // No physical-completion evidence: retain the installation slot until an
    // actual late callback. Timeout/disposal never refunds this query budget.
    [self settle:task result:WifiFailure(@"NETWORK_ERROR")];
  }
}
- (void)dispose{self.disposed=YES;for(MizarWifiTask *task in self.owned.copy)[self settle:task result:WifiFailure(@"CANCELLED")];}
- (void)background{for(MizarWifiTask *task in self.owned.copy)[self settle:task result:WifiFailure(@"CANCELLED")];}
@end
