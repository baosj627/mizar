#import "MizarInput.h"
#import <Lynx/LynxPropsProcessor.h>
#import <Lynx/LynxBackgroundManager.h>
#import <Lynx/LynxColorUtils.h>
#import <Lynx/LynxConverter+UI.h>

// Attributes arrive as CSS strings, whereas styles may already be packed
// ARGB. XElement's UIColor converter only accepts the latter. Preserve each
// input's own default so resetting the attribute restores the SDK appearance.
static void MizarSetPlaceholderColor(LynxUIBaseInput *input, id value, BOOL reset, UIColor * __strong *initial) {
  if (!*initial) *initial = input.placeholderAttrs[NSForegroundColorAttributeName];
  UIColor *color = nil;
  if (!reset && [value isKindOfClass:NSString.class]) color = [LynxColorUtils convertNSStringToUIColor:value];
  else if (!reset && [value isKindOfClass:NSNumber.class]) color = [LynxConverter toUIColor:value];
  input.placeholderAttrs[NSForegroundColorAttributeName] = color ?: *initial;
}

// Reapply the SDK's own decoration, rather than painting an opaque UIView
// background over its gradient/border layers. Pinned XElement can retain the
// previous UIKit layer color when a live scoped theme changes its CSS color.
static void MizarRefreshInputDecoration(LynxUI *ui, UIColor * __strong *previous, BOOL *initialized) {
  UIColor *next = ui.backgroundManager.backgroundColor;
  if (*initialized && (*previous == next || [*previous isEqual:next])) return;
  *initialized = YES;
  *previous = next;
  [ui.backgroundManager applyEffect:YES];
}

@interface MizarInput () {
  UIColor *_mizarPaintedBackground;
  UIColor *_mizarPlaceholderDefault;
  BOOL _mizarDecorationInitialized;
}
@end

@implementation MizarInput
LYNX_PROP_SETTER("placeholder-color", setMizarPlaceholderColor, id) {
  MizarSetPlaceholderColor(self, value, requestReset, &_mizarPlaceholderDefault);
}
- (void)propsDidUpdate {
  [super propsDidUpdate];
  MizarRefreshInputDecoration(self, &_mizarPaintedBackground, &_mizarDecorationInitialized);
}
LYNX_PROP_SETTER("value", setMizarValue, NSString *) {
  NSString *text = requestReset ? @"" : (value ?: @"");
  if (![[self getText] isEqualToString:text]) [self setTextValue:text];
}
LYNX_PROP_SETTER("controlledvalue", setMizarControlledValue, NSString *) {
  NSString *text = requestReset ? @"" : (value ?: @"");
  if (![[self getText] isEqualToString:text]) [self setTextValue:text];
}
@end

@interface MizarTextarea () {
  UIColor *_mizarPaintedBackground;
  UIColor *_mizarPlaceholderDefault;
  BOOL _mizarDecorationInitialized;
}
@end

@implementation MizarTextarea
LYNX_PROP_SETTER("placeholder-color", setMizarPlaceholderColor, id) {
  MizarSetPlaceholderColor(self, value, requestReset, &_mizarPlaceholderDefault);
}
- (void)propsDidUpdate {
  [super propsDidUpdate];
  MizarRefreshInputDecoration(self, &_mizarPaintedBackground, &_mizarDecorationInitialized);
}
@end
