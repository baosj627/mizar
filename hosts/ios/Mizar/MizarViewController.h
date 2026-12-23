#import <UIKit/UIKit.h>
#import "MizarWindowControls.h"
@class MizarCameraPorts;
@interface MizarViewController : UIViewController<MizarOwnedWindowController>
+ (void)trimInitializedLynxForSystemMemoryWarning;
@property(nonatomic,strong,nullable) NSNumber *mizarStatusStyle;
@property(nonatomic,strong,nullable) NSNumber *mizarStatusHidden;
@property(nonatomic,strong,nullable) NSNumber *mizarOrientationMask;
@property(nonatomic,strong,nullable) MizarWindowControls *mizarWindowControls;
- (NSDictionary *)keyboardInfo;
- (void)disconnectHost;
// Bootstrap-only bridge; the exact originating runtime must own the current Lynx view.
- (BOOL)ownsBackGesturePorts:(MizarCameraPorts *)ports;
- (BOOL)configureBackGestureForPorts:(MizarCameraPorts *)ports enabled:(BOOL)enabled pageKey:(NSString *)pageKey revision:(NSUInteger)revision;
- (void)retireBackGestureForPorts:(MizarCameraPorts *)ports;
@end
