export { default as MzView } from './primitives/MzView.vue';
export { default as MzMaterialBackdrop } from './primitives/LynxMaterialBackdrop.vue';
export { default as MzText } from './primitives/MzText.vue';
export { default as MzButton } from './primitives/LynxButton.vue';
export { default as MzInput } from './primitives/LynxInput.vue';
export { default as MzTextarea } from './primitives/LynxTextarea.vue';
export { default as MzScroll } from './primitives/LynxScroll.vue';
export { default as MzImage } from './primitives/LynxImage.vue';
export { default as MzSliderControl } from './primitives/LynxSliderControl.vue';
export { default as MzSignatureControl } from './primitives/LynxSignatureControl.vue';
export { default as MzGestureSurface } from './primitives/LynxGestureSurface.vue';
export { default as MzCameraControl } from './primitives/LynxCameraControl.vue';
export { default as MzVideoControl } from './primitives/LynxVideoControl.vue';
export { default as MzSvgaControl } from './primitives/LynxSvgaControl.vue';
export { default as MzSwiperControl } from './primitives/LynxSwiperControl.vue';
export { default as MzSwipeControl } from './primitives/LynxSwipeControl.vue';
export { default as MzVisibilityControl } from './primitives/LynxVisibilityControl.vue';
export { default as MzPortalSurface } from './primitives/LynxPortalSurface.vue';
// UI-private; deliberately absent from the public index.ts.
import { queryLynxRects } from './primitives/scroll-query.ts';
import type { ScrollQuerySignal } from './scroll-owner.ts';
export function queryUiRects(ids: string[], signal?: ScrollQuerySignal, _ancestorId?: string, space?: 'visual') {
  return queryLynxRects(ids, signal, space);
}
export { canQueryLynxRects as canQueryUiRects } from './primitives/scroll-query.ts';
