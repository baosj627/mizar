#import <UIKit/UIKit.h>
#import "MizarWindowControlPolicy.h"
NS_ASSUME_NONNULL_BEGIN
@class MizarWindowControls;
// Implemented only by the current native viewport controller. These optional
// overrides preserve the host's original UIKit policy when a lease is released.
@protocol MizarOwnedWindowController <NSObject>
@property(nonatomic,strong,nullable) NSNumber *mizarStatusStyle;
@property(nonatomic,strong,nullable) NSNumber *mizarStatusHidden;
@property(nonatomic,strong,nullable) NSNumber *mizarOrientationMask;
@property(nonatomic,strong,nullable) MizarWindowControls *mizarWindowControls;
- (BOOL)mizarWindowForeground;
- (BOOL)mizarWindowAlive;
- (void)mizarWindowChanged;
@end
@interface MizarWindowControls : NSObject
+ (nullable instancetype)forViewport:(nullable UIView *)viewport;
- (BOOL)ownsViewport:(nullable UIView *)viewport;
- (MizarWindowPolicyOwner *)owner;
- (void)background;
- (void)retire;
@end
NS_ASSUME_NONNULL_END
