<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs } = __mizarUseRpxRenderer();

import { nextTick, onHide, onShow, onReady, onMounted, onUnmounted, ref, shallowRef, useAttrs, useOptionalPageContext, watch } from '@mizar/vue';
import { initialScrollOffset, readScrollTop } from '../scroll.ts';
import type { MzScrollProps, MzScrollToOptions } from '../scroll.ts';
import { provideScrollOwner, scrollNodeId } from '../scroll-owner.ts';
import { canQueryTaroRects, queryTaroRects } from './taro-scroll-query.ts';
import { taroAccessibilityAttrs } from '../taro-ui-accessibility.mjs';
import type { MizarError } from '@mizar/core';
import { usePublicScroll } from '../use-public-scroll.ts';
import { bindTaroScrollSnapshot } from './taro-scroll-snapshot.ts';
import { createTaroNativeScroll } from './taro-native-scroll.ts';
defineOptions({ inheritAttrs: false });
const props = defineProps<MzScrollProps>();
const initialTop = initialScrollOffset(props.initialScrollTop);
const emit = defineEmits<{ scroll: [event: unknown]; unavailable: [error: MizarError] }>();
const requestedTop = ref(initialTop); const animated = ref<boolean | undefined>(); let currentTop = initialTop ?? 0; let revision = 0; let alive = true;
let mounted = false, pageReady = useOptionalPageContext()?.ready ?? true;
// Native offsets are observations, not Vue-controlled scroll commands. Echoing
// every event through scroll-top restarts native scrolling and can oscillate.
let observedTop = initialTop;
let command: { top: number; animated: boolean; dispatched: boolean } | undefined;
const scrollElement = shallowRef<unknown>(); let stopSnapshot: (() => void) | undefined;
const attrs = useAttrs(); const internalId = scrollNodeId(); const originId = scrollNodeId('origin');
const contentId = scrollNodeId('content'); const publicMode = props.scrollId !== undefined;
function unavailable(error: unknown) { if (alive && (error as MizarError)?.code !== 'CANCELLED') emit('unavailable', error as MizarError); }
const measurement = provideScrollOwner((ids, signal) => { const root = typeof attrs.id === 'string' ? attrs.id : internalId; return queryTaroRects([root, originId, ...ids], signal, publicMode ? root : undefined); }, scrollTo, initialTop ?? 0, { trackScrollActivity: true });
const propertyEnabled = ref(true);
const native = createTaroNativeScroll(() => typeof attrs.id === 'string' ? attrs.id : internalId, {
  enabled: () => !measurement.inputLocked.value,
  async applyScroll(options) {
    if (options.top !== undefined) requestedTop.value = options.top;
    animated.value = options.animated === true;
    await nextTick();
  },
  async applyEnabled(value) { propertyEnabled.value = value; await nextTick(); },
});
watch(measurement.inputLocked, locked => { void native.syncEnabled(!locked).catch(unavailable); }, { flush: 'sync' });
usePublicScroll(() => props.scrollId, measurement.owner, contentId, canQueryTaroRects, error => emit('unavailable', error));
function readyNative() {
  if (!alive || !mounted || !pageReady) return;
  void native.onNativeReady().then(() => { if (alive && revision === 0 && initialTop !== undefined) scrollTo({ top: initialTop, animated: false }); }).catch(unavailable);
}
onReady(() => { pageReady = true; readyNative(); });
onMounted(() => {
  mounted = true;
  stopSnapshot = bindTaroScrollSnapshot(scrollElement.value, () => command?.dispatched ? command.top : observedTop);
  readyNative();
});
onHide(() => { revision++; command = undefined; native.hide(); });
onShow(() => native.show());
function scroll(event: unknown) {
  if (!alive) return;
  currentTop = readScrollTop(event);
  observedTop = currentTop;
  measurement.scroll(event);
  // The hydrate snapshot preserves this position when a parent inserts BackTop
  // or redraws children. It sends no update solely because this event arrived.
  // 非动画命令也可能先收到排队的旧位置回执；只有真实抵达才能释放目标，避免祖先更新又写回旧位置。
  if (command?.dispatched && Math.abs(currentTop - command.top) < 0.5) {
    command = undefined;
    if (animated.value) animated.value = false;
  }
  emit('scroll', event);
}
function call(listener: unknown, event: unknown): void {
  if (Array.isArray(listener)) for (const item of listener) call(item, event);
  else if (typeof listener === 'function') listener(event);
}
function touchStart(event: unknown) {
  if (!alive) return;
  measurement.touchStart(event);
  native.touchStart();
  ++revision;
  if (command) { command = undefined; animated.value = false; requestedTop.value = observedTop; }
  call(attrs.onTouchstart ?? attrs.onTouchStart ?? attrs.bindtouchstart, event);
}
function touchEnd(event: unknown) {
  if (!alive) return;
  measurement.touchEnd(event);
  call(attrs.onTouchend ?? attrs.onTouchEnd ?? attrs.bindtouchend, event);
}
function touchCancel(event: unknown) {
  if (!alive) return;
  measurement.touchEnd();
  call(attrs.onTouchcancel ?? attrs.onTouchCancel ?? attrs.bindtouchcancel, event);
}
function scrollEnd(event: unknown) {
  if (!alive) return;
  const top = (event as { detail?: { scrollTop?: unknown } })?.detail?.scrollTop;
  // 超出边界的目标可能无法原样抵达；只有原生最终回执才能确认钳制后的实际位置。
  if (typeof top === 'number' && Number.isFinite(top) && top >= 0) {
    currentTop = observedTop = top;
    measurement.scroll(event, false);
    if (command?.dispatched) { command = undefined; animated.value = false; }
  }
  measurement.scrollEnd();
  call(attrs.onScrollend ?? attrs.onScrollEnd ?? attrs.bindscrollend, event);
}
function scrollAttrs() {
  const output: Record<string, any> = { ...taroAccessibilityAttrs(attrs) };
  for (const key of ['bindtouchstart', 'bindtouchend', 'bindtouchcancel', 'bindscrollend', 'onTouchStart', 'onTouchEnd', 'onTouchCancel', 'onScrollEnd']) delete output[key];
  Object.assign(output, { 'mizar-native-scroll': true, onTouchstart: touchStart, onTouchend: touchEnd, onTouchcancel: touchCancel, onScrollend: scrollEnd });
  if (requestedTop.value !== undefined) output['scroll-top'] = requestedTop.value;
  return output;
}
function scrollTo(options: MzScrollToOptions) {
  if (!alive) return false;
  const version = ++revision; const top = initialScrollOffset(options.top) ?? 0;
  const nextCommand = { top, animated: !!options.animated, dispatched: false };
  command = nextCommand;
  requestedTop.value = currentTop; animated.value = !!options.animated;
  void nextTick(() => { if (alive && version === revision) {
    requestedTop.value = top;
    void native.scrollTo({ top, animated: !!options.animated }).then(() => {
      if (alive && version === revision && command === nextCommand) nextCommand.dispatched = true;
    }, error => { if (command === nextCommand) command = undefined; unavailable(error); });
  } });
  return true;
}
onUnmounted(() => { alive = false; revision++; command = undefined; native.dispose(); stopSnapshot?.(); });
defineExpose({ scrollTo });
</script>
<template><scroll-view ref="scrollElement" :id="internalId" v-bind="__mizarRpxAttrs(scrollAttrs())" class="mz-scroll" :scroll-y="propertyEnabled && !measurement.inputLocked.value" :scroll-with-animation="animated ?? $attrs['scroll-with-animation']" @scroll="scroll"><view v-if="publicMode" :id="contentId" class="mz-scroll__content"><view :id="originId" class="mz-scroll__origin" /><slot /></view><template v-else><view :id="originId" class="mz-scroll__origin" /><slot /></template></scroll-view></template>
<style lang="scss">.mz-scroll { width: 100%; flex: 1; min-height: 0; height: 100%; }</style>
<style lang="scss">.mz-scroll__origin { width: 100%; height: 0; min-height: 0; flex-shrink: 0; }</style>
<style lang="scss">.mz-scroll__content { width: 100%; min-height: 100%; display: flex; flex-direction: column; flex-shrink: 0; }</style>
