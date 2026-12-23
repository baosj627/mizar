#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
FOUNDATION_EXPORT NSDictionary *_Nullable MizarBundleResumeSnapshot(id value);
@interface MizarBundleBootGate : NSObject
@property(nonatomic) BOOL frontendReady, layoutReady, requiresFrontend;
@property(nonatomic, readonly) BOOL confirmed;
- (void)resetRequiringFrontend:(BOOL)required;
- (BOOL)displayAt:(double)timestamp visible:(BOOL)visible;
/// 仅配对本次启动确认后的真实后台周期，不把首次激活或权限弹窗当成回前台。
- (void)enteredBackground;
- (BOOL)consumeForegroundReturn;
@end
NS_ASSUME_NONNULL_END
