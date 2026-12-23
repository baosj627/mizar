#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN
/** Shared production validation; Foundation tests do not stand in for UIKit. */
FOUNDATION_EXPORT NSDictionary * _Nullable MizarSystemPreferencesSnapshot(id value);
FOUNDATION_EXPORT NSDictionary * _Nullable MizarComposeSmsArguments(id value);

/** Main-queue, runtime-owned observation; host ports supply actual viewport traits. */
@interface MizarSystemPreferencesOwner : NSObject
+ (NSArray<NSString *> *)operations;
- (instancetype)initWithSnapshot:(NSDictionary * _Nullable (^)(void))snapshot
                ownsNotification:(BOOL (^)(NSNotification *notification))ownsNotification
                           names:(NSArray<NSNotificationName> *)names
                            emit:(void (^)(NSDictionary *event))emit;
- (void)invoke:(NSString *)action arguments:(NSDictionary *)arguments reply:(void (^)(NSDictionary *result))reply;
- (void)refresh;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
