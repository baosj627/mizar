#import "MizarMaterialUI.h"
#import "MizarControlBackdrop.h"
#import <Lynx/LynxPropsProcessor.h>

typedef NS_ENUM(NSInteger, MizarMaterialMode) {
  MizarMaterialModeUnknown, MizarMaterialModeSolid, MizarMaterialModeBlur, MizarMaterialModeGlass
};

// 主图上的白色图标用深色底，导航 Dock 的深色图标用浅色底；不模糊前景图标。
@interface MizarControlBackdrop : UIView
- (instancetype)initWithFrame:(CGRect)frame light:(BOOL)light;
@property(nonatomic, readonly) BOOL light;
@property(nonatomic) BOOL dock;
@property(nonatomic) BOOL liveGlass;
@property(nonatomic, strong) UIVisualEffectView *surface;
@property(nonatomic) MizarMaterialMode mode;
@end

@implementation MizarControlBackdrop
- (instancetype)initWithFrame:(CGRect)frame {
  return [self initWithFrame:frame light:NO];
}
- (instancetype)initWithFrame:(CGRect)frame light:(BOOL)light {
  if ((self = [super initWithFrame:frame])) {
    _light = light;
    self.userInteractionEnabled = NO;
    self.accessibilityElementsHidden = YES;
    self.isAccessibilityElement = NO;
    _surface = [[UIVisualEffectView alloc] initWithEffect:nil];
    _surface.userInteractionEnabled = NO;
    _surface.overrideUserInterfaceStyle = light ? UIUserInterfaceStyleLight : UIUserInterfaceStyleDark;
    _surface.clipsToBounds = YES;
#if __IPHONE_OS_VERSION_MAX_ALLOWED >= 260000
    if (@available(iOS 26.0, *)) _surface.cornerConfiguration = UICornerConfiguration.capsuleConfiguration;
#endif
    [self addSubview:_surface];
  }
  return self;
}
- (void)layoutSubviews {
  [super layoutSubviews];
  self.surface.frame = self.bounds;
  // UIKit owns the glass silhouette and its optical rim. Do not mask the
  // effect a second time on the Lynx owner or write through its corner policy.
  if (!(self.dock && self.mode == MizarMaterialModeGlass))
    self.surface.layer.cornerRadius = MIN(CGRectGetWidth(self.bounds), CGRectGetHeight(self.bounds)) / 2;
}
- (void)setDock:(BOOL)dock {
  if (_dock == dock) return;
  _dock = dock;
  self.mode = MizarMaterialModeUnknown;
  [self refreshMaterial];
}
- (void)setLiveGlass:(BOOL)liveGlass {
  if (_liveGlass == liveGlass) return;
  _liveGlass = liveGlass;
  self.mode = MizarMaterialModeUnknown;
  [self refreshMaterial];
}
- (void)didMoveToWindow {
  [super didMoveToWindow];
  NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
  [center removeObserver:self];
  if (self.window) {
    for (NSNotificationName name in @[UIAccessibilityReduceTransparencyStatusDidChangeNotification,
          UIAccessibilityDarkerSystemColorsStatusDidChangeNotification, NSProcessInfoPowerStateDidChangeNotification]) {
      [center addObserver:self selector:@selector(materialPreferenceChanged:) name:name object:nil];
    }
  }
  [self refreshMaterial];
}
- (void)materialPreferenceChanged:(NSNotification *)notification {
  if (NSThread.isMainThread) { [self refreshMaterial]; return; }
  dispatch_async(dispatch_get_main_queue(), ^{ [self refreshMaterial]; });
}
- (void)refreshMaterial {
  MizarMaterialMode next = MizarMaterialModeSolid;
  if (self.window && !UIAccessibilityIsReduceTransparencyEnabled() &&
      !UIAccessibilityDarkerSystemColorsEnabled() && !NSProcessInfo.processInfo.lowPowerModeEnabled) {
    next = MizarMaterialModeBlur;
#if __IPHONE_OS_VERSION_MAX_ALLOWED >= 260000
    if (@available(iOS 26.0, *)) next = MizarMaterialModeGlass;
#endif
  }
  if (next == self.mode) return;
  self.mode = next;
  self.surface.clipsToBounds = !(self.dock && next == MizarMaterialModeGlass);
  [self setNeedsLayout];
  // 系统关闭透明度以后没有玻璃高光；仍然要在白纸背景上区分操作区域。
  self.surface.layer.borderWidth = next == MizarMaterialModeSolid && self.light ? 1 : 0;
  self.surface.layer.borderColor = [UIColor colorWithWhite:0 alpha:0.20].CGColor;
  self.surface.backgroundColor = next == MizarMaterialModeSolid ? [UIColor colorWithWhite:self.light ? 0.98 : 0.16 alpha:1] : UIColor.clearColor;
  if (next == MizarMaterialModeSolid) { self.surface.effect = nil; return; }
#if __IPHONE_OS_VERSION_MAX_ALLOWED >= 260000
  if (@available(iOS 26.0, *)) {
    if (next == MizarMaterialModeGlass) {
      UIGlassEffect *glass = [UIGlassEffect effectWithStyle:UIGlassEffectStyleRegular];
      if (self.dock) {
        // 玻璃仅属于按钮组，不画白边或再盖颜色，由系统折射 Dock 的静态色阶。
        self.surface.cornerConfiguration = UICornerConfiguration.capsuleConfiguration;
      } else {
        glass.tintColor = self.light ? [UIColor colorWithWhite:1 alpha:0.12]
                                    : [UIColor colorWithWhite:0.07 alpha:(self.liveGlass ? 0.22 : 0.42)];
      }
      self.surface.effect = glass;
      return;
    }
  }
#endif
  self.surface.effect = [UIBlurEffect effectWithStyle:self.light ? UIBlurEffectStyleSystemMaterialLight : UIBlurEffectStyleSystemMaterialDark];
}
@end

void MizarInstallControlBackdrop(UIView *owner) {
  MizarControlBackdrop *background = [[MizarControlBackdrop alloc] initWithFrame:owner.bounds];
  background.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
  // UIButton can lazily insert its symbol at index 0 after the first layout.
  // Keep the material strictly below all foreground glyphs regardless of insertion order.
  background.layer.zPosition = -1;
  [owner insertSubview:background atIndex:0];
}

@implementation MizarMaterialUI
- (UIView *)createView { return [[MizarControlBackdrop alloc] initWithFrame:CGRectZero]; }
LYNX_PROP_SETTER("live-glass", setLiveGlass, BOOL) {
  ((MizarControlBackdrop *)self.view).liveGlass = !requestReset && value;
}
- (BOOL)shouldHitTest:(CGPoint)point withEvent:(UIEvent *)event { return NO; }
@end

@implementation MizarLightMaterialUI
- (UIView *)createView { return [[MizarControlBackdrop alloc] initWithFrame:CGRectZero light:YES]; }
LYNX_PROP_SETTER("dock-glass", setDockGlass, BOOL) {
  ((MizarControlBackdrop *)self.view).dock = !requestReset && value;
}
@end
