#import <UIKit/UIKit.h>
NS_ASSUME_NONNULL_BEGIN
typedef void (^MizarMapLocationPort)(NSString *action,NSDictionary *args,void (^reply)(NSDictionary *result));
@interface MizarMapOwner:NSObject
+ (NSArray<NSString *> *)operations;
- (instancetype)initWithViewport:(UIView *)viewport location:(MizarMapLocationPort)location;
- (instancetype)initWithViewport:(UIView *)viewport location:(MizarMapLocationPort)location emit:(void (^)(NSDictionary *event))emit;
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(void (^)(NSDictionary *result))reply;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
