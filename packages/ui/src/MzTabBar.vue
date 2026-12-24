<script setup lang="ts">
import { MzView, MzText, MzImage, MzMaterialBackdrop } from '@mizar/ui-platform';
import { canSelectTab, formatTabBadge, resolveBottomTabMetrics, resolveWideBottomTabMetrics, wideBottomTabMetricsKey, type MzTabBarItem, type MzTabBarProps } from './tab-bar.ts';
import { useWindowInfo } from './use-window-info.ts';
import { useTabIconMotion } from './tab-motion.ts';
import { mz } from '@mizar/core';
import { computed, inject } from '@mizar/vue';
import { useControlledDockTabs } from './trailing-dock-tabs.ts';
import { dockTabRowHeightKey, trailingDockMetrics as dockMetrics } from './trailing-dock-layout.ts';

defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<MzTabBarProps>(), { label: '主导航', dock: undefined });
const emit = defineEmits<{ 'update:modelValue': [value: string]; change: [value: string]; reselect: [value: string] }>();
const dockStyle = { width: dockMetrics.controlWidth + 'px', padding: dockMetrics.groupInset + 'px 0' };
const providedHeight = inject(dockTabRowHeightKey, undefined);
const providedBottom = inject(wideBottomTabMetricsKey, undefined);
// The standard shell shares its window snapshot across every retained tab; a standalone
// physical page can still get the same sizing without installing a Dock or guessing a device.
const localWindow = providedBottom ? undefined : useWindowInfo();
const bottomMetrics = computed(() => props.dock ? null : providedBottom ? providedBottom.value : resolveWideBottomTabMetrics(localWindow?.value));
// Keep the original optional metrics slot contract for custom desktop bars; navigationMetrics
// is always complete, including on platforms where there is no window-owned Dock provider.
const navigationMetrics = computed(() => bottomMetrics.value ?? resolveBottomTabMetrics());
const iconMotion = useTabIconMotion();
const bottomBarStyle = computed(() => ({ backgroundColor: props.backgroundColor,
  ...(bottomMetrics.value ? { minHeight: 0, padding: '0 8px', ...bottomMetrics.value.rowStyle } : {}) }));
const tabRowHeight = computed(() => providedHeight?.value ?? dockMetrics.tabHeight);
const dockItemStyle = computed(() => ({ width: (dockMetrics.controlWidth - 6) + 'px', height: tabRowHeight.value + 'px' }));

const placement = useControlledDockTabs(() => props.dockPageKey, () => props.dock === undefined, () => ({
  tabId: props.modelValue, visible: true, items: props.items, label: props.label, dockInactiveIconColor: props.dockInactiveIconColor,
  style: { backgroundColor: props.backgroundColor, color: props.color, selectedColor: props.selectedColor },
}), emitSelection);
const showHere = computed(() => placement.localVisible.value || (props.retainBottom && placement.retainable.value));
// Capture the dispatch of this actual render, not the latest route when a delayed native tap arrives.
const select = computed(() => {
  const dispatch = placement.localDispatch.value;
  return (item: MzTabBarItem | string) => dispatch?.(typeof item === 'string' ? item : item.value);
});
const rows = computed(() => {
  const dispatch = select.value;
  return props.items.map(item => ({ item, tap: () => dispatch(item.value) }));
});
function emitSelection(value: string) {
  const item = props.items.find(tab => tab.value === value);
  if (!item) return;
  if (!canSelectTab(item, props.modelValue)) {
    if (!item.disabled && item.value === props.modelValue) emit('reselect', item.value);
    return;
  }
  emit('update:modelValue', item.value);
  emit('change', item.value);
  mz?.uiHaptic?.('selection');
}

function accessibilityLabel(item: MzTabBarItem) {
  const state = item.disabled ? '，不可用' : item.value === props.modelValue ? '，已选中' : '';
  const badge = formatTabBadge(item.badge);
  return item.label + state + (badge ? `，${badge} 条提示` : item.redDot ? '，有新的提示' : '');
}
</script>

<template>
  <slot v-if="showHere && !dock && $slots.bottom" name="bottom" :select="select" :metrics="bottomMetrics" :navigationMetrics="navigationMetrics" :iconMotion="iconMotion" />
  <MzView v-else-if="showHere" v-bind="$attrs" class="mz-tab-bar" :flatten="dock ? false : undefined" :event-through="dock ? false : undefined"
    :class="{ 'mz-tab-bar--dock': dock, 'mz-tab-bar--panel': dock && dockSurface === 'panel', 'mz-tab-bar--joined': dock && dockSurface === 'joined', 'mz-tab-bar--split': dock && dockSurface === 'split' }"
    :style="dock ? dockStyle : bottomBarStyle" role="tablist" :aria-label="label">
    <MzMaterialBackdrop v-if="dock && (!dockSurface || dockSurface === 'split')" tone="light" dock />
    <MzView v-for="{ item, tap } in rows" :key="item.value" class="mz-tab-bar__item" :flatten="dock ? false : undefined" :event-through="dock ? false : undefined"
      :class="{ 'mz-tab-bar__item--active': item.value === modelValue, 'mz-tab-bar__item--disabled': item.disabled }"
      :style="dock ? dockItemStyle : bottomMetrics ? { minHeight: 0, ...bottomMetrics.rowStyle } : undefined" :data-value="item.value" role="tab" :aria-label="item.label"
      :aria-selected="item.value === modelValue ? 'true' : 'false'"
      :aria-disabled="item.disabled ? 'true' : undefined"
      :accessibility-element="true" accessibility-traits="button"
      :accessibility-label="accessibilityLabel(item)" @tap="tap">
      <MzView v-if="dock && item.value === modelValue" class="mz-tab-bar__dock-selection"
        :style="{ top: ((tabRowHeight - 52) / 2) + 'px' }" :accessibility-element="false" :event-through="true" />
      <MzView class="mz-tab-bar__icon-wrap" :style="bottomMetrics ? { height: bottomMetrics.iconStyle.height } : undefined" :accessibility-element="false">
        <MzImage class="mz-tab-bar__icon" :style="item.value === modelValue ? { ...bottomMetrics?.iconStyle, ...iconMotion } : bottomMetrics?.iconStyle" :src="item.value === modelValue ? (item.activeIcon || item.icon) : item.icon"
          :key="dock && dockInactiveIconColor ? (item.value === modelValue ? 'original' : 'template') : undefined"
          :tint-color="dock && item.value !== modelValue ? dockInactiveIconColor : undefined"
          :fade="false"
          mode="aspectFit" alt="" :accessibility-element="false" />
        <MzView v-if="formatTabBadge(item.badge) || item.redDot" class="mz-tab-bar__badge" :class="{ 'mz-tab-bar__badge--dot': !formatTabBadge(item.badge) && item.redDot }" :accessibility-element="false">
          <MzText v-if="formatTabBadge(item.badge)" class="mz-tab-bar__badge-label">{{ formatTabBadge(item.badge) }}</MzText>
        </MzView>
      </MzView>
      <MzText class="mz-tab-bar__label" :max-lines="dock ? 1 : undefined" :text-maxline="dock ? 1 : undefined" :style="{ ...bottomMetrics?.labelStyle, color: item.value === modelValue ? selectedColor : color }" :accessibility-element="false">{{ item.label }}</MzText>
    </MzView>
  </MzView>
</template>

<style lang="scss">
@use './theme' as theme;
@keyframes mz-tab-select { from { transform: scale(.91); } to { transform: scale(1); } }
@keyframes mz-tab-enter { from { opacity: .94; } to { opacity: 1; } }
.mz-tab-bar { display: flex; flex-direction: row; flex-shrink: 0; width: 100%; min-height: 128rpx; padding: 16rpx 16rpx 12rpx; box-sizing: border-box; background-color: theme.$color-surface; box-shadow: 0 -4rpx 24rpx rgba(31, 35, 48, .04); }
.mz-tab-bar__item { display: flex; flex: 1; min-width: 0; min-height: 88rpx; align-items: center; justify-content: center; flex-direction: column; }
.mz-tab-bar__icon-wrap { position: relative; display: flex; align-items: center; justify-content: center; width: 72rpx; height: 56rpx; border-radius: 30rpx; }
.mz-tab-bar__icon { width: 44rpx; height: 44rpx; flex-shrink: 0; }
.mz-tab-bar__label { font-size: 22rpx; line-height: 36rpx; color: theme.$color-text-secondary; }
.mz-tab-bar__item--active .mz-tab-bar__icon-wrap { background-color: theme.$color-primary-soft; }
.mz-tab-bar__item--active .mz-tab-bar__label { color: theme.$color-primary; font-weight: 600; }
.mz-tab-bar__item--disabled { opacity: .4; }
.mz-tab-bar__badge { position: absolute; right: 6rpx; top: -4rpx; display: flex; align-items: center; justify-content: center; min-width: 30rpx; height: 30rpx; padding: 0 8rpx; box-sizing: border-box; border-radius: 16rpx; background-color: theme.$color-primary; }
.mz-tab-bar__badge-label { color: theme.$color-on-primary; font-size: 18rpx; line-height: 26rpx; }
.mz-tab-bar__badge--dot { min-width: 14rpx; width: 14rpx; height: 14rpx; padding: 0; border-radius: 8rpx; }
</style>
<style lang="scss">
@use './dock-capsule-light' as capsule;
.mz-tab-bar--dock { @include capsule.elevation; position: relative; flex-direction: column; min-height: 0; align-items: center; background-color: transparent; }
.mz-tab-bar--dock .mz-tab-bar__item { position: relative; flex: none; min-height: 0; border-radius: capsule.metric(23); }
.mz-tab-bar--dock .mz-tab-bar__dock-selection { position: absolute; left: capsule.metric(1); right: capsule.metric(1); height: capsule.metric(52); border-radius: capsule.metric(24); background-color: rgba(38, 42, 51, .10); }
.mz-tab-bar--dock .mz-tab-bar__icon-wrap { width: capsule.metric(35); height: capsule.metric(35); }
.mz-tab-bar--dock .mz-tab-bar__icon { width: capsule.metric(35); height: capsule.metric(35); }
.mz-tab-bar--dock .mz-tab-bar__label { width: 100%; margin-top: capsule.metric(2); font-size: capsule.metric(11.5); line-height: capsule.metric(15); text-align: center; text-overflow: ellipsis; color: #393c43; }
.mz-tab-bar--dock .mz-tab-bar__item--active .mz-tab-bar__icon-wrap { background-color: transparent; }
.mz-tab-bar--dock .mz-tab-bar__item--active .mz-tab-bar__label { color: #15171c; font-weight: 600; }
.mz-tab-bar--dock .mz-tab-bar__badge { top: 0; right: capsule.metric(-5); min-width: capsule.metric(15); height: capsule.metric(15); padding: 0 capsule.metric(3); border-radius: capsule.metric(8); }
.mz-tab-bar--dock .mz-tab-bar__badge-label { font-size: capsule.metric(10); line-height: capsule.metric(15); }
.mz-tab-bar--dock .mz-tab-bar__badge--dot { right: 0; width: capsule.metric(7); min-width: capsule.metric(7); height: capsule.metric(7); padding: 0; }
.mz-tab-bar--panel { @include capsule.panel; }
.mz-tab-bar--joined { box-shadow: none; }
.mz-tab-bar--panel, .mz-tab-bar--joined, .mz-tab-bar--split {
  .mz-tab-bar__dock-selection {
    border-radius: capsule.metric(18);
    background-color: #ffebe8;
    background-image: linear-gradient(135deg, #ffe4e0 0%, #fff1ee 100%);
  }
  .mz-tab-bar__icon-wrap, .mz-tab-bar__icon { width: capsule.metric(31); height: capsule.metric(31); }
  .mz-tab-bar__label { margin-top: capsule.metric(1); font-size: capsule.metric(12); line-height: capsule.metric(16); color: #64616a; }
  .mz-tab-bar__item--active .mz-tab-bar__label { color: #cf3439; }
}
</style>
