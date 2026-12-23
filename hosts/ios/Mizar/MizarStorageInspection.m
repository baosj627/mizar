#import "MizarStorageInspection.h"
#import "MizarStorageMigration.h"

static const NSUInteger MizarStorageInspectionEntryLimit = 4096;
static const NSUInteger MizarStorageInspectionReplyLimit = 1024 * 1024;

static NSDictionary *MizarStorageInspectionFailure(NSString *code) {
  NSString *message = [code isEqual:@"INVALID_ARGUMENT"] ? @"Invalid application storage inspection arguments."
    : [code isEqual:@"RESOURCE_EXHAUSTED"] ? @"Application storage inspection exceeds the result limit."
    : @"Unable to inspect or synchronize application MMKV storage.";
  return @{@"data":NSNull.null, @"error":@{@"code":code, @"message":message}};
}

static BOOL MizarStorageNamespace(id value) {
  if (![value isKindOfClass:NSString.class]) return NO;
  NSString *prefix = value;
  if (!prefix.length || prefix.length > 1024 || ![prefix hasSuffix:@":"]) return NO;
  for (NSUInteger index = 0; index < prefix.length; index++) if ([prefix characterAtIndex:index] > 0x7f) return NO;
  return [MizarStorageMigration validKey:[prefix stringByAppendingString:@"probe"]];
}

static NSComparisonResult MizarStorageCodeUnitCompare(NSString *left, NSString *right) {
  NSUInteger count = MIN(left.length, right.length);
  for (NSUInteger index = 0; index < count; index++) {
    unichar a = [left characterAtIndex:index], b = [right characterAtIndex:index];
    if (a != b) return a < b ? NSOrderedAscending : NSOrderedDescending;
  }
  return left.length == right.length ? NSOrderedSame : left.length < right.length ? NSOrderedAscending : NSOrderedDescending;
}

/** NSString's permissive conversion must not hide an unpaired surrogate. */
static NSData *MizarStorageStrictUTF8(NSString *value) {
  if (![value isKindOfClass:NSString.class]) return nil;
  for (NSUInteger index = 0; index < value.length; index++) {
    unichar code = [value characterAtIndex:index];
    if (CFStringIsSurrogateHighCharacter(code)) {
      if (++index >= value.length || !CFStringIsSurrogateLowCharacter([value characterAtIndex:index])) return nil;
    } else if (CFStringIsSurrogateLowCharacter(code)) return nil;
  }
  return [value dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:NO];
}

@implementation MizarStorageInspection
+ (NSArray<NSString *> *)operations { return @[@"inspectStorage", @"flushStorage", @"clearStorage", @"trimStorage", @"getStorageBackendInfo"]; }
+ (BOOL)handles:(NSString *)action { return [self.operations containsObject:action]; }
+ (BOOL)validArguments:(NSDictionary *)args action:(NSString *)action {
  if (![args isKindOfClass:NSDictionary.class] || ![self handles:action] || !MizarStorageNamespace(args[@"namespace"])) return NO;
  BOOL inspect = [action isEqual:@"inspectStorage"];
  NSArray<NSString *> *allowed = inspect ? @[@"namespace", @"includeValues"] : @[@"namespace"];
  if (args.count != allowed.count) return NO;
  for (id key in args) if (![allowed containsObject:key]) return NO;
  if (inspect) {
    id include = args[@"includeValues"];
    if (![include isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)include) != CFBooleanGetTypeID()) return NO;
  }
  return YES;
}
+ (NSDictionary *)perform:(NSString *)action arguments:(NSDictionary *)args port:(id<MizarStorageInspectionPort>)port {
  if (![self validArguments:args action:action]) return MizarStorageInspectionFailure(@"INVALID_ARGUMENT");
  @try {
    if ([action isEqual:@"flushStorage"]) {
      // MMKV's synchronous SDK call is void. Its completion is not an fsync,
      // successful OS msync return value, namespace-only write, or durability proof.
      [port flush];
      return @{@"data":NSNull.null};
    }
    if ([action isEqual:@"trimStorage"] || [action isEqual:@"getStorageBackendInfo"]) {
      if (![port respondsToSelector:@selector(totalSize)] || ![port respondsToSelector:@selector(actualSize)]) return MizarStorageInspectionFailure(@"STORAGE_ERROR");
      if ([action isEqual:@"trimStorage"]) { if (![port respondsToSelector:@selector(trim)]) return MizarStorageInspectionFailure(@"STORAGE_ERROR"); [port trim]; [port flush]; }
      NSUInteger total = [port totalSize], actual = [port actualSize];
      if (actual > total || total > 9007199254740991ULL) return MizarStorageInspectionFailure(@"STORAGE_ERROR");
      return @{@"data":@{@"backend":@"mmkv", @"scope":@"shared-store", @"totalBytes":@(total), @"actualBytes":@(actual)}};
    }
    NSString *prefix = args[@"namespace"];
    NSArray *rawKeys = [port allKeys];
    if (![rawKeys isKindOfClass:NSArray.class]) return MizarStorageInspectionFailure(@"STORAGE_ERROR");
    NSMutableArray<NSString *> *keys = [NSMutableArray new];
    NSMutableSet<NSString *> *seen = [NSMutableSet new];
    for (id raw in rawKeys) {
      // Do not read foreign namespaces, metadata or their possibly corrupt values.
      if (![raw isKindOfClass:NSString.class] || ![raw hasPrefix:prefix]) continue;
      if (![MizarStorageMigration validKey:raw] || [seen containsObject:raw]) return MizarStorageInspectionFailure(@"STORAGE_ERROR");
      if (keys.count >= MizarStorageInspectionEntryLimit) return MizarStorageInspectionFailure(@"RESOURCE_EXHAUSTED");
      [seen addObject:raw]; [keys addObject:raw];
    }
    [keys sortUsingComparator:^NSComparisonResult(NSString *left, NSString *right) { return MizarStorageCodeUnitCompare(left, right); }];
    if ([action isEqual:@"clearStorage"]) {
      if (![port respondsToSelector:@selector(remove:)]) return MizarStorageInspectionFailure(@"STORAGE_ERROR");
      NSDictionary *preflight=[self perform:@"inspectStorage" arguments:@{@"namespace":prefix,@"includeValues":@NO} port:port];
      if(preflight[@"error"])return preflight;
      for (NSString *key in keys) [port remove:key];
      [port flush];
      NSDictionary *verification = [self perform:@"inspectStorage" arguments:@{@"namespace":prefix, @"includeValues":@NO} port:port];
      if (verification[@"error"] || [verification[@"data"][@"entries"] count]) return MizarStorageInspectionFailure(@"STORAGE_ERROR");
      return @{@"data":@{@"removedCount":@(keys.count), @"scope":@"namespace"}};
    }
    NSMutableArray<NSDictionary *> *entries = [NSMutableArray new];
    BOOL includeValues = [args[@"includeValues"] boolValue];
    for (NSString *key in keys) {
      id bytes = NSNull.null;
      if (includeValues) {
        NSString *value = [port read:key];
        NSData *encoded = MizarStorageStrictUTF8(value);
        NSError *jsonError = nil;
        if (!encoded || ![NSJSONSerialization JSONObjectWithData:encoded options:NSJSONReadingFragmentsAllowed error:&jsonError] || jsonError)
          return MizarStorageInspectionFailure(@"STORAGE_ERROR");
        bytes = @(encoded.length);
      }
      [entries addObject:@{@"key":key, @"valueBytes":bytes}];
    }
    NSDictionary *data = @{@"backend":@"mmkv", @"entries":entries};
    NSError *replyError = nil;
    NSData *serialized = [NSJSONSerialization dataWithJSONObject:data options:NSJSONWritingWithoutEscapingSlashes error:&replyError];
    if (!serialized || replyError) return MizarStorageInspectionFailure(@"STORAGE_ERROR");
    if (serialized.length > MizarStorageInspectionReplyLimit) return MizarStorageInspectionFailure(@"RESOURCE_EXHAUSTED");
    return @{@"data":data};
  } @catch (__unused NSException *exception) {
    return MizarStorageInspectionFailure(@"STORAGE_ERROR");
  }
}
@end
