#import "MizarStorageMigration.h"
#import "MizarPolicy.h"

static NSString *const MigrationMarker = @"legacy-storage-v1";
static void MigrationFailed(void) {
  [NSException raise:@"MizarStorageError" format:@"MMKV migration failed; legacy data is preserved."];
}
@implementation MizarStorageMigration
+ (BOOL)validJSON:(NSString *)value {
  if (![value isKindOfClass:NSString.class]) return NO;
#if MIZAR_RUST_POLICY
  if (value.length >= 4096 && value.length <= 1048576) {
    const UniChar *units = CFStringGetCharactersPtr((__bridge CFStringRef)value);
    unichar *buffer = NULL;
    if (!units) {
      buffer = malloc(value.length * sizeof(unichar));
      if (buffer) [value getCharacters:buffer range:NSMakeRange(0, value.length)];
      units = buffer;
    }
    BOOL valid = units && mizar_policy_storage_json(units, value.length) == 1;
    free(buffer);
    if (valid) return YES;
  }
#endif
  NSData *bytes = [value dataUsingEncoding:NSUTF8StringEncoding];
  return bytes && [NSJSONSerialization JSONObjectWithData:bytes options:NSJSONReadingFragmentsAllowed error:NULL] != nil;
}
+ (BOOL)validKey:(NSString *)key {
  if (![key isKindOfClass:NSString.class]) return NO;
  NSArray<NSString *> *parts = [key componentsSeparatedByString:@":"];
  if (parts.count != 4 || ![parts[0] isEqualToString:@"mizar"]) return NO;
  NSCharacterSet *literal = [NSCharacterSet characterSetWithCharactersInString:@"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()"];
  for (NSUInteger index = 1; index < 4; index++) {
    NSString *decoded = parts[index].stringByRemovingPercentEncoding;
    if (!decoded.length || ![[decoded stringByAddingPercentEncodingWithAllowedCharacters:literal] isEqualToString:parts[index]]) return NO;
  }
  return YES;
}
+ (void)migrate:(NSDictionary *(^)(void))source target:(id<MizarStoragePort>)target metadata:(id<MizarStoragePort>)metadata {
  if ([metadata contains:MigrationMarker]) {
    if (![[metadata read:MigrationMarker] isEqualToString:@"complete"]) MigrationFailed();
    return; // A retained legacy backup cannot resurrect deleted target keys.
  }
  NSDictionary *all = source();
  if (![all isKindOfClass:NSDictionary.class]) MigrationFailed();
  NSMutableDictionary<NSString *, NSString *> *expected = [NSMutableDictionary new];
  NSMutableDictionary<NSString *, NSString *> *missing = [NSMutableDictionary new];
  // Validate every eligible source/destination record before the first copy.
  for (NSString *key in all) {
    if (![self validKey:key]) continue;
    NSString *value = all[key];
    if (![self validJSON:value]) MigrationFailed();
    if ([target contains:key]) {
      value = [target read:key];
      if (![self validJSON:value]) MigrationFailed();
    } else missing[key] = value;
    expected[key] = value;
  }
  for (NSString *key in missing) if (![target write:missing[key] key:key]) MigrationFailed();
  [target flush];
  for (NSString *key in expected) if (![target contains:key] || ![[target read:key] isEqualToString:expected[key]]) MigrationFailed();
  @try {
    if (![metadata write:@"complete" key:MigrationMarker]) MigrationFailed();
    [metadata flush];
    if (![[metadata read:MigrationMarker] isEqualToString:@"complete"]) MigrationFailed();
  } @catch (NSException *exception) {
    @try { [metadata remove:MigrationMarker]; [metadata flush]; } @catch (__unused NSException *ignored) {}
    @throw exception;
  }
}
@end
