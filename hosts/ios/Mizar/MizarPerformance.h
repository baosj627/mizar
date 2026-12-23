#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
@interface MizarPerformance:NSObject
+ (NSArray<NSString *> *)operations;
- (instancetype)initWithAlive:(BOOL(^)(void))alive foreground:(BOOL(^)(void))foreground emit:(void(^)(NSDictionary *))emit;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)background;
- (void)foreground;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
