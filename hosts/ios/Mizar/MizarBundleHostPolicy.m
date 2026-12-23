#import "MizarBundleHostPolicy.h"
#include <CoreFoundation/CoreFoundation.h>
#include <math.h>
NSDictionary *MizarBundleResumeSnapshot(id value) {
  if (![value isKindOfClass:NSDictionary.class] || [value count] != (value[@"state"] ? 5 : 4) || ![value[@"v"] isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)value[@"v"]) == CFBooleanGetTypeID() || ![value[@"v"] isEqual:@1] || ![value[@"appId"] isKindOfClass:NSString.class] || [value[@"appId"] length] == 0 || [value[@"appId"] length] > 256 || ![value[@"environment"] isKindOfClass:NSString.class] || [value[@"environment"] length] == 0 || [value[@"environment"] length] > 64 || ![value[@"stack"] isKindOfClass:NSArray.class]) return nil;
  NSArray *stack = value[@"stack"]; if (stack.count < 1 || stack.count > 50) return nil;
  NSMutableArray *entries = [NSMutableArray array];
  for (NSDictionary *entry in stack) {
    if (![entry isKindOfClass:NSDictionary.class] || entry.count != (entry[@"pane"] ? 2 : 1) || ![entry[@"url"] isKindOfClass:NSString.class]) return nil;
    NSString *url = entry[@"url"]; if (url.length > 4096 || ![url hasPrefix:@"/"] || [url hasPrefix:@"//"] || [url rangeOfCharacterFromSet:[NSCharacterSet characterSetWithCharactersInString:@"#\\"]].location != NSNotFound || [url rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location != NSNotFound) return nil;
    NSString *pane = entry[@"pane"]; if (pane && ![@[@"auto", @"single", @"detail"] containsObject:pane]) return nil;
    [entries addObject:pane ? @{@"url":[url copy], @"pane":[pane copy]} : @{@"url":[url copy]}];
  }
  NSMutableDictionary *result = [@{@"v":@1, @"appId":[value[@"appId"] copy], @"environment":[value[@"environment"] copy], @"stack":entries.copy} mutableCopy];
  if (value[@"state"]) {
    NSDictionary *state = value[@"state"]; if (![state isKindOfClass:NSDictionary.class] || state.count > 16) return nil;
    NSMutableDictionary *cloned = [NSMutableDictionary new];
    for (NSString *key in state) {
      id item = state[key]; if (![key isKindOfClass:NSString.class] || key.length < 1 || key.length > 64 || [key rangeOfString:@"^[A-Za-z0-9_.:-]+$" options:NSRegularExpressionSearch].location == NSNotFound || ![item isKindOfClass:NSString.class] || [item lengthOfBytesUsingEncoding:NSUTF8StringEncoding] > 1024) return nil;
      cloned[[key copy]] = [item copy];
    }
    NSData *encoded = [NSJSONSerialization dataWithJSONObject:cloned options:NSJSONWritingWithoutEscapingSlashes error:nil]; if (!encoded || encoded.length > 8192) return nil;
    result[@"state"] = cloned.copy;
  }
  NSData *encoded = [NSJSONSerialization dataWithJSONObject:result options:NSJSONWritingWithoutEscapingSlashes error:nil]; return encoded && encoded.length <= 65536 ? result.copy : nil;
}
@interface MizarBundleBootGate ()
@property(nonatomic) double lastTimestamp;
@property(nonatomic) NSUInteger frames;
@property(nonatomic) BOOL confirmed;
@property(nonatomic) BOOL backgrounded;
@end
@implementation MizarBundleBootGate
- (void)resetRequiringFrontend:(BOOL)required { self.frontendReady = NO; self.layoutReady = NO; self.requiresFrontend = required; self.frames = 0; self.lastTimestamp = 0; self.confirmed = NO; self.backgrounded = NO; }
- (void)enteredBackground { self.backgrounded = self.confirmed; }
- (BOOL)consumeForegroundReturn {
  BOOL returned = self.backgrounded;
  self.backgrounded = NO;
  return returned;
}
- (BOOL)displayAt:(double)timestamp visible:(BOOL)visible {
  if (self.confirmed) return NO;
  if (!visible || !self.layoutReady || (self.requiresFrontend && !self.frontendReady)) { self.frames = 0; self.lastTimestamp = 0; return NO; }
  if (!isfinite(timestamp) || timestamp <= 0 || timestamp <= self.lastTimestamp) return NO;
  self.lastTimestamp = timestamp; if (++self.frames < 2) return NO; self.confirmed = YES; return YES;
}
@end
