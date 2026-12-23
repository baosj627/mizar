#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
/** This port is one actual asynchronous NEHotspotNetwork query; not a scanner. */
@protocol MizarWifiSource <NSObject>
- (void)fetch:(void(^)(NSDictionary * _Nullable network))completion;
@end
@interface MizarWifi:NSObject
- (instancetype)initWithForeground:(BOOL(^)(void))foreground;
- (instancetype)initWithSource:(id<MizarWifiSource>)source foreground:(BOOL(^)(void))foreground;
+ (BOOL)handles:(NSString *)action;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)dispose;
- (void)background;
@end
NS_ASSUME_NONNULL_END
