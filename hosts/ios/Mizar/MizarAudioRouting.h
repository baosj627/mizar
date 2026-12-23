#import <AVFoundation/AVFoundation.h>
NS_ASSUME_NONNULL_BEGIN
@protocol MizarAudioRoutingOwner <NSObject>
- (BOOL)routingSessionOwned;
- (BOOL)activeRoutingRecorder:(nullable NSString *)contextId;
@end
@interface MizarAudioRouting:NSObject
+ (NSArray<NSString *> *)operations;
+ (BOOL)handles:(NSString *)action;
- (instancetype)initWithOwner:(id<MizarAudioRoutingOwner>)owner foreground:(BOOL(^)(void))foreground events:(void(^)(NSDictionary *))events;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (BOOL)restorePreferredInput;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
