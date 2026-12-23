<script setup lang="ts">
import { computed, useAttrs } from '@mizar/vue';
import { MzView } from '@mizar/ui-platform';
import { useWindowInfo } from './use-window-info.ts';
import { useConsumedSafeArea, provideConsumedSafeArea } from './safe-area.ts';
import type { SafeAreaEdge } from './safe-area.ts';
import { renderStyle } from './render-style.ts';
defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<{ edges?: SafeAreaEdge[]; /** @internal 仅 MzNavbar 的顶部控件使用。 */ navbarEdgeGap?: boolean }>(), { edges: () => ['top', 'right', 'bottom', 'left'] });
const info = useWindowInfo(); const consumed = useConsumedSafeArea();
const attrs = useAttrs();
const edges = computed(() => [...new Set(props.edges)].filter(edge => ['top', 'right', 'bottom', 'left'].includes(edge)));
const style = computed(() => Object.fromEntries(['top', 'right', 'bottom', 'left'].map(edge => [`padding${edge[0].toUpperCase()}${edge.slice(1)}`, `${edges.value.includes(edge as SafeAreaEdge) && !consumed.value.includes(edge as SafeAreaEdge) ? info.value?.safeAreaInsets?.[edge as SafeAreaEdge] ?? 0 : 0}px`])));
provideConsumedSafeArea(() => [...new Set([...consumed.value, ...edges.value])]);
function surfaceStyle() { return renderStyle([
  style.value,
  // #ifdef H5
  // 物理 inset 可能已由 MzPage 消费；导航只在自己负责的 padding 上再补宿主算出的差额。
  props.navbarEdgeGap && edges.value.includes('top') ? { paddingTop: style.value.paddingTop === '0px'
    ? 'var(--mizar-h5-nav-edge-gap, 0px)'
    : `calc(${style.value.paddingTop} + var(--mizar-h5-nav-edge-gap, 0px))` } : undefined,
  // #endif
  attrs.style,
]); }
</script>
<template><MzView v-bind="$attrs" class="mz-safe-area" :style="surfaceStyle()"><slot /></MzView></template>
<style lang="scss">.mz-safe-area { display: flex; flex-direction: column; box-sizing: border-box; }</style>
