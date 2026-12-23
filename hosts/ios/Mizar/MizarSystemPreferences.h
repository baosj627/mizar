#import <UIKit/UIKit.h>
#import "MizarSystemPreferencesOwner.h"
NS_ASSUME_NONNULL_BEGIN
@interface MizarSystemPreferences : NSObject
- (instancetype)initWithViewport:(UIView *)viewport emit:(void (^)(NSDictionary *event))emit;
- (void)invoke:(NSString *)action arguments:(NSDictionary *)arguments reply:(void (^)(NSDictionary *result))reply;
- (void)dispose;
- (nullable NSNumber *)currentFontScale;
@end
NS_ASSUME_NONNULL_END
