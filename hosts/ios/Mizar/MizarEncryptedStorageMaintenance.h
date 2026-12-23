#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN

// Native-only semantic port. Paths, fingerprints and manifests never cross the
// Runtime wire. A failed physical close MUST use this domain and keep its owner.
FOUNDATION_EXPORT NSString *const MizarEncryptedMaintenancePhysicalUnknown;
// One canonical native-only service for the actual installed product identity.
FOUNDATION_EXPORT NSString * _Nullable MizarEncryptedMaintenanceService(NSString * _Nullable bundleIdentifier,NSString *namespace);
@protocol MizarEncryptedMaintenancePort <NSObject>
- (nullable NSData *)protectedState:(NSError **)error;
- (BOOL)replaceProtectedState:(NSData *)next expected:(nullable NSData *)previous error:(NSError **)error;
- (BOOL)installationExists:(NSError **)error;
- (BOOL)installation:(NSString *)identity create:(BOOL)create error:(NSError **)error;
- (nullable NSString *)rootForLocation:(NSString *)location error:(NSError **)error;
- (BOOL)prepareLocation:(NSString *)location error:(NSError **)error;
- (BOOL)removeLocation:(NSString *)location error:(NSError **)error;
- (nullable NSDictionary *)pairAt:(NSString *)location error:(NSError **)error;
- (BOOL)backupFrom:(NSString *)location to:(NSString *)backup error:(NSError **)error;
- (BOOL)restoreFrom:(NSString *)backup to:(NSString *)generation error:(NSError **)error;
// Opens only an already authenticated, immutable candidate in MMKVReadOnly.
// It checks @format plus every canonical JSON value, then physically closes it.
- (BOOL)validateAt:(NSString *)location namespace:(NSString *)namespace key:(NSString *)key error:(NSError **)error;
- (nullable NSString *)registeredKeyHash:(NSError **)error;
- (BOOL)rotateAt:(NSString *)location namespace:(NSString *)namespace oldKey:(NSString *)oldKey newKey:(NSString *)newKey error:(NSError **)error;
@end

typedef BOOL (^MizarEncryptedMaintenanceLease)(BOOL acquire);

@interface MizarEncryptedStorageMaintenance : NSObject
+ (NSArray<NSString *> *)operations;
+ (NSDictionary *)capabilities;
// Injectable semantic port executes exactly the same production transaction policy.
- (instancetype)initWithNamespace:(NSString *)namespace identifier:(NSString *)identifier port:(id<MizarEncryptedMaintenancePort>)port exclusiveLease:(MizarEncryptedMaintenanceLease)lease;
- (NSDictionary *)perform:(NSString *)action arguments:(NSDictionary *)arguments;
// Only the original storage open path can call this; it is NOT a public path API.
- (nullable NSString *)resolveCurrentRoot;
- (nullable NSDictionary *)resolveCurrentSelection;
+ (BOOL)isPhysicallyBlockedNamespace:(NSString *)namespace identifier:(NSString *)identifier;
@end
@interface MizarEncryptedStorageMaintenance (NativeFactory)
// Production factory uses the original MMKV root and derives the original slot.
+ (instancetype)forRoot:(NSString *)root namespace:(NSString *)namespace identifier:(NSString *)identifier exclusiveLease:(MizarEncryptedMaintenanceLease)lease;
@end
NS_ASSUME_NONNULL_END
