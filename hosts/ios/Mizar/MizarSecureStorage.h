#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
/** An injectable Keychain boundary is used only for independent policy tests. */
@protocol MizarSecureStoragePort <NSObject>
- (NSArray<NSString *> * _Nullable)accounts:(NSString *)service error:(NSError **)error;
- (NSData * _Nullable)read:(NSString *)account service:(NSString *)service error:(NSError **)error;
- (BOOL)write:(NSData *)data account:(NSString *)account service:(NSString *)service exists:(BOOL)exists error:(NSError **)error;
- (BOOL)remove:(NSString *)account service:(NSString *)service error:(NSError **)error;
@end
@interface MizarSecureStorage : NSObject
+ (NSArray<NSString *> *)operations;
+ (NSDictionary *)perform:(NSString *)action arguments:(NSDictionary *)args;
+ (NSDictionary *)perform:(NSString *)action arguments:(NSDictionary *)args port:(id<MizarSecureStoragePort>)port;
/** Native-only download purpose, not registered in operations; no public clear. */
+ (NSDictionary *)checkpointPerform:(NSString *)action arguments:(NSDictionary *)args;
+ (NSDictionary *)checkpointPerform:(NSString *)action arguments:(NSDictionary *)args port:(id<MizarSecureStoragePort>)port;
+ (NSDictionary *)checkpointPerformHash:(NSString *)action arguments:(NSDictionary *)args;
+ (NSDictionary *)checkpointPerformHash:(NSString *)action arguments:(NSDictionary *)args port:(id<MizarSecureStoragePort>)port;
@end
NS_ASSUME_NONNULL_END
