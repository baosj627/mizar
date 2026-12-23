#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
@interface MizarMmkvStorage : NSObject
// Called by the host AppDelegate on the main thread, before Lynx is initialized.
+ (BOOL)initializeOnMainThread;
// Remaining methods run exclusively on the process-owned Mizar storage queue.
+ (BOOL)available;
+ (NSDictionary *)perform:(NSString *)key value:(nullable NSString *)value mode:(NSInteger)mode;
+ (NSDictionary *)performAction:(NSString *)action arguments:(NSDictionary *)args;
+ (NSDictionary *)performEncryptedMaintenance:(NSString *)action arguments:(NSDictionary *)args;
+ (nullable NSString *)encryptedRegistrationFingerprint:(NSString *)namespace identifier:(NSString *)identifier;
@end
@interface MizarEncryptedStorageOwner : NSObject
+ (NSArray<NSString *> *)operations;
- (NSDictionary *)perform:(NSString *)action arguments:(NSDictionary *)args;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
