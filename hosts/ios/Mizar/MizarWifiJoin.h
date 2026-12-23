#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
@protocol MizarWifiJoinSource <NSObject>
- (void)applySSID:(NSString *)ssid security:(NSString *)security passphrase:(nullable NSString *)passphrase completion:(void (^)(NSString * _Nullable code))completion;
@end
@interface MizarWifiJoin : NSObject
+ (BOOL)handles:(NSString *)action;
- (instancetype)initWithForeground:(BOOL (^)(void))foreground alive:(BOOL (^)(void))alive;
- (instancetype)initWithSource:(id<MizarWifiJoinSource>)source foreground:(BOOL (^)(void))foreground alive:(BOOL (^)(void))alive;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply;
- (BOOL)pendingSystemAction;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
