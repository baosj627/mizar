#import <Foundation/Foundation.h>
@interface MizarImageCache:NSObject
+ (void)configureRendererMemoryBudget;
- (instancetype)initWithActive:(BOOL(^)(void))active;
+ (BOOL)handles:(NSString *)action;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)dispose;
@end
