#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
/** Independent bounded SHA384/SHA512/HMAC; no legacy SHA256 protocol changes. */
@interface MizarCryptoTasks : NSObject
+ (NSArray<NSString *> *)operations;
- (instancetype)initWithQueue:(dispatch_queue_t)queue;
- (NSDictionary *)capabilities;
- (void)invoke:(NSString *)action arguments:(NSDictionary *)arguments reply:(void(^)(NSDictionary *result))reply;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
