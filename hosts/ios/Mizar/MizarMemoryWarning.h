#import <UIKit/UIKit.h>
NS_ASSUME_NONNULL_BEGIN
@interface MizarMemoryWarning:NSObject
+ (NSArray<NSString *> *)operations;
- (instancetype)initWithEmit:(void(^)(NSDictionary *))emit;
- (void)invoke:(NSString *)action arguments:(NSDictionary *)arguments reply:(void(^)(NSDictionary *))reply;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
