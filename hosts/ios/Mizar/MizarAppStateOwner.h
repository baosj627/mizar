#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN
/** Runtime-owned subscriptions. The host ports read/filter its actual UIWindowScene. */
@interface MizarAppStateOwner : NSObject
+ (NSArray<NSString *> *)operations;
- (instancetype)initWithSnapshot:(NSDictionary * _Nullable (^)(void))snapshot
                ownsNotification:(BOOL (^)(NSNotification *notification))ownsNotification
                           names:(NSArray<NSNotificationName> *)names
                            emit:(void (^)(NSDictionary *event))emit;
- (void)invoke:(NSString *)action arguments:(NSDictionary *)arguments reply:(void (^)(NSDictionary *result))reply;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
