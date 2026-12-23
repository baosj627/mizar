#import <UIKit/UIKit.h>

// The owner view, not an arbitrary key window, determines the scene. System
// permission sheets may make it inactive without putting the host in background.
NS_INLINE UIWindowScene *MizarSceneForView(UIView *view) {
  UIWindowScene *scene = view.window.windowScene;
  return scene && [UIApplication.sharedApplication.connectedScenes containsObject:scene] ? scene : nil;
}
NS_INLINE BOOL MizarSceneIsForeground(UIView *view) {
  UIWindowScene *scene = MizarSceneForView(view);
  return scene && (scene.activationState == UISceneActivationStateForegroundActive || scene.activationState == UISceneActivationStateForegroundInactive);
}
NS_INLINE BOOL MizarSceneIsActive(UIView *view) {
  UIWindowScene *scene = MizarSceneForView(view);
  return scene && scene.activationState == UISceneActivationStateForegroundActive;
}
NS_INLINE BOOL MizarSceneNotificationOwnsView(NSNotification *notification, UIView *view) {
  return notification.object && notification.object == view.window.windowScene;
}
