#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
/** Private bounded bookmark table. No external URLs or OS authority revocation. */
@interface MizarDocumentGrantStore:NSObject
- (instancetype)initWithRoot:(NSURL *)root;
- (nullable NSDictionary *)add:(NSData *)bookmark namespace:(NSString *)namespace name:(nullable NSString *)name mime:(nullable NSString *)mime error:(NSString * _Nullable * _Nullable)code;
- (nullable NSArray<NSDictionary *> *)list:(NSString *)namespace error:(NSString * _Nullable * _Nullable)code;
- (nullable NSDictionary *)record:(NSString *)identifier namespace:(NSString *)namespace error:(NSString * _Nullable * _Nullable)code;
- (nullable NSNumber *)remove:(NSString *)identifier namespace:(NSString *)namespace error:(NSString * _Nullable * _Nullable)code;
+ (NSDictionary *)publicGrant:(NSDictionary *)record;
@end
NS_ASSUME_NONNULL_END
