#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/** One runtime's real Foundation sockets. Call invoke/dispose on the main queue. */
@interface MizarSocketOwner : NSObject
+ (NSArray<NSString *> *)operations;
- (instancetype)initWithActive:(BOOL (^)(void))active emit:(void (^)(NSDictionary *event))emit;
- (void)invoke:(NSString *)action arguments:(NSDictionary *)arguments reply:(void (^)(NSDictionary *result))reply;
- (void)dispose;
@end

NS_ASSUME_NONNULL_END
