#import "MizarAppLauncher.h"
#import <UIKit/UIKit.h>
static NSDictionary *ALError(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Configured app operation did not complete."}};}
static void ALReply(void(^reply)(NSDictionary *),NSDictionary *value){@try{if(reply)reply(value);}@catch(__unused NSException *ignored){}}
static BOOL ALKeys(NSDictionary *value,NSArray *allowed){if(![value isKindOfClass:NSDictionary.class])return NO;for(id key in value)if(![allowed containsObject:key])return NO;return YES;}
static BOOL ALMatch(id value,NSString *pattern,NSUInteger maximum){return [value isKindOfClass:NSString.class]&&[value length]>=1&&[value length]<=maximum&&[[NSPredicate predicateWithFormat:@"SELF MATCHES %@",pattern]evaluateWithObject:value];}
static NSString *ALScheme(id value){
  if(![value isKindOfClass:NSString.class]||![value length]||[value lengthOfBytesUsingEncoding:NSUTF8StringEncoding]>2048||[[NSPredicate predicateWithFormat:@"SELF MATCHES %@",@"(?s).*[\\s\\p{Z}\\p{Cc}\\p{Cf}\\\\\"<>^`{}|].*"]evaluateWithObject:value])return nil;
  for(NSUInteger index=0;index<[value length];index++){unichar unit=[value characterAtIndex:index];if(CFStringIsSurrogateHighCharacter(unit)){if(++index>=[value length]||!CFStringIsSurrogateLowCharacter([value characterAtIndex:index]))return nil;}else if(CFStringIsSurrogateLowCharacter(unit))return nil;}
  NSURLComponents *url=[NSURLComponents componentsWithString:value];NSString *scheme=url.scheme;NSString *decoded=[value stringByRemovingPercentEncoding];
  if(!ALMatch(scheme,@"[a-z][a-z0-9+.-]{0,63}",64)||url.user!=nil||url.password!=nil||!decoded||[[NSPredicate predicateWithFormat:@"SELF MATCHES %@",@"(?s).*[\\p{Cc}\\p{Cf}\\\\].*"]evaluateWithObject:decoded]||[@[@"http",@"https",@"file",@"content",@"intent",@"data",@"javascript",@"about",@"blob",@"tel",@"telprompt",@"sms",@"smsto",@"mms",@"mmsto",@"mailto",@"facetime",@"facetime-audio",@"app-settings",@"prefs",@"app-prefs"]containsObject:scheme]||!url.URL)return nil;return scheme;
}
@class MizarAppLauncher;
@interface ALJob:NSObject
@property(nonatomic,strong) MizarAppLauncher *owner;
@property(nonatomic,copy,nullable) void(^reply)(NSDictionary *);
@property(nonatomic,strong,nullable) NSTimer *timer;
@property(nonatomic,copy) NSString *key;
@property(nonatomic,assign) BOOL terminal;
@end
@implementation ALJob @end
@interface MizarAppLauncher()
@property(nonatomic,copy) BOOL(^foreground)(void);
@property(nonatomic,strong) NSBundle *bundle;
@property(nonatomic,copy) NSArray<NSString *> *keys;
@property(nonatomic,copy) NSDictionary<NSString *,NSString *> *targets;
@property(nonatomic,assign) BOOL disposed,invalid;
@end
@implementation MizarAppLauncher
+ (NSMutableSet<ALJob *> *)jobs{static NSMutableSet<ALJob *> *jobs;static dispatch_once_t once;dispatch_once(&once,^{jobs=[NSMutableSet new];});return jobs;}
+ (BOOL)handles:(NSString *)action{return [@[@"getAppLauncherCapabilities",@"canOpenApp",@"launchApp"]containsObject:action];}
+ (NSBundle *)packagedBundle{return NSBundle.mainBundle;}
- (instancetype)initWithForeground:(BOOL(^)(void))foreground{if((self=[super init])){self.foreground=foreground;self.bundle=[self.class packagedBundle];self.keys=@[];self.targets=@{};@try{self.invalid=![self load];}@catch(__unused NSException *failure){self.invalid=YES;}}return self;}
- (BOOL)load{
  NSURL *file=[self.bundle URLForResource:@"mizar-app-launcher" withExtension:@"json" subdirectory:@"MizarResources"];NSDictionary *stat=file?[NSFileManager.defaultManager attributesOfItemAtPath:file.path error:NULL]:nil;
  if(!stat||![stat[NSFileType]isEqual:NSFileTypeRegular]||[stat fileSize]<1||[stat fileSize]>65536)return NO;NSData *bytes=[NSData dataWithContentsOfURL:file options:0 error:NULL];if(!bytes.length||bytes.length>65536)return NO;
  id data=[NSJSONSerialization JSONObjectWithData:bytes options:0 error:NULL];if(!ALKeys(data,@[@"schema",@"platform",@"keys",@"targets"])||![data[@"schema"]isKindOfClass:NSNumber.class]||CFGetTypeID((__bridge CFTypeRef)data[@"schema"])==CFBooleanGetTypeID()||[data[@"schema"]doubleValue]!=1||![data[@"platform"]isEqual:@"ios"])return NO;
  NSArray *keys=data[@"keys"],*entries=data[@"targets"];if(![keys isKindOfClass:NSArray.class]||![entries isKindOfClass:NSArray.class]||keys.count>16||entries.count>16)return NO;NSMutableSet *seen=[NSMutableSet new];for(id key in keys){if(!ALMatch(key,@"[A-Za-z][A-Za-z0-9_.-]{0,63}",64)||[seen containsObject:key])return NO;[seen addObject:key];}
  NSMutableDictionary *targets=[NSMutableDictionary new];for(NSDictionary *entry in entries){if(!ALKeys(entry,@[@"key",@"url"])||entry.count!=2||![seen containsObject:entry[@"key"]]||targets[entry[@"key"]]||!ALScheme(entry[@"url"]))return NO;targets[entry[@"key"]]=entry[@"url"];}
  self.keys=keys;self.targets=targets;return YES;
}
- (BOOL)queryable:(NSString *)url{NSString *scheme=ALScheme(url);id declarations=[self.bundle objectForInfoDictionaryKey:@"LSApplicationQueriesSchemes"];return scheme&&[declarations isKindOfClass:NSArray.class]&&[declarations containsObject:scheme];}
- (void)cancel:(ALJob *)job code:(NSString *)code{if(job.terminal)return;job.terminal=YES;[job.timer invalidate];job.timer=nil;void(^reply)(NSDictionary *)=job.reply;job.reply=nil;ALReply(reply,ALError(code));}
- (void)complete:(ALJob *)job opened:(BOOL)opened{[job.timer invalidate];job.timer=nil;[MizarAppLauncher.jobs removeObject:job];if(job.terminal)return;if(self.disposed){[self cancel:job code:@"CANCELLED"];return;}job.terminal=YES;void(^reply)(NSDictionary *)=job.reply;job.reply=nil;ALReply(reply,opened?@{@"data":@{@"target":job.key,@"accepted":@YES,@"source":@"ios-app-launcher"}}:ALError(@"UNSUPPORTED"));}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply{
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self invoke:action args:args reply:reply];});return;}
  @try{
    if(self.disposed||self.invalid){ALReply(reply,ALError(self.disposed?@"CANCELLED":@"SYSTEM_ERROR"));return;}if(![MizarAppLauncher handles:action]){ALReply(reply,ALError(@"UNSUPPORTED"));return;}
    if([action isEqual:@"getAppLauncherCapabilities"]){if(!ALKeys(args,@[])||args.count){ALReply(reply,ALError(@"INVALID_ARGUMENT"));return;}NSMutableArray *targets=[NSMutableArray new];for(NSString *key in self.keys){NSString *url=self.targets[key];[targets addObject:@{@"key":key,@"canQuery":@(url&&[self queryable:url]),@"canLaunch":@(url!=nil)}];}ALReply(reply,@{@"data":@{@"configured":@(self.targets.count>0),@"targets":targets,@"source":@"ios-app-launcher"}});return;}
    if(!ALKeys(args,@[@"target"])||args.count!=1||!ALMatch(args[@"target"],@"[A-Za-z][A-Za-z0-9_.-]{0,63}",64)){ALReply(reply,ALError(@"INVALID_ARGUMENT"));return;}NSString *key=args[@"target"];if(!self.keys.count){ALReply(reply,ALError(@"UNSUPPORTED"));return;}if(![self.keys containsObject:key]){ALReply(reply,ALError(@"INVALID_ARGUMENT"));return;}NSString *value=self.targets[key];if(!value){ALReply(reply,ALError(@"UNSUPPORTED"));return;}
    if(!self.foreground||!self.foreground()){ALReply(reply,ALError(@"CANCELLED"));return;}NSURL *url=[NSURL URLWithString:value];
    if([action isEqual:@"canOpenApp"]){id available=NSNull.null;NSString *reason=@"query-unavailable";if([self queryable:value]){BOOL result=[UIApplication.sharedApplication canOpenURL:url];available=@(result);reason=result?@"handler":@"no-handler";}if(self.disposed||!self.foreground()){ALReply(reply,ALError(@"CANCELLED"));return;}ALReply(reply,@{@"data":@{@"target":key,@"available":available,@"reason":reason,@"source":@"ios-app-launcher"}});return;}
    if(MizarAppLauncher.jobs.count>=4){ALReply(reply,ALError(@"RESOURCE_EXHAUSTED"));return;}ALJob *job=[ALJob new];job.owner=self;job.reply=reply;job.key=key;[MizarAppLauncher.jobs addObject:job];__weak ALJob *weakJob=job;job.timer=[NSTimer scheduledTimerWithTimeInterval:15 repeats:NO block:^(__unused NSTimer *timer){ALJob *pending=weakJob;if(pending)[self cancel:pending code:@"TIMEOUT"];}];
    // External launch normally backgrounds the initiating Scene. Only explicit
    // disposal/timeout retires delivery, not that expected foreground change.
    @try{[UIApplication.sharedApplication openURL:url options:@{} completionHandler:^(BOOL opened){dispatch_async(dispatch_get_main_queue(),^{[self complete:job opened:opened];});}];}@catch(__unused NSException *failure){[self complete:job opened:NO];}
  }@catch(__unused NSException *failure){ALReply(reply,ALError(@"SYSTEM_ERROR"));}
}
- (void)dispose{if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self dispose];});return;}self.disposed=YES;for(ALJob *job in MizarAppLauncher.jobs.allObjects)if(job.owner==self)[self cancel:job code:@"CANCELLED"];} 
@end
