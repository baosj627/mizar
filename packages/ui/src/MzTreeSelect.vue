<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText, MzScroll } from '@mizar/ui-platform';
import MzSidebar from './MzSidebar.vue';
import { portableSize, selectionIndex, toggleTreeSelection } from './vant-forms-navigation.ts';
import type { MzSelectionId, MzTreeSelectChild, MzTreeSelectItem } from './vant-forms-navigation.ts';
import { useUiConfig } from './ui-config.ts';
const props = withDefaults(defineProps<{ mainActiveIndex?: number; activeId?: MzSelectionId | MzSelectionId[] | null; items?: MzTreeSelectItem[]; max?: number; disabled?: boolean; height?: number | string; emptyText?: string }>(), { mainActiveIndex: 0, activeId: null, items: () => [], max: Infinity, emptyText: '暂无可选项', disabled: undefined });
const emit = defineEmits<{ 'update:mainActiveIndex': [value: number]; 'update:activeId': [value: MzSelectionId | MzSelectionId[]]; 'click-nav': [index: number]; 'click-item': [item: MzTreeSelectChild]; limit: [max: number] }>();
const config = useUiConfig();
const disabled = computed(() => props.disabled ?? config.value.disabled);
const category = computed(() => selectionIndex(props.mainActiveIndex, props.items.length) >= 0 ? props.items[props.mainActiveIndex] : undefined);
const navigation = computed(() => props.items.map(item => ({ title: item.text, disabled: item.disabled, dot: item.dot, badge: item.badge })));
const children = computed(() => category.value?.children ?? []);
function active(id: MzSelectionId) { return Array.isArray(props.activeId) ? props.activeId.includes(id) : props.activeId === id; }
function nav(index: number) { if (disabled.value || props.items[index]?.disabled) return; emit('click-nav', index); if (index !== props.mainActiveIndex) emit('update:mainActiveIndex', index); }
function select(item: MzTreeSelectChild) {
  if (disabled.value || category.value?.disabled || item.disabled || !children.value.includes(item)) return;
  const next = toggleTreeSelection(props.activeId, item.id, props.max);
  if (next === undefined) { emit('limit', props.max); return; }
  emit('update:activeId', next); emit('click-item', item);
}
</script>
<template>
  <MzView class="mz-tree-select" :style="{ height: height === undefined ? '600rpx' : portableSize(height, 300) }">
    <MzScroll class="mz-tree-select__nav-scroll" :style="{ width: '192rpx', height: '100%', flex: '0 0 auto' }">
      <MzSidebar class="mz-tree-select__nav" :style="{ width: '100%' }" :model-value="mainActiveIndex" :items="navigation" :disabled="disabled" @select="nav"><template #item="{ index }"><slot name="nav-text" :item="items[index]" :index="index"><MzText class="mz-tree-select__nav-text">{{ items[index].text }}</MzText></slot></template></MzSidebar>
    </MzScroll>
    <MzScroll :key="mainActiveIndex" class="mz-tree-select__content" :initial-scroll-top="0" :style="{ width: '0px', height: '100%', flex: '1' }">
      <MzView class="mz-tree-select__content-inner">
        <slot name="content" :item="category" :index="mainActiveIndex">
          <MzView v-for="item in children" :key="item.id" class="mz-tree-select__item" :class="{ 'mz-tree-select__item--active': active(item.id), 'mz-tree-select__item--disabled': disabled || category?.disabled || item.disabled }" :role="Array.isArray(activeId) ? 'checkbox' : 'radio'" :aria-checked="active(item.id) ? 'true' : 'false'" :aria-disabled="disabled || category?.disabled || item.disabled ? 'true' : undefined" :aria-label="item.text" :accessibility-label="item.text" @tap="select(item)"><MzText class="mz-tree-select__text">{{ item.text }}</MzText><MzText v-if="active(item.id)" class="mz-tree-select__selected">✓</MzText></MzView>
          <MzText v-if="!children.length" class="mz-tree-select__empty">{{ emptyText }}</MzText>
        </slot>
      </MzView>
    </MzScroll>
  </MzView>
</template>
<style lang="scss">
@use './theme' as theme;
.mz-tree-select { display: flex; flex-direction: row; min-width: 0; min-height: 0; flex-shrink: 0; background-color: theme.$color-surface; border-radius: 28rpx; overflow: hidden; }
.mz-tree-select__nav-scroll { min-height: 0; background-color: theme.$color-surface-muted; }
.mz-tree-select__nav { flex-shrink: 0; }
.mz-tree-select__content { min-width: 0; min-height: 0; }
.mz-tree-select__content-inner { width: 100%; display: flex; flex-direction: column; flex-shrink: 0; }
.mz-tree-select__item { display: flex; flex-direction: row; align-items: center; flex-shrink: 0; min-height: 96rpx; padding: 24rpx; border-radius: 20rpx; box-sizing: border-box; }
.mz-tree-select__text, .mz-tree-select__nav-text { color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; }
.mz-tree-select__text { flex: 1; min-width: 0; }
.mz-tree-select__nav-text { flex: 1; min-width: 0; color: theme.$color-text-secondary; }
.mz-tree-select__nav .mz-sidebar__item--active .mz-tree-select__nav-text { color: theme.$color-primary; font-weight: 600; }
.mz-tree-select__item--active { background-color: theme.$color-primary-soft; }
.mz-tree-select__item--active .mz-tree-select__text, .mz-tree-select__selected { color: theme.$color-primary; font-weight: 600; }
.mz-tree-select__selected { margin-left: 16rpx; }
.mz-tree-select__item--disabled { opacity: .4; }
.mz-tree-select__empty { flex-shrink: 0; color: theme.$color-text-muted; font-size: 26rpx; line-height: 44rpx; padding: 48rpx 24rpx; }
</style>
