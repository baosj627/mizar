#import <UIKit/UIKit.h>
NS_ASSUME_NONNULL_BEGIN
/** 来源 Scene 拥有的固定地图路线入口；不接受任意 URL，不读取当前位置。 */
@interface MizarMapNavigation : NSObject
+ (NSArray<NSString *> *)operations;
+ (BOOL)handles:(NSString *)action;
- (instancetype)initWithViewport:(UIView *)viewport;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)background;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
