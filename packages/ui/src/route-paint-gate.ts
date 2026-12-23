import { mz } from '@mizar/core';

/** 未默认启用的内部实验。仅显式路由根创建；未知/旧基座保留普通 View，迟到回执不能重挂。 */
export function readRoutePaintGate(android: boolean, allowed: boolean): boolean {
  let candidate = false;
  // #ifdef APP-ANDROID
  candidate = __MIZAR_TARGET__ === 'lynx' && android === true && allowed === true;
  // #endif
  if (!candidate) return false;
  try { return mz.getCapabilities().features.androidRoutePaintGateV1 === true; }
  catch { return false; }
}

export const ROUTE_PAINT_GATE_TAG = 'mizar-route-view';
