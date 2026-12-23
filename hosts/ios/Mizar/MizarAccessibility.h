#import <UIKit/UIKit.h>
@interface MizarAccessibility : NSObject
+ (NSArray<NSString *> *)operations;
- (instancetype)initWithViewport:(UIView *)viewport fontScale:(NSNumber *(^)(void))fontScale;
- (void)invoke:(NSString *)action arguments:(NSDictionary *)arguments reply:(void (^)(NSDictionary *))reply;
- (void)dispose;
@end
