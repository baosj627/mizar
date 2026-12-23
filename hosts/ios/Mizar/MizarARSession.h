#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
/** System ARKit only. Query never starts a camera or requests permission. */
@interface MizarARSession : NSObject
+ (BOOL)handles:(NSString *)action;
+ (BOOL)supported;
- (instancetype)initWithViewport:(UIView *)viewport active:(BOOL(^)(void))active;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)dispose;
@end
