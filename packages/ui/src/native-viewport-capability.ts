import { mz } from '@mizar/core';

export function isAndroidHost(): boolean {
  let android = false;
  // #ifdef APP-ANDROID
  android = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'lynx';
  // #endif
  return android;
}

/** Android 和 iOS 的 uiappear/uidisappear 已按节点 sign 注册。 */
export function usesViewportEventIdentity(): boolean {
  let ios = false;
  // #ifdef APP-IOS
  ios = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'lynx';
  // #endif
  return ios || isAndroidHost();
}

/** Internal experiment; stable hosts do not advertise it. Pick once per mounted node. */
export function supportsAttachedViewport(): boolean {
  if (!isAndroidHost()) return false;
  try { return mz.canIUse('image.androidAttachedIntersectionV1'); }
  catch { return false; }
}
