#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN
/** Private native worker and SQLite engine. Pages call the mz.xxx facade. */
@interface MizarNativeTasks : NSObject
+ (NSArray<NSString *> *)operations;
+ (BOOL)handles:(NSString *)action;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *result))reply;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
