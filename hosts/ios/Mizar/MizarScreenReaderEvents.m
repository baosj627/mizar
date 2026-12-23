#import "MizarScreenReaderEvents.h"
static NSMutableSet<MizarScreenReaderEvents *> *PhysicalReaderObservers;
static NSDictionary *ReaderError(NSString *code){return @{ @"data":NSNull.null,@"error":@{@"code":code,@"message":@"Original reader observer did not complete."}};}
@interface MizarReaderNotificationObserver:NSObject
@property(nonatomic,weak)MizarScreenReaderEvents *owner;
@property(nonatomic)NSUInteger generation;
- (void)changed:(NSNotification *)note;
@end
@interface MizarScreenReaderEvents()
@property(nonatomic,copy)void(^emit)(NSDictionary *);
@property(nonatomic,strong)NSMutableSet<NSString *> *subscriptions;
@property(nonatomic,strong)MizarReaderNotificationObserver *observer;
@property(nonatomic)BOOL disposed,unknown,removalTaken;
@property(nonatomic)NSUInteger generation,sequence;
- (void)changed:(NSNotification *)note generation:(NSUInteger)generation;
@end
@implementation MizarReaderNotificationObserver
- (void)changed:(NSNotification *)note{[self.owner changed:note generation:self.generation];}
@end
@implementation MizarScreenReaderEvents
+ (NSArray<NSString *> *)operations{return @[@"startScreenReaderListener",@"stopScreenReaderListener"];}
- (instancetype)initWithEmit:(void(^)(NSDictionary *))emit{if((self=[super init])){self.emit=emit;self.subscriptions=[NSMutableSet new];}return self;}
- (BOOL)available{return !self.disposed&&!self.unknown&&self.emit!=nil;}
- (BOOL)retire{if(!self.observer)return !self.unknown;if(self.removalTaken)return !self.unknown;self.removalTaken=YES;self.generation++;@try{[NSNotificationCenter.defaultCenter removeObserver:self.observer];self.observer=nil;self.unknown=NO;[PhysicalReaderObservers removeObject:self];return YES;}@catch(__unused NSException *failure){self.unknown=YES;return NO;}}
- (void)changed:(NSNotification *)note generation:(NSUInteger)generation{
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self changed:note generation:generation];});return;}
  if(self.disposed||self.unknown||generation!=self.generation||![note.name isEqual:UIAccessibilityVoiceOverStatusDidChangeNotification])return;
  NSUInteger serial=++self.sequence,observed=(NSUInteger)(NSDate.date.timeIntervalSince1970*1000);
  for(NSString *identifier in self.subscriptions.copy){if(self.disposed||self.unknown||![self.subscriptions containsObject:identifier])continue;@try{self.emit(@{@"subscriptionId":identifier,@"source":@"ios-accessibility",@"sequence":@(serial),@"timestamp":@(observed)});}@catch(__unused NSException *failure){}}
}
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply{
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self invoke:action arguments:args reply:reply];});return;}
  if(![args isKindOfClass:NSDictionary.class]){reply(ReaderError(@"INVALID_ARGUMENT"));return;}NSString *identifier=args[@"subscriptionId"];
  if(args.count!=1||![identifier isKindOfClass:NSString.class]||[identifier rangeOfString:@"\\A[A-Za-z0-9._:-]{1,128}\\z" options:NSRegularExpressionSearch].location==NSNotFound){reply(ReaderError(@"INVALID_ARGUMENT"));return;}
  if([action isEqual:@"stopScreenReaderListener"]){[self.subscriptions removeObject:identifier];BOOL settled=self.subscriptions.count||[self retire];reply(settled?@{@"data":NSNull.null}:ReaderError(@"SYSTEM_ERROR"));return;}
  if(![action isEqual:@"startScreenReaderListener"]){reply(ReaderError(@"INVALID_ARGUMENT"));return;}if(!self.available){reply(ReaderError(self.disposed?@"CANCELLED":@"UNSUPPORTED"));return;}
  if(self.subscriptions.count>=32&&![self.subscriptions containsObject:identifier]){reply(ReaderError(@"RESOURCE_EXHAUSTED"));return;}
  if(!self.observer){
    if(!PhysicalReaderObservers)PhysicalReaderObservers=[NSMutableSet new];if(PhysicalReaderObservers.count>=32){reply(ReaderError(@"RESOURCE_EXHAUSTED"));return;}[PhysicalReaderObservers addObject:self];[self.subscriptions addObject:identifier];self.removalTaken=NO;
    MizarReaderNotificationObserver *observer=[MizarReaderNotificationObserver new];observer.owner=self;observer.generation=++self.generation;self.observer=observer;
    @try{[NSNotificationCenter.defaultCenter addObserver:observer selector:@selector(changed:) name:UIAccessibilityVoiceOverStatusDidChangeNotification object:nil];}
    @catch(__unused NSException *failure){self.unknown=YES;[self.subscriptions removeObject:identifier];[self retire];reply(ReaderError(@"SYSTEM_ERROR"));return;}
  }else [self.subscriptions addObject:identifier];reply(@{@"data":NSNull.null});
}
- (void)dispose{if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self dispose];});return;}self.disposed=YES;[self.subscriptions removeAllObjects];[self retire];}
@end
