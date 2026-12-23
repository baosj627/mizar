#import "MizarImageCache.h"
#import <SDWebImage/SDWebImage.h>

static NSDictionary *ICError(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Renderer cache operation did not complete; a dispatched clear is not rolled back."}};}
static NSMutableDictionary *ICCommon(void){return [@{@"version":@1,@"source":@"ios-sdwebimage",@"scope":@"renderer-process",@"shared":@YES} mutableCopy];}
static void ICReply(void(^reply)(NSDictionary *),NSDictionary *value){@try{if(reply)reply(value);}@catch(__unused NSException *ignored){}}
static NSUInteger ICPending=0;static BOOL ICClearing=NO;
@interface MizarImageCache()
@property(nonatomic,copy) BOOL(^active)(void);
@property(nonatomic,strong) SDImageCache *cache;
@property(nonatomic,assign) BOOL disposed;
@end
@implementation MizarImageCache
+ (void)configureRendererMemoryBudget {
  // LynxImageService 使用同一个 sharedManager，只为默认共享缓存补齐逐出预算。
  // 不替换业务注入的缓存，也不覆盖已经设置的正数预算；这不是进程内存上限。
  SDImageCache *cache = SDImageCache.sharedImageCache;
  if (SDWebImageManager.sharedManager.imageCache != cache) return;
  if (cache.config.maxMemoryCost == 0) cache.config.maxMemoryCost = 64 * 1024 * 1024;
  if (cache.config.maxMemoryCount == 0) cache.config.maxMemoryCount = 256;
}
- (instancetype)initWithActive:(BOOL(^)(void))active{if((self=[super init]))self.active=active;return self;}
+ (BOOL)handles:(NSString *)action{return [@[@"getImageCacheCapabilities",@"getImageCacheInfo",@"clearImageCache"] containsObject:action];}
- (NSString *)issue{if(self.disposed||!self.active||!self.active())return @"CANCELLED";if(self.cache&&SDWebImageManager.sharedManager.imageCache!=self.cache)return @"CANCELLED";return nil;}
- (BOOL)capture{if(self.cache)return YES;id<SDImageCache> exact=SDWebImageManager.sharedManager.imageCache;if(![exact isKindOfClass:SDImageCache.class])return NO;self.cache=(SDImageCache *)exact;return YES;}
- (NSDictionary *)capabilities{BOOL available=[self capture];NSMutableDictionary *value=ICCommon();value[@"memoryInfo"]=@NO;value[@"memoryClear"]=@(available);value[@"diskInfo"]=@(available);value[@"diskClear"]=@(available);value[@"reason"]=available?@"ready":@"custom-renderer-cache";return value;}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply{
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self invoke:action args:args reply:reply];});return;}
  NSString *issue=[self issue];if(issue){ICReply(reply,ICError(issue));return;}BOOL clearing=[action isEqual:@"clearImageCache"];
  NSArray *allowed=clearing?@[@"target",@"acceptSharedEffect"]:@[];
  if(![MizarImageCache handles:action]){ICReply(reply,ICError(@"UNSUPPORTED"));return;}
  if(![args isKindOfClass:NSDictionary.class]||args.count!=allowed.count){ICReply(reply,ICError(@"INVALID_ARGUMENT"));return;}
  for(id key in args)if(![allowed containsObject:key]){ICReply(reply,ICError(@"INVALID_ARGUMENT"));return;}
  NSString *target=clearing?args[@"target"]:nil;id acceptance=clearing?args[@"acceptSharedEffect"]:nil;
  if(clearing&&(![@[@"memory",@"disk",@"all"] containsObject:target]||![(id)acceptance isKindOfClass:NSNumber.class]||CFGetTypeID((__bridge CFTypeRef)acceptance)!=CFBooleanGetTypeID()||![acceptance boolValue])){ICReply(reply,ICError(@"INVALID_ARGUMENT"));return;}
  @try{
    if([action isEqual:@"getImageCacheCapabilities"]){NSDictionary *value=[self capabilities];issue=[self issue];ICReply(reply,issue?ICError(issue):@{@"data":value});return;}
    if(![self capture]){ICReply(reply,ICError(@"UNSUPPORTED"));return;}
    if(ICPending>=4||(clearing&&ICClearing)){ICReply(reply,ICError(@"RESOURCE_EXHAUSTED"));return;}ICPending++;if(clearing)ICClearing=YES;
    __block BOOL finished=NO,delivered=NO;SDImageCache *captured=self.cache;
    void(^send)(NSDictionary *)=^(NSDictionary *value){if(delivered)return;delivered=YES;ICReply(reply,value);};
    void(^finish)(NSDictionary *,NSString *)=^(NSDictionary *value,NSString *error){if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{/* SDK5.15 callbacks are main, but custom queue must keep accounting serialized. */if(finished)return;finished=YES;ICPending--;if(clearing)ICClearing=NO;NSString *final=error?:[self issue];send(final?ICError(final):@{@"data":value});});return;}if(finished)return;finished=YES;ICPending--;if(clearing)ICClearing=NO;NSString *final=error?:[self issue];send(final?ICError(final):@{@"data":value});};
    @try{
      if(!clearing){[captured calculateSizeWithCompletionBlock:^(NSUInteger count,NSUInteger bytes){NSMutableDictionary *value=ICCommon();value[@"memory"]=@{@"supported":@NO,@"bytes":NSNull.null,@"entries":NSNull.null};value[@"disk"]=@{@"supported":@YES,@"bytes":@(bytes),@"entries":@(count)};value[@"accounting"]=@"sdk-statistics";value[@"timestamp"]=@((unsigned long long)(NSDate.date.timeIntervalSince1970*1000));finish(value,nil);}];return;}
      if(![target isEqual:@"disk"])[captured clearMemory];
      void(^complete)(void)=^{NSMutableDictionary *value=ICCommon();value[@"target"]=target;value[@"completion"]=@"sdk-completed";value[@"concurrentRefillPossible"]=@YES;finish(value,nil);};
      if([target isEqual:@"memory"])complete();else [captured clearDiskOnCompletion:complete];
    }@catch(__unused NSException *failure){/* A callback may still arrive after an SDK throw. Keep its physical slot until then. */send(ICError(@"SYSTEM_ERROR"));}
  }@catch(__unused NSException *failure){ICReply(reply,ICError(@"SYSTEM_ERROR"));}
}
- (void)dispose{if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self dispose];});return;}self.disposed=YES;}
@end
