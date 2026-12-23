#import <UIKit/UIKit.h>
#import "MizarFoldOrientation.h"
#if __has_include(<UIKit/UIViewReservedRegion.h>)
#import <UIKit/UIViewReservedRegion.h>
#endif

// Publish active, window-local occlusion frames for compositors. These are not
// extra edge insets. Only the open portrait inner display publishes a top row.
NS_INLINE NSDictionary *MizarWindowBarGeometry(UIView *view, BOOL hasTrailingBar) {
#if __has_include(<UIKit/UIViewReservedRegion.h>)
  if (@available(iOS 27.1, *)) {
    CGRect bounds = view.bounds;
    if (!view.window || CGRectIsEmpty(bounds)) return nil;
    CGSize size = view.window.bounds.size;
    BOOL openPortrait = MizarFullyOpenPortraitWindow(view.window.windowScene, size.width, size.height);
    if (!openPortrait && !hasTrailingBar) return nil;
    NSMutableDictionary *geometry = [NSMutableDictionary dictionary];
    if (openPortrait) {
      CGFloat extent = 48;
      UIEdgeInsets insets = [view edgeInsetsForLayoutRegion:[UIViewLayoutRegion layoutRegionForBarOnEdge:UIRectEdgeTop extent:extent]];
      if (isfinite(insets.left) && isfinite(insets.right) && isfinite(insets.top) &&
          insets.left >= 0 && insets.right >= 0 && insets.top >= 0 &&
          insets.left + insets.right < CGRectGetWidth(bounds) && insets.top + extent <= CGRectGetHeight(bounds))
        geometry[@"topBarRegion"] = @{@"left":@(insets.left), @"top":@(insets.top), @"right":@(insets.right), @"extent":@(extent)};
      else if (!hasTrailingBar) return nil;
    }
    NSMutableArray *rects = [NSMutableArray array];
    for (UIViewReservedRegion *region in [view reservedRegionsOfKind:UIViewReservedRegionKind.occlusionRegionKind]) {
      if (!region.isActive) continue;
      // UIKit's frame is already in this view's coordinates and includes its interaction margins.
      CGRect frame = region.frame;
      if (!isfinite(frame.origin.x) || !isfinite(frame.origin.y) || !isfinite(frame.size.width) || !isfinite(frame.size.height) || CGRectIsEmpty(frame)) continue;
      CGRect rect = CGRectIntersection(bounds, frame);
      if (CGRectIsNull(rect) || CGRectIsEmpty(rect)) continue;
      rect = CGRectOffset(rect, -CGRectGetMinX(bounds), -CGRectGetMinY(bounds));
      [rects addObject:@{@"left":@(CGRectGetMinX(rect)), @"top":@(CGRectGetMinY(rect)),
                         @"right":@(CGRectGetMaxX(rect)), @"bottom":@(CGRectGetMaxY(rect))}];
    }
    geometry[@"safeAreaOcclusions"] = rects;
    return geometry;
  }
#endif
  return nil;
}
