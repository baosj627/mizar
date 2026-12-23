#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
/** Installation-owned configured target keys; no caller-provided URL or scheme. */
@interface MizarAppLauncher:NSObject
- (instancetype)initWithForeground:(BOOL(^)(void))foreground;
+ (BOOL)handles:(NSString *)action;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
