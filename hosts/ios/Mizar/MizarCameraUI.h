#import <UIKit/UIKit.h>
#import <Lynx/LynxUI.h>
#import "MizarImageProcessor.h"

NS_ASSUME_NONNULL_BEGIN
@protocol MizarCameraFiles <MizarImageFiles>
- (void)cameraDiscardFile:(NSString *)identifier url:(nullable NSURL *)url;
@end
/** One host view/runtime only. No process-wide file ownership registry. */
@interface MizarCameraPorts : NSObject
@property(nonatomic, weak) UIView *viewport;
@property(nonatomic, weak, nullable) UIView *rootViewport;
@property(nonatomic, weak, nullable) id<MizarCameraFiles> files;
- (void)invoke:(NSString *)action arguments:(NSDictionary *)arguments reply:(void (^)(NSDictionary *))reply;
- (void)closeForHostHidden;
- (void)dispose;
@end
@interface MizarCameraUI : LynxUI<UIView *>
@end
NS_ASSUME_NONNULL_END
