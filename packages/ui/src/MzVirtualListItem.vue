<script setup lang="ts">
import { inject, type Ref } from '@mizar/vue';
import { useCompatElement } from './virtual-list/element.ts';
import { compatVirtualListKey } from './virtual-list/native-list.ts';
import { VirtualDataContent, type VirtualDataRenderer, type VirtualDataRow } from './virtual-list/data-row.ts';
// #ifdef APP
import { computed, onBeforeUpdate, onUnmounted, onUnload, shallowRef, useAttrs, watch } from '@mizar/vue';
import { compatNativeListKey, compatNativeListToken, compatNativeRowPermanent, type CompatNativeListContext } from './virtual-list/native-list.ts';
// #endif
defineOptions({ name: 'MzVirtualListItem', inheritAttrs: false });
const props = defineProps<{
  placeholderClass?: string;
  /** Android 回收行精确主轴尺寸（逻辑 px）。与 estimated-main-axis-size-px 不同，它约束占位和内容。 */
  fixedMainAxisSizePx?: number;
  dataRow?: VirtualDataRow;
  dataRenderer?: VirtualDataRenderer;
}>();
const virtual = inject<Ref<boolean> | undefined>(compatVirtualListKey, undefined);
const { element, renderAttrs, exposed } = useCompatElement('list-item');
defineExpose(exposed);
// #ifdef APP
declare const SystemInfo: { readonly platform?: string } | undefined;
const native = inject<CompatNativeListContext | undefined>(compatNativeListKey, undefined), attrs = useAttrs();
const present = shallowRef(false);
// 自然高度行的实测值只供下次回收生成占位。布局回执不应再次触发行和业务插槽渲染。
let measuredHeight: number | undefined;
const lazy = shallowRef(false), rowToken = shallowRef(''), visibleConfirmation = shallowRef('');
let registeredKey = '', unregister: (() => void) | undefined, alive = true;
function syncNativeRow() {
  const enabled = !!native?.enabled.value && !compatNativeRowPermanent(attrs);
  const key = String(attrs['item-key'] ?? attrs.itemKey ?? '');
  if (!alive || enabled === lazy.value && key === registeredKey && rowToken.value) return;
  unregister?.(); unregister = undefined; registeredKey = key; present.value = false; measuredHeight = undefined;
  lazy.value = enabled; rowToken.value = compatNativeListToken('row'); visibleConfirmation.value = '';
  if (enabled && native) {
    const token = rowToken.value;
    unregister = native.register(token, key || token,
      value => { if (alive && rowToken.value === token) present.value = value; },
      sequence => { if (alive && rowToken.value === token) visibleConfirmation.value = `${token}:${sequence}`; },
      () => String(renderAttrs().id ?? ''));
  }
}
// 行注册早于 native props/insert，首帧请求即使早于 mounted 也不会丢失。
watch(() => [native?.enabled.value, attrs['item-key'], attrs.itemKey, attrs.recyclable, attrs.header, attrs.footer], syncNativeRow, { immediate: true, flush: 'sync' });
onBeforeUpdate(syncNativeRow);
function stop() { if (!alive) return; alive = false; unregister?.(); unregister = undefined; present.value = false; }
onUnload(stop); onUnmounted(stop);
const contentVisible = computed(() => !lazy.value || present.value);
let contentRevision = 0;
// 原生行 token 在回收中保持稳定，但每轮内容挂载的布局回执不能跨轮复用。
watch(contentVisible, () => { contentRevision++; }, { flush: 'sync' });
function call(listener: unknown, event: unknown): void {
  if (Array.isArray(listener)) listener.forEach(value => call(value, event));
  else if (typeof listener === 'function') listener(event);
}
let layoutKey: { token: string; revision: number; listener: unknown; horizontal: boolean; fixed?: number } | undefined;
let layoutHandler: ((event: any) => void) | undefined;
let placeholderStyle: Record<string, unknown> | undefined;
function stableAxisStyle(style: Record<string, unknown> | undefined, horizontal: boolean, height: number) {
  const next = { ...style, [horizontal ? 'width' : 'height']: height + 'px' };
  const keys = Object.keys(next);
  const previousKeys = placeholderStyle ? Object.keys(placeholderStyle) : [];
  // shorthand/longhand 的覆盖关系与声明顺序有关，不能只比较值。
  if (!placeholderStyle || keys.length !== previousKeys.length || keys.some((key, index) => key !== previousKeys[index] || placeholderStyle![key] !== next[key])) placeholderStyle = next;
  return placeholderStyle;
}
function nativeAttrs() {
  const value = renderAttrs();
  if (!lazy.value) return { ...value, ref: element };
  const size = props.fixedMainAxisSizePx;
  const fixed = typeof size === 'number' && Number.isFinite(size) && size > 0 && size <= 1000000
    && typeof SystemInfo !== 'undefined' && SystemInfo?.platform === 'Android' ? size : undefined;
  if (fixed !== undefined) {
    // 同一行可在自然高度和固定高度之间切换；旧实测值不能在恢复自然高度后复活。
    measuredHeight = undefined;
    value['estimated-main-axis-size-px'] = fixed;
  }
  const listener = value.onLayoutchange ?? value.bindlayoutchange; delete value.bindlayoutchange;
  const token = rowToken.value, measuresContent = contentVisible.value, revision = contentRevision;
  const horizontal = !!native?.horizontal?.();
  // 父列表的无关更新不能给每个离屏行重绑事件；仍按内容代次隔离迟到布局回调。
  if (fixed !== undefined && typeof listener !== 'function' && !Array.isArray(listener)) {
    // 不向原生订阅布局事件，旧自然高度的回执也立即失效。
    layoutKey = undefined;
    layoutHandler = undefined;
    delete value.onLayoutchange;
  } else if (!layoutKey || layoutKey.token !== token || layoutKey.revision !== revision ||
      layoutKey.listener !== listener || layoutKey.horizontal !== horizontal || layoutKey.fixed !== fixed) {
    layoutKey = { token, revision, listener, horizontal, fixed };
    const currentLayout = layoutKey;
    layoutHandler = (event: any) => {
      if (!alive || layoutKey !== currentLayout || rowToken.value !== token || contentRevision !== revision) return;
      if (fixed === undefined && measuresContent && contentVisible.value) {
        const height = Number(horizontal ? event?.detail?.width : event?.detail?.height);
        if (Number.isFinite(height) && height > 0 && height <= 1000000) measuredHeight = height;
      }
      call(listener, event);
    };
  }
  if (layoutHandler) value.onLayoutchange = layoutHandler;
  if (fixed !== undefined || !measuresContent) {
    const estimate = Number(value['estimated-main-axis-size-px'] ?? value.estimatedMainAxisSizePx ?? value['estimated-height-px']);
    const height = fixed ?? measuredHeight ?? (Number.isFinite(estimate) && estimate > 0 ? Math.min(10000, estimate) : native?.estimate() ?? 120);
    value.style = stableAxisStyle(value.style, horizontal, height);
  }
  return { ...value, ref: element, 'item-key': registeredKey || rowToken.value,
    'mizar-lazy': true, 'mizar-list-row-token': rowToken.value, 'mizar-list-visible-confirmation': visibleConfirmation.value,
    class: !measuresContent && props.placeholderClass ? [value.class, props.placeholderClass] : value.class };
}
// #endif
</script>
<template>
<!-- #ifdef APP -->
<list-item v-bind="nativeAttrs()"><slot v-if="contentVisible"><VirtualDataContent v-if="dataRow && dataRenderer" :row="dataRow" :renderer="dataRenderer" /></slot></list-item>
<!-- #else -->
<view v-if="virtual" ref="element" v-bind="renderAttrs()" class="mz-compat-list__virtual-item" :style="[renderAttrs().style, { minHeight: '1px', flexShrink: 0 }]"><slot><VirtualDataContent v-if="dataRow && dataRenderer" :row="dataRow" :renderer="dataRenderer" /></slot></view>
<template v-else>
<!-- #ifdef H5 -->
<list-item ref="element" v-bind="renderAttrs()"><slot><VirtualDataContent v-if="dataRow && dataRenderer" :row="dataRow" :renderer="dataRenderer" /></slot></list-item>
<!-- #endif -->
<!-- #ifdef MP -->
<view ref="element" v-bind="renderAttrs()"><slot><VirtualDataContent v-if="dataRow && dataRenderer" :row="dataRow" :renderer="dataRenderer" /></slot></view>
<!-- #endif -->
</template>
<!-- #endif -->
</template>
