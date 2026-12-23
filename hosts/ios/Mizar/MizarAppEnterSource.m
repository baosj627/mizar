#import "MizarAppEnterSource.h"
#include <math.h>

static NSDictionary *EntryFailure(NSString *code) { return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Application entry operation unavailable."}}; }
static void EntryReply(void (^reply)(NSDictionary *), NSDictionary *value) {
  @try { if (reply) reply(value); } @catch (NSException *error) { (void)error; }
}
static BOOL EntryText(id value, NSUInteger characters, NSUInteger bytes) {
  if (![value isKindOfClass:NSString.class] || [value length] > characters) return NO;
  NSData *data = [value dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:NO]; return data && data.length <= bytes;
}
static BOOL EntryNumber(id value) {
  if (![value isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)value) == CFBooleanGetTypeID()) return NO;
  double number = [value doubleValue]; return isfinite(number) && (trunc(number) != number || fabs(number) <= 9007199254740991.0);
}
static NSDictionary *EntryCopy(NSDictionary *receipt) {
  NSMutableDictionary *result = [receipt mutableCopy];
  if ([receipt[@"parameters"] isKindOfClass:NSDictionary.class]) result[@"parameters"] = [receipt[@"parameters"] mutableCopy];
  return [result copy];
}
@interface MizarAppEnterOwner ()
@property(nonatomic, weak) MizarAppEnterSource *source;
@property(nonatomic, copy) void (^emit)(NSDictionary *);
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSNumber *> *subscriptions;
@property(nonatomic, assign) NSUInteger generation;
@property(nonatomic, assign) BOOL disposed;
- (void)deliver:(NSDictionary *)snapshot identifier:(NSString *)identifier generation:(NSNumber *)generation;
@end
@interface MizarAppEnterSource ()
@property(nonatomic, copy) NSNumber *(^clock)(void);
@property(nonatomic, copy) NSDictionary *initial;
@property(nonatomic, copy) NSDictionary *latest;
@property(nonatomic, assign) unsigned long long sequence;
@property(nonatomic, assign) BOOL retired;
@property(nonatomic, assign) BOOL draining;
@property(nonatomic, strong) NSMutableSet<MizarAppEnterOwner *> *owners;
@property(nonatomic, strong) NSMutableArray<void (^)(void)> *deliveries;
- (void)drain;
@end
@implementation MizarAppEnterSource
+ (NSArray<NSString *> *)operations { return @[@"getLaunchOptions",@"getEnterOptions",@"startAppEnterListener",@"stopAppEnterListener"]; }
- (instancetype)init { return [self initWithClock:^NSNumber * { return @(floor(NSDate.date.timeIntervalSince1970 * 1000)); }]; }
- (instancetype)initWithClock:(NSNumber *(^)(void))clock {
  if ((self = [super init])) { self.clock = clock; self.owners = [NSMutableSet new]; self.deliveries = [NSMutableArray new]; }
  return self;
}
- (BOOL)ready { return !self.retired && self.initial != nil; }
- (NSDictionary *)snapshotLaunch:(BOOL)launch { return self.ready ? EntryCopy(launch ? self.initial : self.latest) : nil; }
- (void)drain {
  if (self.draining) return; self.draining = YES;
  while (self.deliveries.count && !self.retired) { void (^delivery)(void) = self.deliveries.firstObject; [self.deliveries removeObjectAtIndex:0]; delivery(); }
  self.draining = NO;
}
- (void)captureLaunch:(BOOL)launch fields:(NSDictionary *)fields {
  if (self.retired || (launch && self.initial) || (!launch && !self.initial) || ![fields isKindOfClass:NSDictionary.class]) return;
  BOOL complete = [fields[@"parametersComplete"] isEqual:@YES];
  NSMutableDictionary *result = [@{@"kind":launch ? @"launch" : @"reenter", @"source":@"ios-scene"} mutableCopy];
  for (NSString *field in @[@"url",@"action",@"path",@"scene"]) {
    id value = fields[field]; if (!value || value == NSNull.null) { result[field] = NSNull.null; continue; }
    BOOL valid = [field isEqual:@"scene"] && EntryNumber(value);
    if ([value isKindOfClass:NSString.class]) valid = EntryText(value, [field isEqual:@"url"] || [field isEqual:@"path"] ? 8192 : 1024, [field isEqual:@"url"] || [field isEqual:@"path"] ? 8192 : 4096);
    if ([field isEqual:@"url"] && valid && [value rangeOfCharacterFromSet:NSCharacterSet.whitespaceAndNewlineCharacterSet].location != NSNotFound) valid = NO;
    if (!valid) { result[field] = NSNull.null; complete = NO; } else result[field] = [value copy];
  }
  if (result[@"url"] == NSNull.null && fields[@"url"] && fields[@"url"] != NSNull.null) result[@"path"] = NSNull.null;
  NSDictionary *parameters = fields[@"parameters"];
  NSMutableDictionary *projection = nil;
  if ([parameters isKindOfClass:NSDictionary.class] && parameters.count <= 64) {
    projection = [NSMutableDictionary new];
    for (id key in parameters) {
      id value = parameters[key];
      BOOL valid = EntryText(key, 64, 256) && (value == NSNull.null || ([value isKindOfClass:NSString.class] && EntryText(value, 1024, 4096)) || EntryNumber(value) || ([value isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)value) == CFBooleanGetTypeID()));
      if (!valid) { complete = NO; continue; }
      projection[[key copy]] = [value copy];
      NSData *bytes = [NSJSONSerialization dataWithJSONObject:projection options:0 error:NULL];
      if (!bytes || bytes.length > 16384) { [projection removeObjectForKey:key]; complete = NO; }
    }
  } else if (parameters && parameters != (id)NSNull.null) complete = NO;
  result[@"parameters"] = projection ? [projection copy] : (id)NSNull.null;
  result[@"parametersComplete"] = @(complete);
  NSNumber *timestamp = self.clock ? self.clock() : nil;
  if (!EntryNumber(timestamp) || timestamp.doubleValue < 0 || trunc(timestamp.doubleValue) != timestamp.doubleValue || self.sequence >= 9007199254740991ULL) return;
  result[@"timestamp"] = [timestamp copy]; result[@"sequence"] = @(launch ? 0 : ++self.sequence);
  self.latest = EntryCopy(result); if (launch) self.initial = EntryCopy(result);
  for (MizarAppEnterOwner *owner in self.owners.allObjects) for (NSString *identifier in owner.subscriptions.allKeys) {
    NSNumber *generation = owner.subscriptions[identifier]; NSDictionary *snapshot = EntryCopy(result); __weak MizarAppEnterOwner *weakOwner = owner;
    [self.deliveries addObject:^{ [weakOwner deliver:snapshot identifier:identifier generation:generation]; }];
  }
  [self drain];
}
- (void)resume { [self captureLaunch:NO fields:@{@"url":NSNull.null,@"action":NSNull.null,@"path":NSNull.null,@"scene":NSNull.null,@"parameters":NSNull.null,@"parametersComplete":@NO}]; }
- (MizarAppEnterOwner *)ownerWithEmit:(void (^)(NSDictionary *))emit {
  if (!self.ready || !emit || self.owners.count >= 32) return nil;
  MizarAppEnterOwner *owner = [MizarAppEnterOwner new]; owner.source = self; owner.emit = emit; owner.subscriptions = [NSMutableDictionary new]; [self.owners addObject:owner]; return owner;
}
- (void)retire {
  if (self.retired) return; self.retired = YES;
  for (MizarAppEnterOwner *owner in self.owners.allObjects) [owner dispose];
  [self.owners removeAllObjects]; [self.deliveries removeAllObjects]; self.initial = nil; self.latest = nil; self.clock = nil;
}
@end
@implementation MizarAppEnterOwner
- (void)deliver:(NSDictionary *)snapshot identifier:(NSString *)identifier generation:(NSNumber *)generation {
  if (self.disposed || !self.source.ready || ![self.subscriptions[identifier] isEqual:generation] || !self.emit) return;
  NSMutableDictionary *event = [EntryCopy(snapshot) mutableCopy]; event[@"subscriptionId"] = [identifier copy];
  @try { self.emit(event); } @catch (NSException *error) { (void)error; }
}
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply {
  if (self.disposed || !self.source.ready) { EntryReply(reply, EntryFailure(@"CANCELLED")); return; }
  if (![args isKindOfClass:NSDictionary.class] || ![MizarAppEnterSource.operations containsObject:action]) { EntryReply(reply, EntryFailure(@"INVALID_ARGUMENT")); return; }
  if ([action isEqual:@"getLaunchOptions"] || [action isEqual:@"getEnterOptions"]) {
    if (args.count) { EntryReply(reply, EntryFailure(@"INVALID_ARGUMENT")); return; }
    NSDictionary *snapshot = [self.source snapshotLaunch:[action isEqual:@"getLaunchOptions"]]; EntryReply(reply, snapshot ? @{@"data":snapshot} : EntryFailure(@"NOT_INITIALIZED")); return;
  }
  NSString *identifier = args[@"subscriptionId"];
  if (args.count != 1 || ![identifier isKindOfClass:NSString.class] || identifier.length < 1 || identifier.length > 128 || [identifier rangeOfString:@"\\A[A-Za-z0-9_.:-]+\\z" options:NSRegularExpressionSearch].location == NSNotFound) { EntryReply(reply, EntryFailure(@"INVALID_ARGUMENT")); return; }
  if ([action isEqual:@"stopAppEnterListener"]) { [self.subscriptions removeObjectForKey:identifier]; EntryReply(reply, @{@"data":NSNull.null}); return; }
  if (self.subscriptions[identifier]) { EntryReply(reply, EntryFailure(@"INVALID_ARGUMENT")); return; }
  if (self.subscriptions.count >= 32) { EntryReply(reply, EntryFailure(@"RESOURCE_EXHAUSTED")); return; }
  NSNumber *generation = @(++self.generation); self.subscriptions[[identifier copy]] = generation;
  NSDictionary *snapshot = [self.source snapshotLaunch:NO]; __weak typeof(self) weakSelf = self;
  [self.source.deliveries addObject:^{ [weakSelf deliver:snapshot identifier:identifier generation:generation]; }];
  EntryReply(reply, @{@"data":NSNull.null}); [self.source drain];
}
- (void)dispose { if (self.disposed) return; self.disposed = YES; [self.subscriptions removeAllObjects]; [self.source.owners removeObject:self]; self.source = nil; self.emit = nil; }
@end
