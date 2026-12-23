#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
typedef void (^MizarWindowPolicyDone)(NSString * _Nullable error);
@protocol MizarWindowPolicyPort <NSObject>
- (BOOL)alive;
- (BOOL)foreground;
- (BOOL)supported:(NSString *)field;
- (BOOL)supportsOrientation:(NSString *)mode;
- (BOOL)immediateRotation;
- (NSDictionary *)bars;
- (NSDictionary *)baselineBars;
- (id _Nullable)orientationBaseline;
- (NSString * _Nullable)orientation;
- (NSString * _Nullable)orientationPolicy;
- (void)applyBars:(NSDictionary *)fields done:(MizarWindowPolicyDone)done;
- (void)applyOrientation:(id)value done:(MizarWindowPolicyDone)done;
@end
@class MizarWindowPolicyOwner;
@interface MizarWindowControlPolicy : NSObject
+ (NSArray<NSString *> *)operations;
- (instancetype)initWithPort:(id<MizarWindowPolicyPort>)port;
- (MizarWindowPolicyOwner *)owner;
- (void)background;
- (void)retire;
@end
@interface MizarWindowPolicyOwner : NSObject
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)dispose;
// Native-private physical retirement. Success is an observed/no-owned-work
// proof for this original owner only; CANCELLED retains unknown obligations.
- (void)disposeWithReply:(nullable void(^)(NSDictionary *result))reply;
@end
NS_ASSUME_NONNULL_END
