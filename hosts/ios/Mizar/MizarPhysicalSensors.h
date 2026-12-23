#import <UIKit/UIKit.h>
NS_ASSUME_NONNULL_BEGIN
@interface MizarPhysicalSensors:NSObject
+ (BOOL)handles:(NSString *)action;
- (instancetype)initWithView:(UIView *)view foreground:(BOOL(^)(void))foreground emit:(void(^)(NSDictionary *))emit;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)background;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
