<script setup lang="ts">
import { nextTick, onMounted } from '@mizar/vue';
import { useCompatElement } from './element.ts';
import { provideScrollOwner, scrollNodeId } from '../scroll-owner.ts';
// #ifndef MP
import { queryLynxRects } from '../primitives/scroll-query.ts';
// #endif
// #ifdef MP
import { useTaroCompatRefresher } from './taro-refresh.ts';
import { queryTaroRects } from '../primitives/taro-scroll-query.ts';
// #endif
defineOptions({ inheritAttrs: false });
// Set at construction: existing nonvirtual/horizontal surfaces keep their layout.
const props = defineProps<{ virtual?: boolean }>();
const { element, renderAttrs, exposed, setScrollEnabled } = useCompatElement('scroll-view');
const originId = scrollNodeId('compat-origin');
const measurement = props.virtual ? provideScrollOwner((ids, signal) => {
  const targets = [String(renderAttrs().id), originId, ...ids];
  // #ifdef MP
  return queryTaroRects(targets, signal);
  // #else
  return queryLynxRects(targets, signal);
  // #endif
}, options => {
  if (!element.value) return false;
  exposed.invoke({ method: 'scrollTo', params: { offset: options.top, smooth: !!options.animated } }).exec();
  if (!options.animated) measurement?.scroll({ detail: { scrollTop: options.top } }, false);
  return true;
}, 0, {
  // #ifdef MP
  trackScrollActivity: true,
  // #endif
}) : undefined;
function call(listener: unknown, event: unknown): void {
  if (Array.isArray(listener)) listener.forEach(item => call(item, event));
  else if (typeof listener === 'function') listener(event);
}
const sizes = new Map<string, string>();
function layoutChanged(event: any, node = 'content') {
  if (!measurement) return;
  const detail = event?.detail;
  const width = Number(detail?.width), height = Number(detail?.height);
  if (Number.isFinite(width) && Number.isFinite(height)) {
    const size = `${width}:${height}`;
    if (sizes.get(node) === size) return;
    sizes.set(node, size);
  }
  measurement.invalidate();
}
function virtualAttrs() {
  const attrs = renderAttrs();
  if (!measurement) return attrs;
  // #ifdef MP
  setScrollEnabled(!measurement.inputLocked.value && ![false, 'false', 0].includes(attrs['enable-scroll']));
  // #endif
  const listener = attrs.onScroll ?? attrs.bindscroll;
  delete attrs.bindscroll;
  const layoutListener = attrs.onLayoutchange ?? attrs.bindlayoutchange;
  delete attrs.bindlayoutchange;
  const output: Record<string, any> = { ...attrs, 'enable-scroll': !measurement.inputLocked.value && attrs['enable-scroll'] !== false,
    onScroll(event: unknown) { measurement.scroll(event); call(listener, event); },
    onLayoutchange(event: unknown) { layoutChanged(event, 'viewport'); call(layoutListener, event); } };
  // #ifdef MP
  const start = attrs.onTouchstart ?? attrs.onTouchStart ?? attrs.bindtouchstart;
  const end = attrs.onTouchend ?? attrs.onTouchEnd ?? attrs.bindtouchend;
  const cancel = attrs.onTouchcancel ?? attrs.onTouchCancel ?? attrs.bindtouchcancel;
  const ended = attrs.onScrollend ?? attrs.onScrollEnd ?? attrs.bindscrollend;
  for (const key of ['bindtouchstart', 'bindtouchend', 'bindtouchcancel', 'bindscrollend', 'onTouchStart', 'onTouchEnd', 'onTouchCancel', 'onScrollEnd']) delete output[key];
  output.onTouchstart = (event: unknown) => { measurement.touchStart(event); call(start, event); };
  output.onTouchend = (event: unknown) => { measurement.touchEnd(event); call(end, event); };
  output.onTouchcancel = (event: unknown) => { measurement.touchEnd(); call(cancel, event); };
  output.onScrollend = (event: unknown) => { measurement.scrollEnd(); call(ended, event); };
  // #endif
  return output;
}
onMounted(() => { if (measurement) void nextTick(() => measurement.invalidate()); });
// #ifdef MP
const scrollAttrs = useTaroCompatRefresher(virtualAttrs);
// #endif
defineExpose(exposed);
</script>
<template>
<!-- #ifndef MP -->
<scroll-view ref="element" v-bind="virtualAttrs()"><view v-if="props.virtual" class="mz-compat-scroll__content" :flatten="false" @layoutchange="layoutChanged"><view :id="originId" class="mz-compat-scroll__origin" :flatten="false" /><slot /></view><slot v-else /></scroll-view>
<!-- #endif -->
<!-- #ifdef MP -->
<scroll-view ref="element" v-bind="scrollAttrs()"><view v-if="props.virtual" class="mz-compat-scroll__content"><view :id="originId" class="mz-compat-scroll__origin" /><slot /></view><slot v-else /></scroll-view>
<!-- #endif -->
</template>
<style lang="scss">
.mz-compat-scroll__content { width: 100%; min-height: 100%; display: flex; flex-direction: column; flex-shrink: 0; }
.mz-compat-scroll__origin { width: 100%; height: 0; min-height: 0; flex-shrink: 0; }
</style>
