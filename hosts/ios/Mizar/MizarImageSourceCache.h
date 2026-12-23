#import <Foundation/Foundation.h>

/** Private component-source cache. It is independent of the renderer cache. */
@interface MizarImageSourceCache : NSObject
+ (NSArray<NSString *> *)operations;
- (instancetype)initWithActive:(BOOL (^)(void))active;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply;
- (void)dispose;
@end
