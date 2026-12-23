#import <UIKit/UIKit.h>
NS_ASSUME_NONNULL_BEGIN
@interface MizarScreenPrivacy : NSObject
+ (BOOL)handles:(NSString *)action;
- (instancetype)initWithView:(UIView *)view foreground:(BOOL(^)(void))foreground emit:(void(^)(NSDictionary *event))emit;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *receipt))reply;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
