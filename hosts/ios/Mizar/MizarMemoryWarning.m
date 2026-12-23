#import "MizarMemoryWarning.h"
static NSMutableSet<MizarMemoryWarning *> *PhysicalMemoryObservers;
static NSDictionary *MemoryError(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Memory observer did not complete."}};}
@interface MizarMemoryNotificationObserver:NSObject
@property(nonatomic,weak)MizarMemoryWarning *owner;
@property(nonatomic,assign)NSUInteger generation;
- (void)warning:(NSNotification *)note;
@end
@interface MizarMemoryWarning()
@property(nonatomic,copy)void(^emit)(NSDictionary *);
@property(nonatomic,strong)NSMutableSet<NSString *> *subscriptions;
@property(nonatomic,strong)id observer;
@property(nonatomic,assign)BOOL disposed,unknown,removalTaken;
@property(nonatomic,assign)NSUInteger sequence;
@property(nonatomic,assign)NSUInteger generation;
- (void)warning:(NSNotification *)note generation:(NSUInteger)generation;
@end
@implementation MizarMemoryNotificationObserver
- (void)warning:(NSNotification *)note{[self.owner warning:note generation:self.generation];}
@end
@implementation MizarMemoryWarning
+ (NSArray<NSString *> *)operations{return @[@"getMemoryWarningCapabilities",@"startMemoryWarningListener",@"stopMemoryWarningListener"];}
- (instancetype)initWithEmit:(void(^)(NSDictionary *))emit{if((self=[super init])){self.emit=emit;self.subscriptions=[NSMutableSet new];}return self;}
- (BOOL)retire{if(!self.observer)return !self.unknown;if(self.removalTaken)return !self.unknown;self.removalTaken=YES;@try{[NSNotificationCenter.defaultCenter removeObserver:self.observer];self.observer=nil;self.generation++;self.unknown=NO;[PhysicalMemoryObservers removeObject:self];return YES;}@catch(__unused NSException *failure){self.unknown=YES;return NO;}}
- (void)warning:(NSNotification *)note generation:(NSUInteger)generation{
  if(self.disposed||self.unknown||generation!=self.generation||![note.name isEqual:UIApplicationDidReceiveMemoryWarningNotification]||note.object!=UIApplication.sharedApplication)return;
  NSUInteger serial=++self.sequence,observed=(NSUInteger)(NSDate.date.timeIntervalSince1970*1000);
  for(NSString *identifier in self.subscriptions.copy){if(self.disposed||![self.subscriptions containsObject:identifier])continue;@try{self.emit(@{@"subscriptionId":identifier,@"source":@"ios-uikit",@"level":NSNull.null,@"rawLevel":NSNull.null,@"sequence":@(serial),@"timestamp":@(observed)});}@catch(__unused NSException *failure){}}
}
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply{
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self invoke:action arguments:args reply:reply];});return;}
  if(![args isKindOfClass:NSDictionary.class]){reply(MemoryError(@"INVALID_ARGUMENT"));return;}
  if([action isEqual:@"getMemoryWarningCapabilities"]){if(args.count){reply(MemoryError(@"INVALID_ARGUMENT"));return;}BOOL can=!self.disposed&&!self.unknown&&self.emit!=nil;reply(@{@"data":@{@"subscribe":@(can),@"source":can?@"ios-uikit":NSNull.null}});return;}
  NSString *identifier=args[@"subscriptionId"];if(args.count!=1||![identifier isKindOfClass:NSString.class]||[identifier rangeOfString:@"\\A[A-Za-z0-9._:-]{1,128}\\z" options:NSRegularExpressionSearch].location==NSNotFound){reply(MemoryError(@"INVALID_ARGUMENT"));return;}
  if([action isEqual:@"stopMemoryWarningListener"]){[self.subscriptions removeObject:identifier];BOOL actual=self.subscriptions.count||[self retire];reply(actual?@{@"data":NSNull.null}:MemoryError(@"SYSTEM_ERROR"));return;}
  if(![action isEqual:@"startMemoryWarningListener"]){reply(MemoryError(@"INVALID_ARGUMENT"));return;}if(self.disposed||self.unknown||!self.emit){reply(MemoryError(self.disposed?@"CANCELLED":@"UNSUPPORTED"));return;}
  if(self.subscriptions.count>=32&&![self.subscriptions containsObject:identifier]){reply(MemoryError(@"RESOURCE_EXHAUSTED"));return;}
  if(!self.observer){
    if(!PhysicalMemoryObservers)PhysicalMemoryObservers=[NSMutableSet new];if(PhysicalMemoryObservers.count>=32){reply(MemoryError(@"RESOURCE_EXHAUSTED"));return;}[PhysicalMemoryObservers addObject:self];[self.subscriptions addObject:identifier];self.removalTaken=NO;
    MizarMemoryNotificationObserver *observer=[MizarMemoryNotificationObserver new];observer.owner=self;observer.generation=++self.generation;self.observer=observer;
    // Capture the exact observer before registration. Even an exception after
    // add physically applied leaves an identity that can be removed once.
    @try{[NSNotificationCenter.defaultCenter addObserver:observer selector:@selector(warning:) name:UIApplicationDidReceiveMemoryWarningNotification object:UIApplication.sharedApplication];}
    @catch(__unused NSException *failure){self.unknown=YES;[self.subscriptions removeObject:identifier];reply(MemoryError(@"SYSTEM_ERROR"));return;}
  }else [self.subscriptions addObject:identifier];reply(@{@"data":NSNull.null});
}
- (void)dispose{if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self dispose];});return;}self.disposed=YES;[self.subscriptions removeAllObjects];[self retire];}
@end
