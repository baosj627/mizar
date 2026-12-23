#import <UIKit/UIKit.h>
#import "MizarFoldOrientation.h"

/** 当前视图在物理右边允许安放竖栏的空间。普通横屏刘海不等同于系统竖栏。 */
NS_INLINE NSDictionary *MizarTrailingBarRegion(UIView *view) {
#if __has_include(<UIKit/UIVerticalBarEdge.h>)
  if (@available(iOS 27.1, *)) {
    if (!view.window) return nil;
    CGSize size = view.window.bounds.size;
    if (MizarFullyOpenPortraitWindow(view.window.windowScene, size.width, size.height)) return nil;
    UIVerticalBarEdge edge = view.traitCollection.verticalBarEdge;
    BOOL rtl = view.effectiveUserInterfaceLayoutDirection == UIUserInterfaceLayoutDirectionRightToLeft;
    BOOL recommendedRight = edge == (rtl ? UIVerticalBarEdgeLeading : UIVerticalBarEdgeTrailing);
    if (!recommendedRight) return nil;
    // UIKit 的 bar region 只给这条边留顶部/底部安全距，而非把整个页面向左挤。
    CGFloat extent = 58;
    UIEdgeInsets bar = [view edgeInsetsForLayoutRegion:[UIViewLayoutRegion layoutRegionForBarOnEdge:UIRectEdgeRight extent:extent]];
    CGFloat top = MAX(0, bar.top), bottom = MAX(0, bar.bottom), right = MAX(0, bar.right);
    if (!isfinite(top) || !isfinite(bottom) || !isfinite(right)) return nil;
    return @{@"top":@(top), @"bottom":@(bottom), @"right":@(right), @"extent":@(extent)};
  }
#endif
  return nil;
}
