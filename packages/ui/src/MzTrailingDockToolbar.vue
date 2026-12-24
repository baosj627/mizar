<script setup lang="ts">
import { computed } from '@mizar/vue';
import { mz } from '@mizar/core';
import { MzView, MzText, MzImage, MzMaterialBackdrop } from '@mizar/ui-platform';
import MzIcon from './MzIcon.vue';
import { formatTabBadge, type MzTabBarProps } from './tab-bar.ts';
import { trailingDockMetrics as dockMetrics } from './trailing-dock-layout.ts';
import type { TrailingDockAction } from './trailing-dock-actions.ts';
import { dockGlyphImages } from './dock-glyph-images.ts';

const props = defineProps<{ actions: readonly TrailingDockAction[]; width?: number; rowHeight?: number; dockSurface?: MzTabBarProps['dockSurface'] }>();
const emit = defineEmits<{ select: [action: TrailingDockAction] }>();
const toolbarStyle = computed(() => ({
  width: Math.max(44, props.width !== undefined && Number.isFinite(props.width) ? props.width : dockMetrics.controlWidth) + 'px',
  padding: dockMetrics.groupInset + 'px 0',
}));
const actionStyle = computed(() => ({ height: (Number.isFinite(props.rowHeight)
  ? Math.max(dockMetrics.minActionHeight, props.rowHeight!) : dockMetrics.actionHeight) + 'px' }));
const isBackGlyph = (icon: TrailingDockAction['icon']) => icon === 'left' || icon === 'arrow-left' || icon === 'font:arrow-left';
function toolbarGlyph(icon: TrailingDockAction['icon']) {
  const name = icon.startsWith('font:') ? icon.slice(5) : icon;
  return Object.prototype.hasOwnProperty.call(dockGlyphImages, name) ? dockGlyphImages[name as keyof typeof dockGlyphImages] : '';
}
function select(action: TrailingDockAction) {
  if (action.disabled) return;
  emit('select', action);
  mz?.uiHaptic?.('press');
}
</script>
<template>
  <MzView v-if="actions.length" class="mz-trailing-toolbar" :class="{ 'mz-trailing-toolbar--panel': dockSurface === 'panel', 'mz-trailing-toolbar--joined': dockSurface === 'joined', 'mz-trailing-toolbar--split': dockSurface === 'split' }" :flatten="false" :event-through="false" role="toolbar" aria-label="页面操作" :style="toolbarStyle">
    <MzMaterialBackdrop v-if="!dockSurface || dockSurface === 'split'" tone="light" dock />
    <MzView v-for="action in actions" :key="action.id" class="mz-trailing-toolbar__action" :flatten="false" :event-through="false"
      :style="actionStyle" :class="{ 'mz-trailing-toolbar__action--disabled': action.disabled }" role="button"
      :accessibility-element="true" accessibility-traits="button"
      :aria-disabled="action.disabled ? 'true' : undefined"
      :aria-label="action.label" :accessibility-label="action.label + (formatTabBadge(action.badge) ? '，' + formatTabBadge(action.badge) + ' 条提示' : '')"
      @tap="select(action)">
      <!-- 不用受字体字面框影响的 ‹：两条等长的 45° 线给出居中的直角返回符号。 -->
      <MzView v-if="isBackGlyph(action.icon)" class="mz-trailing-toolbar__chevron" :accessibility-element="false" aria-hidden="true">
        <MzView class="mz-trailing-toolbar__stroke mz-trailing-toolbar__stroke--up" />
        <MzView class="mz-trailing-toolbar__stroke mz-trailing-toolbar__stroke--down" />
      </MzView>
      <MzImage v-else-if="toolbarGlyph(action.icon)" class="mz-trailing-toolbar__symbol" shared-bitmap :src="toolbarGlyph(action.icon)"
        :tint-color="dockSurface ? '#47434a' : undefined" mode="aspectFit" :fade="false" alt="" aria-hidden="true" :accessibility-element="false" />
      <MzIcon v-else :name="action.icon" :size="dockSurface ? '28px' : '32px'" :color="dockSurface ? '#47434a' : '#202329'" />
      <MzView v-if="formatTabBadge(action.badge)" class="mz-trailing-toolbar__badge" aria-hidden="true" :accessibility-element="false">
        <MzText class="mz-trailing-toolbar__badge-text">{{ formatTabBadge(action.badge) }}</MzText>
      </MzView>
    </MzView>
  </MzView>
</template>
<style lang="scss">
@use './dock-capsule-light' as capsule;
.mz-trailing-toolbar { @include capsule.elevation; position: relative; display: flex; flex-direction: column; align-items: stretch; flex-shrink: 0; box-sizing: border-box; }
.mz-trailing-toolbar__action { position: relative; display: flex; align-items: center; justify-content: center; flex-shrink: 0; border-radius: capsule.metric(999); }
.mz-trailing-toolbar__chevron { position: relative; width: capsule.metric(32); height: capsule.metric(32); }
.mz-trailing-toolbar__symbol { width: capsule.metric(32); height: capsule.metric(32); flex-shrink: 0; }
.mz-trailing-toolbar__stroke { position: absolute; left: capsule.metric(7); width: capsule.metric(18); height: capsule.metric(2.8); border-radius: capsule.metric(1.4); background-color: #202329; }
.mz-trailing-toolbar__stroke--up { top: capsule.metric(9.2); transform: rotate(-45deg); }
.mz-trailing-toolbar__stroke--down { bottom: capsule.metric(9.2); transform: rotate(45deg); }
.mz-trailing-toolbar__action:active { background-color: rgba(31, 35, 44, .10); }
.mz-trailing-toolbar--panel { @include capsule.panel; }
.mz-trailing-toolbar--joined { box-shadow: none; }
// 分离式工具图标为 28px，返回箭头的可见高度从约 26px 收到 20px，不缩小点击区。
.mz-trailing-toolbar--split .mz-trailing-toolbar__chevron { transform: scale(.76); }
.mz-trailing-toolbar--panel, .mz-trailing-toolbar--joined, .mz-trailing-toolbar--split {
  .mz-trailing-toolbar__symbol { width: capsule.metric(28); height: capsule.metric(28); }
  .mz-trailing-toolbar__stroke { background-color: #47434a; }
  .mz-trailing-toolbar__action:active { background-color: rgba(255, 85, 89, .10); }
}
.mz-trailing-toolbar__action--disabled { opacity: .42; }
.mz-trailing-toolbar__badge { position: absolute; right: capsule.metric(2); top: capsule.metric(3); display: flex; align-items: center; justify-content: center; min-width: capsule.metric(15); height: capsule.metric(15); padding: 0 capsule.metric(3); box-sizing: border-box; border-radius: capsule.metric(8); background-color: #df3542; }
.mz-trailing-toolbar__badge-text { font-size: capsule.metric(10); line-height: capsule.metric(14); color: #fff; }
</style>
