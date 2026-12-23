#import "MizarAccessibility.h"
#import "MizarSceneLifecycle.h"
#include <math.h>

static NSString *MizarAnnouncementText(NSDictionary *args) {
  if (![args isKindOfClass:NSDictionary.class] || args.count != 1 || ![args[@"text"] isKindOfClass:NSString.class]) return nil;
  NSString *text = args[@"text"];
  if (text.length < 1 || text.length > 1024 || ![text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet].length) return nil;
  NSData *data = [text dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:NO];
  if (!data || data.length > 4096 || [text rangeOfString:@"[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f\\x7f-\\x9f]" options:NSRegularExpressionSearch].location != NSNotFound) return nil;
  return [text copy];
}
static NSDictionary *AccessibilityFailure(NSString *code) { return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Accessibility operation unavailable."}}; }
static void AccessibilityReply(void (^reply)(NSDictionary *), NSDictionary *result) { @try { if (reply) reply(result); } @catch (NSException *error) { (void)error; } }
@interface MizarAccessibility ()
@property(nonatomic, weak) UIView *viewport;
@property(nonatomic, copy) NSNumber *(^fontScale)(void);
@property(nonatomic, assign) BOOL disposed;
@end
@implementation MizarAccessibility
+ (NSArray<NSString *> *)operations { return @[@"getAccessibilityInfo",@"announceForAccessibility"]; }
- (instancetype)initWithViewport:(UIView *)viewport fontScale:(NSNumber *(^)(void))fontScale { if ((self = [super init])) { self.viewport = viewport; self.fontScale = fontScale; } return self; }
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply {
  if (self.disposed) { AccessibilityReply(reply, AccessibilityFailure(@"CANCELLED")); return; }
  if (!self.viewport) { AccessibilityReply(reply, AccessibilityFailure(@"UNSUPPORTED")); return; }
  if (![args isKindOfClass:NSDictionary.class] || ![MizarAccessibility.operations containsObject:action]) { AccessibilityReply(reply, AccessibilityFailure(@"INVALID_ARGUMENT")); return; }
  if ([action isEqual:@"getAccessibilityInfo"]) {
    if (args.count) { AccessibilityReply(reply, AccessibilityFailure(@"INVALID_ARGUMENT")); return; }
    NSNumber *scale = self.fontScale ? self.fontScale() : nil;
    id fontScale = [scale isKindOfClass:NSNumber.class] && isfinite(scale.doubleValue) && scale.doubleValue > 0 && scale.doubleValue <= 10 ? scale : (id)NSNull.null;
    AccessibilityReply(reply, @{@"data":@{@"screenReaderEnabled":@(UIAccessibilityIsVoiceOverRunning()),@"accessibilityEnabled":NSNull.null,@"touchExplorationEnabled":NSNull.null,@"spokenFeedbackEnabled":NSNull.null,@"fontScale":fontScale,@"source":@"ios-accessibility",@"timestamp":@((long long)(NSDate.date.timeIntervalSince1970 * 1000))}}); return;
  }
  NSString *text = MizarAnnouncementText(args);
  if (!text) { AccessibilityReply(reply, AccessibilityFailure(@"INVALID_ARGUMENT")); return; }
  if (!MizarSceneIsActive(self.viewport)) { AccessibilityReply(reply, AccessibilityFailure(@"CANCELLED")); return; }
  if (!UIAccessibilityIsVoiceOverRunning()) { AccessibilityReply(reply, AccessibilityFailure(@"UNSUPPORTED")); return; }
  UIAccessibilityPostNotification(UIAccessibilityAnnouncementNotification, text);
  // This is the synchronous request only, not AnnouncementDidFinish, reading,
  // delivery to a listener, or a separately owned text-to-speech synthesizer.
  AccessibilityReply(reply, @{@"data":@{@"dispatched":@YES}});
}
- (void)dispose { self.disposed = YES; self.viewport = nil; self.fontScale = nil; }
@end
