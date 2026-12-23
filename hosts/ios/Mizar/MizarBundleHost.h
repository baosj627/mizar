#import <UIKit/UIKit.h>
@class LynxView;
@class MizarBundleHost;
@protocol MizarBundleHostDelegate <NSObject>
- (LynxView *)bundleCurrentView;
- (UIView *)bundleContainer;
- (BOOL)bundleHostVisible;
- (void)rebuildBundleView;
#if DEBUG
- (void)bundleDevelopmentRendered;
- (BOOL)bundleDevelopmentFailed;
#endif
@end
@interface MizarBundleHost : NSObject
- (instancetype)initWithDelegate:(id<MizarBundleHostDelegate>)delegate;
+ (instancetype)hostForPorts:(id)ports;
+ (instancetype)startupHostForPorts:(id)ports;
- (void)bindPorts:(id)ports view:(LynxView *)view;
- (void)showColdLoading;
@property(nonatomic, readonly) BOOL allowsUpdates;
- (void)started:(LynxView *)view;
- (void)firstScreen:(LynxView *)view;
- (void)failed:(LynxView *)view;
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply;
- (void)dispose;
#if DEBUG
- (void)setDevelopmentMode:(BOOL)development;
- (void)reloadDevelopmentBundle;
#endif
@end
