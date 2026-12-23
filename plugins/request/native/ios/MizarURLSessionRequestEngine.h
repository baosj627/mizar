#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/** Private runtime transport. Business code continues to call mz.request. */
@interface MizarURLSessionRequestEngine : NSObject
@property(nonatomic, copy, nullable) void (^streamEvent)(NSDictionary *event);
+ (BOOL)handles:(NSString *)action;
- (void)invoke:(NSString *)action
          args:(NSDictionary *)args
         reply:(void (^)(NSDictionary *result))reply;
- (void)dispose;
@end

NS_ASSUME_NONNULL_END
