#import <Foundation/Foundation.h>
@interface MizarLocalNotifications : NSObject
- (instancetype)initWithClick:(void(^)(NSDictionary *event))click;
+ (BOOL)handles:(NSString *)action;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)dispose;
@end
