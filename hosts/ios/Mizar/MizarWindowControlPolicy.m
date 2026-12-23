#import "MizarWindowControlPolicy.h"
static NSDictionary *WFailure(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Owned window control did not complete."}};}
static void WReply(void(^reply)(NSDictionary *),NSDictionary *result){@try{if(reply)reply(result);}@catch(__unused NSException *error){}}
static BOOL WID(id value){return [value isKindOfClass:NSString.class]&&[value length]>=1&&[value length]<=128&&[value rangeOfString:@"\\A[A-Za-z0-9_.:-]+\\z" options:NSRegularExpressionSearch].location!=NSNotFound;}
static BOOL WFields(NSDictionary *args,NSArray *keys){if(![args isKindOfClass:NSDictionary.class]||args.count!=keys.count)return NO;for(id key in args)if(![keys containsObject:key])return NO;return YES;}
static NSDictionary *WBars(NSDictionary *args){
  if(![args isKindOfClass:NSDictionary.class]||!WID(args[@"ownerId"])||args.count<2||args.count>3)return nil;for(id key in args)if(![@[@"ownerId",@"statusBar",@"navigationBar"] containsObject:key])return nil;
  NSMutableDictionary *result=[NSMutableDictionary new];for(NSString *bar in @[@"statusBar",@"navigationBar"]){id values=args[bar];if(!values)continue;if(![values isKindOfClass:NSDictionary.class]||[values count]<1||[values count]>3)return nil;for(NSString *key in values){id value=values[key];
    if([key isEqual:@"style"]){if(![@[@"light",@"dark"] containsObject:value])return nil;}
    else if([key isEqual:@"hidden"]){if(![value isKindOfClass:NSNumber.class]||CFGetTypeID((__bridge CFTypeRef)value)!=CFBooleanGetTypeID())return nil;}
    else if([key isEqual:@"color"]){if(![value isKindOfClass:NSString.class]||[value rangeOfString:@"\\A#[0-9a-fA-F]{6}\\z" options:NSRegularExpressionSearch].location==NSNotFound)return nil;}
    else return nil;result[[bar stringByAppendingFormat:@".%@",key]]=[value copy];
  }}return result.count?result:nil;
}
@class WRequest;
@interface MizarWindowControlPolicy ()
@property(nonatomic,strong)id<MizarWindowPolicyPort> port;
@property(nonatomic,strong)NSMutableArray<WRequest *> *requests;
@property(nonatomic,strong)NSMutableDictionary *baseline;
@property(nonatomic,strong)id orientationBase;
@property(nonatomic,strong)NSMutableArray<void(^)(void)> *jobs;
@property(nonatomic,assign)BOOL running,retired,poisoned;
@property(nonatomic,assign)BOOL cleanupPosted;
@property(nonatomic,assign)NSUInteger epoch,unknownJobs;
- (void)enqueue:(void(^)(void))job reply:(void(^)(NSDictionary *))reply;
- (void)finish;
- (void)replace:(MizarWindowPolicyOwner *)owner identifier:(NSString *)identifier bars:(NSDictionary * _Nullable)bars orientation:(NSString * _Nullable)orientation restoring:(BOOL)restoring reply:(void(^)(NSDictionary *))reply;
@end
@interface MizarWindowPolicyOwner ()
@property(nonatomic,strong)MizarWindowControlPolicy *engine;
@property(nonatomic,assign)BOOL closed;
@property(nonatomic,assign)NSUInteger generation;
@property(nonatomic,assign)NSUInteger pendingJobs,unknownJobs;
@property(nonatomic,assign)BOOL retirementQueued,retirementComplete,retirementRestored;
@property(nonatomic,strong)NSMutableArray<void(^)(NSDictionary *)> *retirementReplies;
- (void)finishRetirement;
- (void)retirementMarker;
@end
@interface WRequest : NSObject
@property(nonatomic,strong)MizarWindowPolicyOwner *owner;
@property(nonatomic,copy)NSString *identifier;
@property(nonatomic,copy)NSDictionary *bars;
@property(nonatomic,copy)NSString *orientation;
@property(nonatomic,assign)BOOL failed;
@property(nonatomic,assign)BOOL unknown;
@end
@implementation WRequest @end
@implementation MizarWindowControlPolicy
+ (NSArray<NSString *> *)operations{return @[@"getWindowControlCapabilities",@"getSystemBars",@"getScreenOrientation",@"setSystemBars",@"restoreSystemBars",@"lockScreenOrientation",@"restoreScreenOrientation"];}
- (instancetype)initWithPort:(id<MizarWindowPolicyPort>)port{if((self=[super init])){self.port=port;self.requests=[NSMutableArray new];self.baseline=[NSMutableDictionary new];self.jobs=[NSMutableArray new];}return self;}
- (MizarWindowPolicyOwner *)owner{MizarWindowPolicyOwner *owner=[MizarWindowPolicyOwner new];owner.engine=self;if(self.retired)owner.closed=YES;return owner;}
- (void)enqueue:(void(^)(void))job reply:(void(^)(NSDictionary *))reply{if(self.jobs.count>=128){WReply(reply,WFailure(@"RESOURCE_EXHAUSTED"));return;}[self.jobs addObject:[job copy]];if(!self.running){self.running=YES;void(^first)(void)=self.jobs[0];[self.jobs removeObjectAtIndex:0];first();}}
- (void)finish{if(self.jobs.count){void(^next)(void)=self.jobs[0];[self.jobs removeObjectAtIndex:0];next();}else self.running=NO;}
- (NSSet<NSString *> *)ids:(MizarWindowPolicyOwner *)owner{NSMutableSet *result=[NSMutableSet new];for(WRequest *request in self.requests)if(request.owner==owner)[result addObject:request.identifier];return result;}
- (NSDictionary *)desiredBars:(NSArray<WRequest *> *)requests fields:(NSSet<NSString *> *)fields{NSMutableDictionary *result=[NSMutableDictionary new];for(NSString *field in fields)if(self.baseline[field])result[field]=self.baseline[field];for(WRequest *request in requests)if(request.bars)for(NSString *field in fields)if(request.bars[field])result[field]=request.bars[field];return result;}
- (id)desiredOrientation:(NSArray<WRequest *> *)requests{id result=self.orientationBase;for(WRequest *request in requests)if(request.orientation)result=request.orientation;return result;}
- (void)prune{for(NSString *field in self.baseline.allKeys){BOOL held=NO;for(WRequest *request in self.requests)if(request.bars[field])held=YES;if(!held)[self.baseline removeObjectForKey:field];}BOOL orientationHeld=NO;for(WRequest *request in self.requests)if(request.orientation)orientationHeld=YES;if(!orientationHeld)self.orientationBase=nil;self.poisoned=NO;for(WRequest *request in self.requests)if(request.failed)self.poisoned=YES;}
- (void)applyBars:(NSDictionary *)bars orientation:(id)orientation done:(MizarWindowPolicyDone)done{@try{if(bars.count)[self.port applyBars:bars done:done];else [self.port applyOrientation:orientation done:done];}@catch(__unused NSException *error){done(@"CANCELLED");}}
- (void)replace:(MizarWindowPolicyOwner *)owner identifier:(NSString *)identifier bars:(NSDictionary *)bars orientation:(NSString *)orientation restoring:(BOOL)restoring reply:(void(^)(NSDictionary *))reply{
  owner.pendingJobs++;void(^consumer)(NSDictionary *)=[reply copy];__block BOOL replied=NO;
  reply=^(NSDictionary *result){if(replied)return;replied=YES;if(owner.pendingJobs)owner.pendingJobs--;WReply(consumer,result);};
  NSUInteger submittedEpoch=self.epoch,submittedGeneration=owner.generation;
  [self enqueue:^{
    @try {
    WRequest *old=nil;for(WRequest *request in self.requests)if(request.owner==owner&&[request.identifier isEqual:identifier]&&(request.bars!=nil)==(bars!=nil)){old=request;break;}
    if(restoring&&!old&&owner.retirementComplete){WReply(reply,@{@"data":@{@"restored":@NO,@"scope":@"window",@"source":@"ios-scene"}});[self finish];return;}
    // No port/SDK mutation has been dispatched by this queued request yet.
    // A closed owner's ordinary request can end as a known zero-work failure.
    if(!restoring&&(self.retired||owner.closed||submittedEpoch!=self.epoch||submittedGeneration!=owner.generation)){WReply(reply,WFailure(@"SYSTEM_ERROR"));[self finish];return;}
    if(!self.port.alive){WReply(reply,WFailure(@"CANCELLED"));[self finish];return;}
    if(!restoring&&!self.port.foreground){WReply(reply,WFailure(@"SYSTEM_ERROR"));[self finish];return;}
    if(restoring&&!old){WReply(reply,@{@"data":@{@"restored":@NO,@"scope":@"window",@"source":@"ios-scene"}});[self finish];return;}
    if(self.unknownJobs>=128){WReply(reply,WFailure(@"RESOURCE_EXHAUSTED"));[self finish];return;}
    if(self.poisoned&&(!restoring||!old.failed)){WReply(reply,WFailure(@"SYSTEM_ERROR"));[self finish];return;}
    NSMutableSet *affected=[NSMutableSet new];if(old.bars)[affected addObjectsFromArray:old.bars.allKeys];if(bars)[affected addObjectsFromArray:bars.allKeys];
    if(!restoring){NSSet *ids=[self ids:owner];if((ids.count>=32&&![ids containsObject:identifier])||(self.requests.count>=128&&!old)){WReply(reply,WFailure(@"RESOURCE_EXHAUSTED"));[self finish];return;}
      if(bars){NSDictionary *snapshot=[self.port baselineBars];for(NSString *field in bars)if(![self.port supported:field]||!snapshot[field]||snapshot[field]==NSNull.null){WReply(reply,WFailure(@"UNSUPPORTED"));[self finish];return;}for(NSString *field in bars)if(!self.baseline[field])self.baseline[field]=snapshot[field];}
      else {if(![self.port supportsOrientation:orientation]){WReply(reply,WFailure(@"UNSUPPORTED"));[self finish];return;}if(!self.orientationBase){self.orientationBase=[self.port orientationBaseline];if(!self.orientationBase||self.orientationBase==NSNull.null){self.orientationBase=nil;WReply(reply,WFailure(@"UNSUPPORTED"));[self finish];return;}}}
    }
    NSArray<WRequest *> *previous=[self.requests copy];NSMutableArray<WRequest *> *next=[self.requests mutableCopy];if(old)[next removeObject:old];WRequest *candidate=nil;
    if(!restoring){candidate=[WRequest new];candidate.owner=owner;candidate.identifier=identifier;candidate.bars=bars;candidate.orientation=orientation;[next addObject:candidate];}
    NSDictionary *before=[self desiredBars:previous fields:affected],*after=[self desiredBars:next fields:affected];id beforeOrientation=[self desiredOrientation:previous],afterOrientation=[self desiredOrientation:next];
    // Record obligations before SDK dispatch, including the first set that
    // may change a property and then fail or outlive the JS page.
    self.requests=next;
    __block BOOL terminal=NO;[self applyBars:after orientation:afterOrientation done:^(NSString *error){
      if(terminal)return;terminal=YES;
      if(error){BOOL unknown=[error isEqual:@"CANCELLED"]||[error isEqual:@"TIMEOUT"];
        void(^failedWork)(NSString *)=^(NSString *rollback){BOOL rollbackUnknown=[rollback isEqual:@"CANCELLED"]||[rollback isEqual:@"TIMEOUT"];
          if(unknown||rollbackUnknown){owner.unknownJobs++;self.unknownJobs++;}
          if(!unknown&&!rollback)self.requests=[previous mutableCopy];else{WRequest *failed=[WRequest new];failed.owner=owner;failed.identifier=identifier;failed.bars=affected.count?(restoring?before:after):nil;failed.orientation=affected.count?nil:(orientation?:old.orientation);failed.failed=YES;failed.unknown=unknown||rollbackUnknown;self.requests=[previous mutableCopy];if(old)[self.requests removeObject:old];[self.requests addObject:failed];}
          [self prune];WReply(reply,WFailure(unknown||rollbackUnknown?@"CANCELLED":error));[self finish];};
        // Unknown SDK completion is not permission to blindly dispatch rollback.
        if(unknown){failedWork(@"CANCELLED");return;}
        __block BOOL rolled=NO;[self applyBars:before orientation:beforeOrientation done:^(NSString *rollback){if(rolled)return;rolled=YES;failedWork(rollback);}];return;
      }
      if(restoring&&owner.closed)owner.retirementRestored=YES;
      [self prune];BOOL cancelled=!restoring&&(owner.closed||submittedEpoch!=self.epoch||submittedGeneration!=owner.generation||self.retired);
      // Only done(nil) from the captured port proves actual work completion.
      // Logical cancellation is still immediate in Core; this raw known-ended
      // failure lets its original job retire without publishing stale success.
      WReply(reply,cancelled?WFailure(@"SYSTEM_ERROR"):@{@"data":restoring?@{@"restored":@YES,@"scope":@"window",@"source":@"ios-scene"}:@{@"requested":@YES,@"scope":@"window",@"source":@"ios-scene"}});[self finish];
    }];
    } @catch(__unused NSException *error){[self prune];WReply(reply,WFailure(@"SYSTEM_ERROR"));[self finish];}
  } reply:reply];
}
- (void)background{
  self.epoch++;
  if(self.cleanupPosted)return;self.cleanupPosted=YES;
  // Cleanup enters the same actual-work queue, after any in-flight SDK call.
  void(^cleanup)(void)=^{NSArray *requests=[self.requests copy];NSMutableArray *later=[self.jobs mutableCopy];[self.jobs removeAllObjects];NSMutableArray *ordered=[NSMutableArray new];for(WRequest *request in requests)if(request.failed&&!request.unknown)[ordered addObject:request];for(WRequest *request in requests)if(!request.failed)[ordered addObject:request];for(WRequest *request in ordered)[self replace:request.owner identifier:request.identifier bars:request.bars?@{}:nil orientation:nil restoring:YES reply:^(NSDictionary *result){(void)result;}];[self.jobs addObjectsFromArray:later];self.cleanupPosted=NO;[self finish];};
  // One reserved marker survives ordinary caller-queue exhaustion. It only
  // schedules at most 128 bounded existing obligations, before new setters.
  [self.jobs addObject:[cleanup copy]];if(!self.running){self.running=YES;void(^first)(void)=self.jobs[0];[self.jobs removeObjectAtIndex:0];first();}
}
- (void)retire{if(self.retired)return;self.retired=YES;[self background];}
@end
@implementation MizarWindowPolicyOwner
- (void)retirementMarker {
  MizarWindowControlPolicy *original=self.engine;
  // Later queued requests of this closed owner must run their proven-zero-SDK
  // rejection before its barrier acknowledges the whole original owner.
  if(self.pendingJobs&&original.jobs.count){[original.jobs addObject:[^{[self retirementMarker];} copy]];[original finish];return;}
  [self finishRetirement];[original finish];
}
- (NSDictionary *)barCapabilities:(NSString *)bar{return @{@"styles":[self.engine.port supported:[bar stringByAppendingString:@".style"]]?@[@"light",@"dark"]:@[],@"visibility":@([self.engine.port supported:[bar stringByAppendingString:@".hidden"]]),@"color":@([self.engine.port supported:[bar stringByAppendingString:@".color"]])};}
- (NSDictionary *)bar:(NSString *)bar state:(NSDictionary *)state{return @{@"style":state[[bar stringByAppendingString:@".style"]]?:NSNull.null,@"hidden":state[[bar stringByAppendingString:@".hidden"]]?:NSNull.null,@"color":state[[bar stringByAppendingString:@".color"]]?:NSNull.null};}
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply{
  if(![MizarWindowControlPolicy.operations containsObject:action]||![args isKindOfClass:NSDictionary.class]){WReply(reply,WFailure(@"INVALID_ARGUMENT"));return;}
  BOOL query=[@[@"getWindowControlCapabilities",@"getSystemBars",@"getScreenOrientation"] containsObject:action];
  if(query){if(args.count){WReply(reply,WFailure(@"INVALID_ARGUMENT"));return;}@try{if(self.closed){WReply(reply,WFailure(@"SYSTEM_ERROR"));return;}if(!self.engine.port.alive){WReply(reply,WFailure(@"CANCELLED"));return;}id<MizarWindowPolicyPort> port=self.engine.port;NSDictionary *data;
    if([action isEqual:@"getWindowControlCapabilities"]){NSMutableArray *policies=[NSMutableArray new];for(NSString *mode in @[@"portrait",@"landscape"])if([port supportsOrientation:mode])[policies addObject:mode];data=@{@"scope":@"window",@"source":@"ios-scene",@"edgeToEdge":@"host-managed",@"systemBars":@{@"statusBar":[self barCapabilities:@"statusBar"],@"navigationBar":[self barCapabilities:@"navigationBar"]},@"orientation":@{@"policies":policies,@"immediateRotation":@(port.immediateRotation)}};}
    else if([action isEqual:@"getSystemBars"]){NSDictionary *state=port.bars;data=@{@"scope":@"window",@"source":@"ios-scene",@"edgeToEdge":@"host-managed",@"statusBar":[self bar:@"statusBar" state:state],@"navigationBar":[self bar:@"navigationBar" state:state]};}
    else data=@{@"scope":@"window",@"source":@"ios-scene",@"orientation":port.orientation?:NSNull.null,@"policy":port.orientationPolicy?:NSNull.null,@"immediateRotation":@(port.immediateRotation)};WReply(reply,@{@"data":data});} @catch(__unused NSException *error){WReply(reply,WFailure(@"SYSTEM_ERROR"));}return;
  }
  if(!WID(args[@"ownerId"])){WReply(reply,WFailure(@"INVALID_ARGUMENT"));return;}
  if([action isEqual:@"setSystemBars"]){NSDictionary *bars=WBars(args);if(!bars){WReply(reply,WFailure(@"INVALID_ARGUMENT"));return;}[self.engine replace:self identifier:args[@"ownerId"] bars:bars orientation:nil restoring:NO reply:reply];return;}
  if([action isEqual:@"lockScreenOrientation"]){if(!WFields(args,@[@"ownerId",@"orientation"])||![@[@"portrait",@"landscape"] containsObject:args[@"orientation"]]){WReply(reply,WFailure(@"INVALID_ARGUMENT"));return;}[self.engine replace:self identifier:args[@"ownerId"] bars:nil orientation:args[@"orientation"] restoring:NO reply:reply];return;}
  if(!WFields(args,@[@"ownerId"])){WReply(reply,WFailure(@"INVALID_ARGUMENT"));return;}[self.engine replace:self identifier:args[@"ownerId"] bars:[action isEqual:@"restoreSystemBars"]?@{}:nil orientation:nil restoring:YES reply:reply];
}
- (void)finishRetirement {
  BOOL held=NO,unknown=self.pendingJobs!=0||self.unknownJobs!=0;for(WRequest *request in self.engine.requests)if(request.owner==self){held=YES;unknown|=request.unknown;}
  if(!held&&!self.pendingJobs&&!self.unknownJobs)self.retirementComplete=YES;
  NSDictionary *result=self.retirementComplete?@{@"data":@{@"restored":@(self.retirementRestored),@"scope":@"window",@"source":@"ios-scene"}}:WFailure(unknown?@"CANCELLED":@"SYSTEM_ERROR");
  NSArray *replies=[self.retirementReplies copy];[self.retirementReplies removeAllObjects];self.retirementQueued=NO;
  for(void(^reply)(NSDictionary *) in replies)WReply(reply,result);
}
- (void)disposeWithReply:(void(^)(NSDictionary *))reply {
  if(!self.retirementReplies)self.retirementReplies=[NSMutableArray new];
  if(reply){if(self.retirementReplies.count>=32){WReply(reply,WFailure(@"RESOURCE_EXHAUSTED"));return;}[self.retirementReplies addObject:[reply copy]];}
  BOOL first=!self.closed;if(first){self.closed=YES;self.generation++;}
  BOOL held=NO;for(WRequest *request in self.engine.requests)if(request.owner==self){held=YES;break;}
  if(self.retirementComplete||(!held&&!self.pendingJobs&&!self.unknownJobs)){[self finishRetirement];return;}
  if(self.retirementQueued)return;self.retirementQueued=YES;MizarWindowControlPolicy *engine=self.engine;
  void(^cleanup)(void)=^{NSMutableArray *later=[engine.jobs mutableCopy];[engine.jobs removeAllObjects];
    if(first){NSArray *requests=[engine.requests copy];NSMutableArray *ordered=[NSMutableArray new];for(WRequest *request in requests)if(request.owner==self&&request.failed&&!request.unknown)[ordered addObject:request];for(WRequest *request in requests)if(request.owner==self&&!request.failed)[ordered addObject:request];for(WRequest *request in ordered)[engine replace:self identifier:request.identifier bars:request.bars?@{}:nil orientation:nil restoring:YES reply:^(NSDictionary *result){(void)result;}];}
    // This reserved marker follows only original-owner compensations, before
    // later queued requests; it never clears or restores another owner's fields.
    [engine.jobs addObject:[^{[self retirementMarker];} copy]];
    [engine.jobs addObjectsFromArray:later];[engine finish];
  };
  [engine.jobs addObject:[cleanup copy]];if(!engine.running){engine.running=YES;void(^job)(void)=engine.jobs[0];[engine.jobs removeObjectAtIndex:0];job();}
}
- (void)dispose { [self disposeWithReply:nil]; }
@end
