#import <UIKit/UIKit.h>

// 形态归属当前窗口场景，不写入业务的方向租约，也不根据尺寸推断设备型号。
@protocol MizarFoldOrientationSource <NSObject>
@property(nonatomic, readonly) BOOL mizarFoldPortraitOnly;
@optional
@property(nonatomic, copy, readonly) NSString *mizarFoldPosture;
@end

NS_INLINE NSString *MizarWindowFoldPosture(UIWindowScene *scene) {
  id<MizarFoldOrientationSource> owner = (id)scene.delegate;
  return [owner respondsToSelector:@selector(mizarFoldPosture)] ? owner.mizarFoldPosture : nil;
}

// Compare the enclosing window (not a pane or keyboard-resized content view).
// A tall window alone does not distinguish a fully open inner display from its cover.
NS_INLINE BOOL MizarFullyOpenPortraitWindow(UIWindowScene *scene, CGFloat width, CGFloat height) {
  return width > 0 && height > width && [MizarWindowFoldPosture(scene) isEqual:@"fullyOpen"];
}

NS_INLINE BOOL MizarFoldPortraitOnly(UIWindowScene *scene) {
  id<MizarFoldOrientationSource> owner = (id)scene.delegate;
  return [owner respondsToSelector:@selector(mizarFoldPortraitOnly)] && owner.mizarFoldPortraitOnly;
}

// 只扩展本窗口默认的竖屏方向。不能根据横宽比猜测铰链，也不能扩展页面主动申请的方向。
NS_INLINE UIInterfaceOrientationMask MizarFoldDefaultOrientationMask(UIWindowScene *scene, UIInterfaceOrientationMask baseline) {
  if (MizarFoldPortraitOnly(scene)) return UIInterfaceOrientationMaskPortrait;
  NSString *posture = MizarWindowFoldPosture(scene);
  if ((baseline & UIInterfaceOrientationMaskPortrait) &&
      ([posture isEqual:@"fullyOpen"] || [posture isEqual:@"partiallyOpen"]) &&
      [NSBundle.mainBundle.infoDictionary[@"MizarUnfoldedPortraitUpsideDown"] boolValue])
    return baseline | UIInterfaceOrientationMaskPortraitUpsideDown;
  return baseline;
}

NS_INLINE UIInterfaceOrientationMask MizarDeclaredOrientationMask(NSDictionary *info, UIUserInterfaceIdiom idiom) {
  NSArray *names = (idiom == UIUserInterfaceIdiomPad ? info[@"UISupportedInterfaceOrientations~ipad"] : nil) ?: info[@"UISupportedInterfaceOrientations"];
  UIInterfaceOrientationMask mask = 0;
  if (![names isKindOfClass:NSArray.class]) return 0;
  for (NSString *name in names) {
    if ([name isEqual:@"UIInterfaceOrientationPortrait"]) mask |= UIInterfaceOrientationMaskPortrait;
    else if ([name isEqual:@"UIInterfaceOrientationLandscapeLeft"]) mask |= UIInterfaceOrientationMaskLandscapeLeft;
    else if ([name isEqual:@"UIInterfaceOrientationLandscapeRight"]) mask |= UIInterfaceOrientationMaskLandscapeRight;
    else if ([name isEqual:@"UIInterfaceOrientationPortraitUpsideDown"]) mask |= UIInterfaceOrientationMaskPortraitUpsideDown;
  }
  return mask;
}
