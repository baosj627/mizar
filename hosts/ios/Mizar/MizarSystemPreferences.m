#import "MizarSystemPreferences.h"
#import "MizarSceneLifecycle.h"
#include <math.h>

/** No key-window lookup, hit target or layout space; inherits this viewport only. */
@interface MizarPreferencesTraitProbe : UIView
@property(nonatomic, copy) void (^changed)(void);
@end
@implementation MizarPreferencesTraitProbe
- (void)traitCollectionDidChange:(UITraitCollection *)previous {
  [super traitCollectionDidChange:previous];
  if (self.changed) self.changed(); // iOS 15-compatible; no iOS 17 registration APIs.
}
- (void)didMoveToWindow { [super didMoveToWindow]; if (self.changed) self.changed(); }
@end
@interface MizarSystemPreferences ()
@property(nonatomic, weak) UIView *viewport;
@property(nonatomic, strong) MizarPreferencesTraitProbe *probe;
@property(nonatomic, strong) MizarSystemPreferencesOwner *owner;
@end
@implementation MizarSystemPreferences
- (NSDictionary *)snapshot {
  UIView *viewport = self.viewport; if (!viewport) return nil;
  UITraitCollection *traits = viewport.traitCollection;
  id theme = traits.userInterfaceStyle == UIUserInterfaceStyleDark ? @"dark" : traits.userInterfaceStyle == UIUserInterfaceStyleLight ? @"light" : (id)NSNull.null;
  NSString *language = [NSLocale.preferredLanguages.firstObject stringByReplacingOccurrencesOfString:@"_" withString:@"-"];
  if (language.length > 128 || [language rangeOfString:@"\\A[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*\\z" options:NSRegularExpressionSearch].location == NSNotFound) language = nil;
  NSString *region = [NSLocale.currentLocale.countryCode uppercaseString];
  if (region.length > 3 || [region rangeOfString:@"\\A(?:[A-Z]{2}|[0-9]{3})\\z" options:NSRegularExpressionSearch].location == NSNotFound) region = nil;
  NSTimeZone *zone = NSTimeZone.localTimeZone; NSString *name = zone.name;
  if (![@[@"UTC",@"GMT"] containsObject:name] && ![NSTimeZone.knownTimeZoneNames containsObject:name]) name = nil;
  NSInteger seconds = [zone secondsFromGMTForDate:NSDate.date];
  id offset = seconds % 60 == 0 && seconds >= -840 * 60 && seconds <= 840 * 60 ? @(seconds / 60) : (id)NSNull.null;
  CGFloat scale = [UIFont preferredFontForTextStyle:UIFontTextStyleBody compatibleWithTraitCollection:traits].pointSize / 17.0;
  return @{ @"theme":theme,@"language":language ?: (id)NSNull.null,@"region":region ?: (id)NSNull.null,@"timeZone":name ?: (id)NSNull.null,@"utcOffsetMinutes":offset,@"fontScale":isfinite(scale) && scale > 0 && scale <= 10 ? @(scale) : (id)NSNull.null,@"source":@"ios-traits",@"timestamp":@((long long)(NSDate.date.timeIntervalSince1970 * 1000)) };
}
- (instancetype)initWithViewport:(UIView *)viewport emit:(void (^)(NSDictionary *))emit {
  if ((self = [super init])) {
    self.viewport = viewport; __weak typeof(self) weakSelf = self;
    self.owner = [[MizarSystemPreferencesOwner alloc] initWithSnapshot:^NSDictionary * { return [weakSelf snapshot]; } ownsNotification:^BOOL(NSNotification *notification) {
      MizarSystemPreferences *owner = weakSelf; if (!owner.viewport) return NO;
      if ([notification.name isEqual:UISceneDidActivateNotification] || [notification.name isEqual:UISceneWillEnterForegroundNotification]) return MizarSceneNotificationOwnsView(notification,owner.viewport);
      return [@[NSCurrentLocaleDidChangeNotification,NSSystemTimeZoneDidChangeNotification,UIContentSizeCategoryDidChangeNotification] containsObject:notification.name];
    } names:@[NSCurrentLocaleDidChangeNotification,NSSystemTimeZoneDidChangeNotification,UIContentSizeCategoryDidChangeNotification,UISceneDidActivateNotification,UISceneWillEnterForegroundNotification] emit:emit];
    self.probe = [[MizarPreferencesTraitProbe alloc] initWithFrame:CGRectZero]; self.probe.hidden = YES; self.probe.userInteractionEnabled = NO; self.probe.isAccessibilityElement = NO;
    self.probe.changed = ^{ [weakSelf.owner refresh]; }; [viewport addSubview:self.probe];
  } return self;
}
- (void)invoke:(NSString *)action arguments:(NSDictionary *)arguments reply:(void (^)(NSDictionary *))reply { [self.owner invoke:action arguments:arguments reply:reply]; }
- (NSNumber *)currentFontScale { id value = [self snapshot][@"fontScale"]; return [value isKindOfClass:NSNumber.class] ? value : nil; }
- (void)dispose { [self.owner dispose]; self.probe.changed = nil; [self.probe removeFromSuperview]; self.probe = nil; self.viewport = nil; }
- (void)dealloc { _probe.changed = nil; [_probe removeFromSuperview]; [_owner dispose]; }
@end
