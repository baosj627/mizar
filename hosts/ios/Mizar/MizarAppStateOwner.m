#import "MizarAppStateOwner.h"
#include <math.h>

static NSDictionary *StateFailure(NSString *code, NSString *message) { return @{@"error":@{@"code":code,@"message":message}}; }
static BOOL StateKeys(NSDictionary *args, NSArray *keys) {
  if (![args isKindOfClass:NSDictionary.class] || args.count != keys.count) return NO;
  for (id key in args) if (![key isKindOfClass:NSString.class] || ![keys containsObject:key]) return NO;
  return YES;
}
static BOOL StateID(id value) { return [value isKindOfClass:NSString.class] && [value length] > 0 && [value length] <= 128 && [value rangeOfString:@"\\A[A-Za-z0-9._:-]+\\z" options:NSRegularExpressionSearch].location != NSNotFound; }
@interface MizarAppStateOwner ()
@property(nonatomic, copy) NSDictionary *(^snapshot)(void);
@property(nonatomic, copy) BOOL (^ownsNotification)(NSNotification *);
@property(nonatomic, copy) void (^emit)(NSDictionary *);
@property(nonatomic, strong) NSMutableSet<NSString *> *subscriptions;
@property(nonatomic, assign) BOOL disposed;
@end
@implementation MizarAppStateOwner
+ (NSArray<NSString *> *)operations { return @[@"getAppState",@"startAppStateListener",@"stopAppStateListener"]; }
- (instancetype)initWithSnapshot:(NSDictionary *(^)(void))snapshot ownsNotification:(BOOL (^)(NSNotification *))ownsNotification names:(NSArray<NSNotificationName> *)names emit:(void (^)(NSDictionary *))emit {
  if ((self = [super init])) {
    self.snapshot = snapshot; self.ownsNotification = ownsNotification; self.emit = emit; self.subscriptions = [NSMutableSet new];
    for (NSNotificationName name in names) [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(changed:) name:name object:nil];
  }
  return self;
}
- (NSDictionary *)read {
  if (self.disposed || !self.snapshot) return nil;
  NSDictionary *value = self.snapshot();
  if (![value isKindOfClass:NSDictionary.class] || ![@[@"foreground",@"inactive",@"background",@"unknown"] containsObject:value[@"state"]] || ![value[@"source"] isEqual:@"ios-scene"] || ![value[@"timestamp"] isKindOfClass:NSNumber.class] || !isfinite([value[@"timestamp"] doubleValue]) || [value[@"timestamp"] doubleValue] < 0) return nil;
  return @{@"state":[value[@"state"] copy],@"source":@"ios-scene",@"timestamp":[value[@"timestamp"] copy]};
}
- (void)deliver:(NSDictionary *)snapshot identifier:(NSString *)identifier {
  if (self.disposed || ![self.subscriptions containsObject:identifier] || !self.emit) return;
  @try { self.emit(@{@"subscriptionId":identifier,@"state":snapshot[@"state"],@"source":snapshot[@"source"],@"timestamp":snapshot[@"timestamp"]}); }
  @catch (NSException *exception) { (void)exception; }
}
- (void)changed:(NSNotification *)notification {
  // UIKit publishes these on main; a queued foreign/test notification still
  // uses the same runtime owner and cannot outlive its subscription teardown.
  if (!NSThread.isMainThread) { __weak typeof(self) weakSelf = self; dispatch_async(dispatch_get_main_queue(), ^{ [weakSelf changed:notification]; }); return; }
  if (self.disposed || !self.subscriptions.count || !self.ownsNotification || !self.ownsNotification(notification)) return;
  NSDictionary *snapshot = [self read]; if (!snapshot) return;
  for (NSString *identifier in self.subscriptions.allObjects) [self deliver:snapshot identifier:identifier];
}
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply {
  if (self.disposed) { reply(StateFailure(@"CANCELLED",@"App state runtime is disposed.")); return; }
  if ([action isEqual:@"getAppState"]) {
    if (!StateKeys(args,@[])) { reply(StateFailure(@"INVALID_ARGUMENT",@"App state query accepts no arguments.")); return; }
    NSDictionary *value = [self read]; reply(value ? @{@"data":value} : StateFailure(@"SYSTEM_ERROR",@"Owning app scene state is unavailable.")); return;
  }
  if (![@[@"startAppStateListener",@"stopAppStateListener"] containsObject:action]) { reply(StateFailure(@"UNSUPPORTED",@"App state operation is unavailable.")); return; }
  if (!StateKeys(args,@[@"subscriptionId"]) || !StateID(args[@"subscriptionId"])) { reply(StateFailure(@"INVALID_ARGUMENT",@"App state subscription identifier is invalid.")); return; }
  NSString *identifier = [args[@"subscriptionId"] copy];
  if ([action isEqual:@"stopAppStateListener"]) { [self.subscriptions removeObject:identifier]; reply(@{@"data":NSNull.null}); return; }
  if (self.subscriptions.count >= 32 || [self.subscriptions containsObject:identifier]) { reply(StateFailure(@"RESOURCE_EXHAUSTED",@"App state subscription owner limit or identifier conflict.")); return; }
  NSDictionary *snapshot = [self read]; if (!snapshot) { reply(StateFailure(@"SYSTEM_ERROR",@"Owning app scene state is unavailable.")); return; }
  [self.subscriptions addObject:identifier]; reply(@{@"data":NSNull.null});
  // Initial state belongs to the accepted subscription, not a page show hook.
  [self deliver:snapshot identifier:identifier];
}
- (void)dispose {
  if (self.disposed) return; self.disposed = YES;
  [NSNotificationCenter.defaultCenter removeObserver:self]; [self.subscriptions removeAllObjects];
  self.snapshot = nil; self.ownsNotification = nil; self.emit = nil;
}
- (void)dealloc { [NSNotificationCenter.defaultCenter removeObserver:self]; }
@end
