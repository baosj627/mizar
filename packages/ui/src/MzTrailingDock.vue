<script setup lang="ts">
import { MzView } from '@mizar/ui-platform';
import { computed, provide } from '@mizar/vue';
import MzTrailingDockToolbar from './MzTrailingDockToolbar.vue';
import MzTabBar from './MzTabBar.vue';
import { useDockTabPresentation } from './trailing-dock-tabs.ts';
import { dockTabRowHeightKey, trailingDockMetrics, type TrailingDockLayout } from './trailing-dock-layout.ts';
import type { TrailingDockAction } from './trailing-dock-actions.ts';
const props = defineProps<{ layout: TrailingDockLayout; actions: readonly TrailingDockAction[]; integrated?: boolean }>();
const presentation = useDockTabPresentation();
const tabState = computed(() => presentation?.value?.owner.state());
// 分离式保留 integrated 的配色和行高预算，只让工具和页签分别锚定安全区两端。
let splitGlass = false;
// #ifdef APP-ANDROID || APP-HARMONY
splitGlass = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'lynx';
// #endif
const joined = computed(() => !splitGlass && props.integrated && !!props.actions.length && !!tabState.value && props.layout.continuousHeight !== undefined);
const tabHeight = computed(() => {
  const height = props.layout.tabRowHeight ?? trailingDockMetrics.tabHeight;
  const count = tabState.value?.items.length, available = props.layout.continuousHeight;
  if (!props.integrated || !count || !available) return height;
  // 按最多三个工具统一预留预算，但不渲染空位；过短的窗口不强行缩小点击区。
  const { groupInset, groupGap, actionHeight, minTabHeight } = trailingDockMetrics;
  const budget = available - 4 * groupInset - groupGap - 3 * actionHeight;
  return Math.min(height, Math.max(minTabHeight, Math.floor(budget / count)));
});
const top = computed(() => {
  const { top, continuousHeight, actionRowHeight = trailingDockMetrics.actionHeight } = props.layout;
  if (!joined.value || !continuousHeight) return top;
  const used = props.actions.length * actionRowHeight + (tabState.value?.items.length ?? 0) * tabHeight.value;
  return top + Math.max(0, continuousHeight - used - 4 * trailingDockMetrics.groupInset - 16);
});
const surface = computed(() => {
  if (!props.integrated) return undefined;
  if (splitGlass) return 'split';
  return joined.value ? 'joined' : 'panel';
});
const onTabSelect = computed(() => presentation?.value?.select);
const onTabReselect = computed(() => {
  const select = onTabSelect.value;
  return (value: string) => select?.(value, true);
});
provide(dockTabRowHeightKey, tabHeight);
const emit = defineEmits<{ select: [action: TrailingDockAction] }>();
</script>
<template>
  <!-- iOS Lynx 的 event-through 会沿祖先继承。仅空白间隔穿透，按钮及其图标必须参与命中。 -->
  <MzView class="mz-dock" :flatten="false" :event-through="false" :style="{ right: layout.right+'px', top: top+'px', bottom: layout.bottom+'px', width: layout.controlWidth+'px' }">
    <MzView v-if="joined" class="mz-dock__panel" :event-through="true" :user-interaction-enabled="false" :accessibility-element="false" aria-hidden="true" />
    <MzTrailingDockToolbar :actions="actions" :width="layout.controlWidth" :row-height="layout.actionRowHeight" :dock-surface="surface" @select="emit('select', $event)" />
    <MzView class="mz-dock__space" :event-through="true" :accessibility-element="false">
      <MzView v-if="joined" class="mz-dock__rule" :event-through="true" :accessibility-element="false" aria-hidden="true" />
    </MzView>
    <slot>
      <MzTabBar v-if="presentation && tabState" :key="presentation.id" dock :dock-surface="surface" :label="tabState.label"
        :model-value="tabState.tabId" :items="tabState.items" :color="tabState.style.color" :selected-color="tabState.style.selectedColor"
        :dock-inactive-icon-color="tabState.dockInactiveIconColor" @change="onTabSelect" @reselect="onTabReselect" />
    </slot>
  </MzView>
</template>
<style lang="scss">
@use './layers' as layers;
@use './dock-capsule-light' as capsule;
.mz-dock { position: absolute; z-index: layers.$floating; display: flex; flex-direction: column; align-items: center; }
.mz-dock__panel { @include capsule.panel; position: absolute; top: 0; right: 0; bottom: 0; left: 0; pointer-events: none; }
.mz-dock__space { flex: 1; min-height: 0; align-items: center; justify-content: center; }
.mz-dock__rule { width: capsule.metric(30); height: 1px; /* mz-rpx: physical hairline */ background-color: rgba(95, 64, 66, .14); pointer-events: none; }
</style>
