#import <Lynx/LynxUI.h>

/// A non-interactive optical layer; its only Lynx child is the explicitly declared page backdrop.
@interface MizarDockExtensionUI : LynxUI<UIView *> @end
FOUNDATION_EXPORT BOOL MizarSupportsDockExtension(void);
