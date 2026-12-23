#import "MizarBackGestureState.h"
#include <math.h>

@interface MizarBackGestureState ()
@property(nonatomic) BOOL enabled;
@property(nonatomic) NSUInteger revision, sequence, activeID;
@property(nonatomic, copy) NSString *pageKey, *activePageKey;
@property(nonatomic) double width, progress;
@end

@implementation MizarBackGestureState
+ (BOOL)acceptsStartX:(double)x width:(double)width {
  return isfinite(x) && isfinite(width) && width > 0 && x >= 0 && x < fmin(44.0, width);
}
+ (BOOL)shouldBeginWithTranslationX:(double)x y:(double)y velocityX:(double)velocityX y:(double)velocityY {
  if (!isfinite(x) || !isfinite(y) || !isfinite(velocityX) || !isfinite(velocityY)) return NO;
  // UIPan has already crossed UIKit's movement slop here. Preserve its initial
  // direction instead of rejecting a slow/paused drag because velocity is zero.
  if (fabs(x) + fabs(y) > .5) return x > 0 && x > fabs(y) * 1.1;
  return velocityX > 0 && velocityX > fabs(velocityY) * 1.1;
}
- (instancetype)init { if ((self = [super init])) _pageKey = @""; return self; }
- (BOOL)tracking { return self.activeID > 0; }
- (NSDictionary *)packet:(NSString *)phase {
  return @{@"phase":phase, @"gestureId":@(self.activeID), @"progress":@(self.progress), @"edge":@"left", @"pageKey":self.activePageKey};
}
- (NSDictionary *)configureEnabled:(BOOL)enabled pageKey:(NSString *)pageKey revision:(NSUInteger)revision {
  if (revision <= self.revision) return nil;
  NSDictionary *cancelled = nil;
  if (!enabled || ![self.pageKey isEqualToString:pageKey]) cancelled = [self cancel];
  self.revision = revision; self.pageKey = pageKey; self.enabled = enabled;
  return cancelled;
}
- (void)updateTranslation:(double)translation {
  if (isfinite(translation)) self.progress = fmin(1, fmax(0, translation / self.width));
}
- (NSDictionary *)beginWithTranslation:(double)translation width:(double)width {
  if (!self.enabled || !self.pageKey.length || self.tracking || !isfinite(width) || width <= 0 || !isfinite(translation)) return nil;
  self.activeID = ++self.sequence; self.activePageKey = self.pageKey; self.width = width;
  self.progress = 0; [self updateTranslation:translation];
  return [self packet:@"start"];
}
- (NSDictionary *)progressWithTranslation:(double)translation {
  if (!self.tracking) return nil;
  [self updateTranslation:translation];
  return [self packet:@"progress"];
}
- (NSDictionary *)endWithTranslation:(double)translation velocity:(double)velocity {
  if (!self.tracking) return nil;
  [self updateTranslation:translation];
  // 松手后按位移与短时间速度投射决定完成；轻快短滑无需拖过三分之一屏。
  // 保留最小真实位移和反向速度保护，轻点/误抖不能触发返回。
  double projectedTranslation = translation + fmax(0, velocity) * .20;
  BOOL commit = isfinite(translation) && isfinite(velocity) && velocity >= -120 &&
    translation >= 16 && (self.progress >= .25 || projectedTranslation >= self.width * .25);
  NSDictionary *event = [self packet:commit ? @"commit" : @"cancel"];
  self.activeID = 0; self.activePageKey = nil; // Clear before JS can synchronously disable the recognizer.
  return event;
}
- (NSDictionary *)cancel {
  if (!self.tracking) return nil;
  NSDictionary *event = [self packet:@"cancel"];
  self.activeID = 0; self.activePageKey = nil;
  return event;
}
- (NSDictionary *)reset {
  NSDictionary *event = [self cancel];
  self.enabled = NO; self.revision = 0; self.pageKey = @"";
  return event;
}
@end
