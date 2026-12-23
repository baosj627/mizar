#import <UIKit/UIKit.h>
#import <AVFoundation/AVFoundation.h>
NS_ASSUME_NONNULL_BEGIN
FOUNDATION_EXPORT UIView * _Nullable MizarResolveVideoSurface(id owner, NSString *token);
FOUNDATION_EXPORT void MizarBindVideoSurface(UIView *surface, AVPlayer * _Nullable player, void(^ _Nullable invalidated)(void));
FOUNDATION_EXPORT void MizarEmitVideoSurfaceEvent(UIView *surface, NSDictionary *detail);
FOUNDATION_EXPORT void MizarSetVideoSurfaceFit(UIView *surface, NSString *fit);
NS_ASSUME_NONNULL_END
