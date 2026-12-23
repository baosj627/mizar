import { computed, onUnmounted, ref, watch } from '@mizar/vue';
import type { MzImageProps } from '../image.ts';
import { useNativeViewport } from '../native-viewport.ts';
import { useRenderAdmission } from '../render-admission.ts';

/** 保留原图片节点的尺寸；只有进入视口并获准渲染后，才让缓存/平台看到网络地址。 */
export function useImageAdmission(props: Readonly<MzImageProps>, native: boolean) {
  // H5 沿用原有图片源链路，不创建 App 曝光订阅、入场队列或额外生命周期。
  if (!native) return { imageProps: props, viewportAttrs: computed(() => ({})) };
  const lazy = () => native && props.lazyLoad !== false && /^(?:https?:)?\/\//i.test(props.src);
  const admitted = ref('');
  const viewport = useNativeViewport(lazy, { completed: () => admitted.value === props.src });
  const admission = useRenderAdmission();
  let alive = true, revision = 0;
  let cancelPending: (() => void) | undefined;
  function cancelQueued() { revision++; cancelPending?.(); cancelPending = undefined; }
  // 取消与清旧必须同步；新任务在同轮 props 更新结束后判断，避免先 src 后 lazyLoad 短暂回源。
  const stopSource = watch(() => props.src, () => {
    cancelQueued();
    admitted.value = '';
  }, { flush: 'sync' });
  const stopHidden = watch(() => viewport.visible.value, visible => {
    if (!visible) cancelQueued();
  }, { flush: 'sync' });
  const stop = watch(() => [props.src, props.lazyLoad, viewport.visible.value] as const, () => {
    cancelQueued();
    const generation = revision, original = props.src;
    // 已提交的同源图片离屏后保持，不因来回滚动卸载、重新下载或反复渐显。
    if (admitted.value === original) return;
    if (!lazy()) { admitted.value = original; return; }
    if (!viewport.visible.value) return;
    let started = false;
    const cancel = admission.enqueue(() => {
      started = true;
      if (!alive || revision !== generation || props.src !== original || !viewport.visible.value) return;
      cancelPending = undefined;
      admitted.value = original;
    });
    if (!started) cancelPending = cancel;
  }, { immediate: true });
  onUnmounted(() => {
    alive = false; revision++;
    stop(); stopSource(); stopHidden(); cancelPending?.(); cancelPending = undefined;
  });
  // 不改缓存控制器的 Taro/Web 语义，也不把 cache/lazy 等框架属性泄露给原生节点。
  const imageProps: Readonly<MzImageProps> = {
    get src() { return admitted.value; },
    get cache() { return props.cache; },
    get cacheMaxCount() { return props.cacheMaxCount; },
    get cacheMaxAge() { return props.cacheMaxAge; },
  };
  return { imageProps, viewportAttrs: computed(() => native ? viewport.attrs.value : {}) };
}

