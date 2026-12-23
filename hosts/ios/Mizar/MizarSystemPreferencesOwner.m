#import "MizarSystemPreferencesOwner.h"
#include <math.h>

static NSDictionary *PreferencesFailure(NSString *code, NSString *message) { return @{ @"error":@{ @"code":code,@"message":message } }; }
static BOOL PreferencesKeys(id raw, NSArray<NSString *> *keys, BOOL exact) {
  if (![raw isKindOfClass:NSDictionary.class] || (exact && [raw count] != keys.count)) return NO;
  for (id key in raw) if (![key isKindOfClass:NSString.class] || ![keys containsObject:key]) return NO;
  return YES;
}
static BOOL PreferencesMatches(id raw, NSString *pattern, NSUInteger maximum) {
  return [raw isKindOfClass:NSString.class] && [raw length] > 0 && [raw length] <= maximum && [raw rangeOfString:pattern options:NSRegularExpressionSearch].location != NSNotFound;
}
static BOOL PreferencesNumber(id raw) { return [raw isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)raw) != CFBooleanGetTypeID() && isfinite([raw doubleValue]); }
static BOOL PreferencesText(id raw, NSUInteger maximum) {
  if (![raw isKindOfClass:NSString.class] || [raw length] > maximum) return NO;
  NSString *text = raw;
  for (NSUInteger index = 0; index < text.length; index++) {
    unichar value = [text characterAtIndex:index];
    if (CFStringIsSurrogateHighCharacter(value)) { if (++index >= text.length || !CFStringIsSurrogateLowCharacter([text characterAtIndex:index])) return NO; }
    else if (CFStringIsSurrogateLowCharacter(value) || ((value < 0x20 || (value >= 0x7f && value <= 0x9f)) && value != '\t' && value != '\n' && value != '\r')) return NO;
  }
  return YES;
}
NSDictionary *MizarComposeSmsArguments(id value) {
  if (!PreferencesKeys(value,@[@"to",@"body"],NO)) return nil;
  NSArray *to = value[@"to"]; id body = value[@"body"];
  if (![to isKindOfClass:NSArray.class] || to.count < 1 || to.count > 10 || (body && !PreferencesText(body,10000))) return nil;
  NSMutableArray *recipients = [NSMutableArray new]; NSMutableSet *unique = [NSMutableSet new];
  for (id number in to) { if (!PreferencesMatches(number,@"\\A\\+?[0-9]{1,20}\\z",21) || [unique containsObject:number]) return nil; [unique addObject:number]; [recipients addObject:[number copy]]; }
  NSMutableDictionary *result = [@{ @"to":[recipients copy] } mutableCopy]; if (body) result[@"body"] = [body copy]; return [result copy];
}
NSDictionary *MizarSystemPreferencesSnapshot(id value) {
  NSArray *keys = @[@"theme",@"language",@"region",@"timeZone",@"utcOffsetMinutes",@"fontScale",@"source",@"timestamp"];
  if (!PreferencesKeys(value,keys,YES) || ![value[@"source"] isEqual:@"ios-traits"]) return nil;
  id theme = value[@"theme"], language = value[@"language"], region = value[@"region"], zone = value[@"timeZone"], offset = value[@"utcOffsetMinutes"], scale = value[@"fontScale"], timestamp = value[@"timestamp"];
  if (theme != NSNull.null && ![@[@"light",@"dark"] containsObject:theme]) return nil;
  if (language != NSNull.null && !PreferencesMatches(language,@"\\A[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*\\z",128)) return nil;
  if (region != NSNull.null && !PreferencesMatches(region,@"\\A(?:[A-Z]{2}|[0-9]{3})\\z",3)) return nil;
  if (zone != NSNull.null && !PreferencesMatches(zone,@"\\A[A-Za-z0-9_+-]+(?:/[A-Za-z0-9_+-]+)*\\z",128)) return nil;
  if (offset != NSNull.null && (!PreferencesNumber(offset) || [offset doubleValue] != [offset integerValue] || [offset integerValue] < -840 || [offset integerValue] > 840)) return nil;
  if (scale != NSNull.null && (!PreferencesNumber(scale) || [scale doubleValue] <= 0 || [scale doubleValue] > 10)) return nil;
  if (!PreferencesNumber(timestamp) || [timestamp doubleValue] != [timestamp longLongValue] || [timestamp doubleValue] < 0 || [timestamp doubleValue] > 9007199254740991.0) return nil;
  NSMutableDictionary *result = [NSMutableDictionary new]; for (NSString *key in keys) result[key] = [value[key] copy]; return [result copy];
}
@interface MizarSystemPreferencesOwner ()
@property(nonatomic, copy) NSDictionary *(^snapshot)(void);
@property(nonatomic, copy) BOOL (^ownsNotification)(NSNotification *);
@property(nonatomic, copy) void (^emit)(NSDictionary *);
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSDictionary *> *subscriptions;
@property(nonatomic, assign) BOOL disposed;
@end
@implementation MizarSystemPreferencesOwner
+ (NSArray<NSString *> *)operations { return @[@"getSystemPreferences",@"startSystemPreferencesListener",@"stopSystemPreferencesListener"]; }
- (instancetype)initWithSnapshot:(NSDictionary *(^)(void))snapshot ownsNotification:(BOOL (^)(NSNotification *))ownsNotification names:(NSArray<NSNotificationName> *)names emit:(void (^)(NSDictionary *))emit {
  if ((self = [super init])) {
    self.snapshot = snapshot; self.ownsNotification = ownsNotification; self.emit = emit; self.subscriptions = [NSMutableDictionary new];
    for (NSNotificationName name in names) [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(changed:) name:name object:nil];
  } return self;
}
- (NSDictionary *)read { return self.disposed || !self.snapshot ? nil : MizarSystemPreferencesSnapshot(self.snapshot()); }
- (void)deliver:(NSDictionary *)value identifier:(NSString *)identifier force:(BOOL)force {
  if (self.disposed || !self.subscriptions[identifier] || !self.emit) return;
  NSMutableDictionary *comparable = [value mutableCopy]; [comparable removeObjectForKey:@"timestamp"];
  if (!force && [self.subscriptions[identifier] isEqual:comparable]) return;
  self.subscriptions[identifier] = [comparable copy];
  NSMutableDictionary *event = [value mutableCopy]; event[@"subscriptionId"] = identifier;
  @try { self.emit([event copy]); } @catch (NSException *error) { (void)error; }
}
- (void)refresh {
  if (!NSThread.isMainThread) { __weak typeof(self) weakSelf = self; dispatch_async(dispatch_get_main_queue(), ^{ [weakSelf refresh]; }); return; }
  if (self.disposed || !self.subscriptions.count) return;
  NSDictionary *value = [self read]; if (!value) return;
  for (NSString *identifier in self.subscriptions.allKeys) [self deliver:value identifier:identifier force:NO];
}
- (void)changed:(NSNotification *)notification {
  if (!NSThread.isMainThread) { __weak typeof(self) weakSelf = self; dispatch_async(dispatch_get_main_queue(), ^{ [weakSelf changed:notification]; }); return; }
  if (self.disposed || !self.subscriptions.count || !self.ownsNotification || !self.ownsNotification(notification)) return;
  [self refresh];
}
- (void)invoke:(NSString *)action arguments:(NSDictionary *)arguments reply:(void (^)(NSDictionary *))reply {
  if (self.disposed) { reply(PreferencesFailure(@"CANCELLED",@"System preferences owner is disposed.")); return; }
  if ([action isEqual:@"getSystemPreferences"]) {
    if (!PreferencesKeys(arguments,@[],YES)) { reply(PreferencesFailure(@"INVALID_ARGUMENT",@"System preferences query accepts no arguments.")); return; }
    NSDictionary *value = [self read]; reply(value ? @{ @"data":value } : PreferencesFailure(@"SYSTEM_ERROR",@"Owning viewport preferences are unavailable.")); return;
  }
  if (![@[@"startSystemPreferencesListener",@"stopSystemPreferencesListener"] containsObject:action]) { reply(PreferencesFailure(@"UNSUPPORTED",@"System preferences operation is unavailable.")); return; }
  if (!PreferencesKeys(arguments,@[@"subscriptionId"],YES) || !PreferencesMatches(arguments[@"subscriptionId"],@"\\A[A-Za-z0-9._:-]+\\z",128)) { reply(PreferencesFailure(@"INVALID_ARGUMENT",@"System preferences subscription identifier is invalid.")); return; }
  NSString *identifier = [arguments[@"subscriptionId"] copy];
  if ([action isEqual:@"stopSystemPreferencesListener"]) { [self.subscriptions removeObjectForKey:identifier]; reply(@{ @"data":NSNull.null }); return; }
  if (self.subscriptions.count >= 32 || self.subscriptions[identifier]) { reply(PreferencesFailure(@"RESOURCE_EXHAUSTED",@"System preferences subscription limit or identifier conflict.")); return; }
  NSDictionary *value = [self read]; if (!value) { reply(PreferencesFailure(@"SYSTEM_ERROR",@"Owning viewport preferences are unavailable.")); return; }
  self.subscriptions[identifier] = @{}; reply(@{ @"data":NSNull.null }); [self deliver:value identifier:identifier force:YES];
}
- (void)dispose { if (self.disposed) return; self.disposed = YES; [NSNotificationCenter.defaultCenter removeObserver:self]; [self.subscriptions removeAllObjects]; self.snapshot = nil; self.ownsNotification = nil; self.emit = nil; }
- (void)dealloc { [NSNotificationCenter.defaultCenter removeObserver:self]; }
@end
