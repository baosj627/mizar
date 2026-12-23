<script setup lang="ts">
import { computed, useAttrs } from '@mizar/vue';
import { MzView } from '@mizar/ui-platform';
import { useWindowInfo } from './use-window-info.ts';
import type { SafeAreaEdge } from './safe-area.ts';
import { provideConsumedSafeArea, useConsumedSafeArea } from './safe-area.ts';
import { providePageNavbarLayout } from './page-navbar-layout.ts';
import { provideNodePage } from './node-context.ts';
import type { MizarError } from '@mizar/core';
import { useNavigationRenderer } from './use-navigation-renderer.ts';
import { renderStyle } from './render-style.ts';
const props = withDefaults(defineProps<{ safeArea?: SafeAreaEdge[] | false }>(), { safeArea: () => ['top', 'right', 'bottom', 'left'] });
defineOptions({ inheritAttrs: false });
const emit = defineEmits<{ unavailable: [error: MizarError] }>();
const info = useWindowInfo();
const inheritedSafeArea = useConsumedSafeArea();
const navbarLayout = providePageNavbarLayout(inheritedSafeArea);
const safeEdges = computed(() => props.safeArea === false ? [] : props.safeArea);
const attrs = useAttrs(); const background = useNavigationRenderer('background', true, typeof attrs.id === 'string' ? attrs.id : undefined);
provideNodePage(info, error => emit('unavailable', error as MizarError));
provideConsumedSafeArea(() => [...new Set([...inheritedSafeArea.value, ...safeEdges.value, ...(navbarLayout.transfersTop.value ? ['top' as const] : [])])]);
const pageStyle = computed(() => {
  const insets = info.value?.safeAreaInsets;
  const inset = (edge: SafeAreaEdge) => insets && safeEdges.value.includes(edge) && !inheritedSafeArea.value.includes(edge) && !(edge === 'top' && navbarLayout.transfersTop.value) ? insets[edge] : 0;
  let height = info.value ? `${info.value.windowHeight}px` : '100%';
  // #ifdef MP-ALIPAY
  // During reLaunch the native transparent title can report the previous,
  // shorter window before its WebView expands. Let the rendering viewport
  // own page height so a missed resize cannot strand the footer above it.
  height = '100vh';
  // #endif
  return {
    height,
    paddingTop: `${inset('top')}px`, paddingRight: `${inset('right')}px`,
    paddingBottom: `${inset('bottom')}px`, paddingLeft: `${inset('left')}px`,
  };
});
function surfaceStyle() { return renderStyle([pageStyle.value, attrs.style, background.state.value.backgroundColor ? { backgroundColor: background.state.value.backgroundColor } : {}]); }
</script>
<template><MzView v-bind="$attrs" :id="background.id" :flatten="false" class="mz-page" :style="surfaceStyle()"><slot /></MzView></template>
<style lang="scss">
@use './theme' as theme;
@use './utilities';
.mz-page { position: relative; display: flex; flex-direction: column; width: 100%; background-color: theme.$color-background; box-sizing: border-box; overflow: hidden; color: theme.$color-text; }
</style>
