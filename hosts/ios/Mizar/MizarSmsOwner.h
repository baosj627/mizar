#import <UIKit/UIKit.h>
NS_ASSUME_NONNULL_BEGIN
/** Presents a user-controlled Messages composer; never sends SMS itself. */
@interface MizarSmsOwner : NSObject
- (instancetype)initWithViewport:(UIView *)viewport;
- (void)invoke:(NSDictionary *)arguments presenter:(UIViewController * _Nullable)presenter reply:(void (^)(NSDictionary *result))reply;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
