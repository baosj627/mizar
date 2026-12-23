#import "MizarPerformance.h"
#import <QuartzCore/QuartzCore.h>
#import <mach/mach.h>
#import <sys/resource.h>
#import <math.h>
@class MZPerformanceFrame;
@interface MizarPerformance ()
@property(nonatomic,copy) BOOL(^alive)(void);
@property(nonatomic,copy) BOOL(^isForeground)(void);
@property(nonatomic,copy) void(^emit)(NSDictionary *);
@property(nonatomic) BOOL disposed,pending;
@property(nonatomic,strong) NSMutableDictionary<NSString *,MZPerformanceFrame *> *sessions;
- (void)tick:(MZPerformanceFrame *)frame;
@end
@interface MZPerformanceFrame:NSObject
@property(nonatomic,strong) MizarPerformance *owner;
@property(nonatomic,copy) NSString *identifier;
@property(nonatomic,strong) CADisplayLink *link;
@property(nonatomic) NSInteger interval;
@property(nonatomic) BOOL wanted,stopTaken,unknown;
@property(nonatomic) double start,last;
@property(nonatomic) NSUInteger intervals,sequence;
- (void)step:(CADisplayLink *)link;
- (void)reset;
@end
@implementation MZPerformanceFrame
- (void)step:(CADisplayLink *)link {if(self.link==link)[self.owner tick:self];}
- (void)reset {self.start=self.last=0;self.intervals=0;}
@end
static NSMutableSet<MZPerformanceFrame *> *MZPerfPhysical;
static NSUInteger MZPerfSnapshots;
static NSDictionary *PFOk(id value){return @{ @"data":value?:NSNull.null };}
static NSDictionary *PFFail(NSString *code){return @{ @"data":NSNull.null,@"error":@{@"code":code,@"message":@"Self-performance work or retirement did not complete."} };}
static id PFNumber(double value){return isfinite(value)&&value>=0&&value<=9007199254740991.0?@(value):NSNull.null;}
static BOOL PFInteger(id value,NSInteger low,NSInteger high){return [value isKindOfClass:NSNumber.class]&&CFGetTypeID((__bridge CFTypeRef)value)!=CFBooleanGetTypeID()&&isfinite([value doubleValue])&&[value doubleValue]==[value integerValue]&&[value integerValue]>=low&&[value integerValue]<=high;}
static void PFReply(void(^reply)(NSDictionary *),NSDictionary *value){@try{reply(value);}@catch(NSException *ignored){(void)ignored;}}
@implementation MizarPerformance
+ (NSArray<NSString *> *)operations {return @[@"getPerformanceCapabilities",@"getPerformanceSnapshot",@"startPerformanceFrames",@"stopPerformanceFrames"];}
- (instancetype)initWithAlive:(BOOL(^)(void))alive foreground:(BOOL(^)(void))foreground emit:(void(^)(NSDictionary *))emit {if((self=[super init])){_alive=[alive copy];_isForeground=[foreground copy];_emit=[emit copy];_sessions=[NSMutableDictionary dictionary];}return self;}
- (BOOL)active {@try{return !self.disposed&&self.alive&&self.alive();}@catch(NSException *ignored){(void)ignored;return NO;}}
- (BOOL)visible {@try{return [self active]&&self.isForeground&&self.isForeground();}@catch(NSException *ignored){(void)ignored;return NO;}}
- (BOOL)close:(MZPerformanceFrame *)frame {frame.wanted=NO;[frame reset];if(frame.stopTaken)return !frame.unknown;frame.stopTaken=YES;if(!frame.link){frame.unknown=YES;return NO;}@try{[frame.link invalidate];frame.link=nil;frame.unknown=NO;[self.sessions removeObjectForKey:frame.identifier];[MZPerfPhysical removeObject:frame];frame.owner=nil;return YES;}@catch(NSException *ignored){(void)ignored;frame.unknown=YES;return NO;}}
- (void)tick:(MZPerformanceFrame *)frame {
  if(!frame.wanted||self.disposed||self.sessions[frame.identifier]!=frame)return;
  if(![self visible]){[frame reset];return;}double now=frame.link.timestamp*1000;
  if(!isfinite(now)||now<=0){[frame reset];return;}if(frame.last==0||now<=frame.last){[frame reset];frame.start=frame.last=now;return;}
  double gap=now-frame.last,span=now-frame.start;frame.last=now;frame.intervals++;
  if(gap>60000||span>60000||frame.intervals>100000){[frame reset];frame.start=frame.last=now;return;}
  if(span>=frame.interval&&frame.intervals){NSDictionary *event=@{@"subscriptionId":frame.identifier,@"source":@"ios-display-link",@"sequence":@(++frame.sequence),@"timestamp":@(floor([NSDate.date timeIntervalSince1970]*1000)),@"windowStartMs":@(frame.start),@"windowEndMs":@(now),@"intervals":@(frame.intervals),@"callbackRate":@(frame.intervals*1000.0/span),@"lastIntervalMs":@(gap)};frame.start=now;frame.intervals=0;@try{self.emit(event);}@catch(NSException *ignored){(void)ignored;}}
}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply {
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self invoke:action args:args reply:reply];});return;}
  if(![args isKindOfClass:NSDictionary.class]){PFReply(reply,PFFail(@"INVALID_ARGUMENT"));return;}
  if([action isEqualToString:@"getPerformanceCapabilities"]){if(args.count){PFReply(reply,PFFail(@"INVALID_ARGUMENT"));return;}BOOL can=[self active],frames=can&&self.isForeground&&self.emit;PFReply(reply,PFOk(@{@"version":@1,@"snapshot":@(can),@"frames":@(frames),@"snapshotSource":can?@"ios-mach":NSNull.null,@"frameSource":frames?@"ios-display-link":NSNull.null,@"maxFrameSessions":@8,@"minIntervalMs":@500,@"maxIntervalMs":@10000}));return;}
  if([action isEqualToString:@"getPerformanceSnapshot"]){if(args.count){PFReply(reply,PFFail(@"INVALID_ARGUMENT"));return;}if(![self visible]){PFReply(reply,PFFail(@"CANCELLED"));return;}if(self.pending||MZPerfSnapshots>=8){PFReply(reply,PFFail(@"RESOURCE_EXHAUSTED"));return;}self.pending=YES;MZPerfSnapshots++;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY,0),^{
      id resident=NSNull.null,cpu=NSNull.null;mach_task_basic_info_data_t info;mach_msg_type_number_t count=MACH_TASK_BASIC_INFO_COUNT;
      if(task_info(mach_task_self(),MACH_TASK_BASIC_INFO,(task_info_t)&info,&count)==KERN_SUCCESS)resident=PFNumber((double)info.resident_size);
      struct rusage usage;if(getrusage(RUSAGE_SELF,&usage)==0)cpu=PFNumber(((double)usage.ru_utime.tv_sec+usage.ru_stime.tv_sec)*1000+(usage.ru_utime.tv_usec+usage.ru_stime.tv_usec)/1000.0);
      NSDictionary *sample=@{@"source":@"ios-mach",@"timestamp":@(floor([NSDate.date timeIntervalSince1970]*1000)),@"monotonicMs":@(CACurrentMediaTime()*1000),@"cpuTimeMs":cpu,@"cpuUsageRatio":NSNull.null,@"memory":@{@"residentBytes":resident,@"pssBytes":NSNull.null,@"nativeHeapBytes":NSNull.null}};
      dispatch_async(dispatch_get_main_queue(),^{self.pending=NO;MZPerfSnapshots--;PFReply(reply,[self active]?PFOk(sample):PFFail(@"CANCELLED"));});
    });return;
  }
  BOOL stop=[action isEqualToString:@"stopPerformanceFrames"],start=[action isEqualToString:@"startPerformanceFrames"];
  id identifier=args[@"subscriptionId"];if((!stop&&!start)||args.count!=(stop?1:2)||![identifier isKindOfClass:NSString.class]||[identifier length]<1||[identifier length]>128||[identifier rangeOfString:@"^[A-Za-z0-9_.:-]+$" options:NSRegularExpressionSearch].location==NSNotFound||(!stop&&!PFInteger(args[@"intervalMs"],500,10000))){PFReply(reply,PFFail(@"INVALID_ARGUMENT"));return;}
  for(NSString *key in args)if(![key isEqualToString:@"subscriptionId"]&&(stop||![key isEqualToString:@"intervalMs"])){PFReply(reply,PFFail(@"INVALID_ARGUMENT"));return;}
  MZPerformanceFrame *existing=self.sessions[identifier];if(stop){PFReply(reply,!existing||[self close:existing]?PFOk(nil):PFFail(@"SYSTEM_ERROR"));return;}
  if(![self visible]||!self.emit){PFReply(reply,PFFail(@"CANCELLED"));return;}NSInteger interval=[args[@"intervalMs"] integerValue];if(existing){PFReply(reply,existing.unknown?PFFail(@"RESOURCE_EXHAUSTED"):existing.interval==interval?PFOk(nil):PFFail(@"INVALID_ARGUMENT"));return;}
  if(!MZPerfPhysical)MZPerfPhysical=[NSMutableSet set];if(MZPerfPhysical.count>=8){PFReply(reply,PFFail(@"RESOURCE_EXHAUSTED"));return;}
  MZPerformanceFrame *frame=[MZPerformanceFrame new];frame.owner=self;frame.identifier=identifier;frame.interval=interval;frame.wanted=YES;self.sessions[identifier]=frame;[MZPerfPhysical addObject:frame];
  @try{frame.link=[CADisplayLink displayLinkWithTarget:frame selector:@selector(step:)];if(!frame.link)@throw [NSException exceptionWithName:@"MissingDisplayLink" reason:nil userInfo:nil];[frame.link addToRunLoop:NSRunLoop.mainRunLoop forMode:NSRunLoopCommonModes];PFReply(reply,PFOk(nil));}
  @catch(NSException *ignored){(void)ignored;frame.unknown=YES;frame.wanted=NO;PFReply(reply,PFFail(@"SYSTEM_ERROR"));}
}
- (void)background {if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self background];});return;}for(MZPerformanceFrame *frame in self.sessions.allValues)[frame reset];}
- (void)foreground {[self background];}
- (void)dispose {if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self dispose];});return;}self.disposed=YES;for(MZPerformanceFrame *frame in self.sessions.allValues)[self close:frame];}
@end
