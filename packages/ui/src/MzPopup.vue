<script setup lang="ts">
import UiGlyph from './UiGlyph.vue';
import { computed, onHide, onUnmounted, ref, watch } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import { useWindowInfo } from './use-window-info.ts';
import { useOverlayBack } from './use-overlay-back.ts';
import { useLightMotion, useReducedMotion } from './motion-preference.ts';
import { popupMotion } from './surface-motion.ts';
import type { MzPopupCloseReason } from './action-sheet.ts';
import { useUiConfig } from './ui-config.ts';
import { useDesignPx } from './responsive.ts';
const designPx = useDesignPx();
import { useOverlayKeyboardInset } from './keyboard-context.ts';
const config = useUiConfig();
const props = withDefaults(defineProps<{ modelValue: boolean; title?: string; placement?: 'bottom' | 'center'; closeOnMask?: boolean; showClose?: boolean; scope?: 'page' | 'application'; /** 底部已被占用的总高度（逻辑 px，包含该区域的安全区），默认不额外避让。 */ bottomInset?: number }>(), { title: '', placement: 'bottom', closeOnMask: true, showClose: true, scope: 'page', bottomInset: 0 });
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; close: [reason: MzPopupCloseReason] }>();
const closing = ref(false);
const reduced = useReducedMotion();
const light = useLightMotion();
const native = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'lynx';
const animate = computed(() => native && !reduced.value && !light.value);
const isOpen = computed(() => props.modelValue && !closing.value);
const motion = computed(() => popupMotion(isOpen.value, !animate.value));
const shown = ref(false);
const leaving = ref(false);
let enterTimer: ReturnType<typeof setTimeout> | undefined;
let leaveTimer: ReturnType<typeof setTimeout> | undefined;
let hiding = false;
function clearLeave() {
  if (enterTimer !== undefined) clearTimeout(enterTimer);
  enterTimer = undefined;
  if (leaveTimer !== undefined) clearTimeout(leaveTimer);
  leaveTimer = undefined; leaving.value = false;
}
watch(() => props.modelValue, open => { if (open) closing.value = false; }, { flush: 'sync' });
watch(isOpen, (open, wasOpen) => {
  const reversing = leaving.value;
  clearLeave();
  // 首次挂载先提交隐藏态；退场中反向则直接改目标，渲染器从当前进度接续。
  if (open && !reversing && animate.value) {
    enterTimer = setTimeout(() => { enterTimer = undefined; shown.value = true; }, 16);
    return;
  }
  shown.value = open;
  if (!open && wasOpen && animate.value && !hiding) {
    leaving.value = true;
    // CSS 在渲染器执行；定时器只销毁已关闭的视觉层，业务事件不等它。
    leaveTimer = setTimeout(clearLeave, motion.value.duration);
  }
}, { immediate: true, flush: 'sync' });
watch(animate, enabled => { if (!enabled) { clearLeave(); shown.value = isOpen.value; } }, { flush: 'sync' });
onUnmounted(clearLeave);
// The application OverlayHost lives outside PageSlot. Its controller owns back
// and runtime cleanup; never borrow a stale page context for a global prompt.
if (props.scope === 'page') useOverlayBack({ enabled: () => isOpen.value || leaving.value, dismiss: () => close('back') });
const windowInfo = useWindowInfo();
const keyboardInset = useOverlayKeyboardInset();
// 底栏与键盘从同一底边占位，取较大值；不可相加或再次叠加底部安全区。
const rootInset = computed(() => Math.max(
  Number.isFinite(props.bottomInset) ? Math.max(0, props.bottomInset) : 0,
  props.scope === 'application' ? keyboardInset.value : 0,
));
const rootStyle = computed(() => {
  const safe = windowInfo.value?.safeAreaInsets, centered = props.placement === 'center';
  return {
    ...(props.scope === 'application' || rootInset.value > 0 ? { bottom: rootInset.value + 'px' } : {}),
    paddingTop: `${(safe?.top ?? 0) + designPx(centered ? 24 : 12)}px`,
    paddingLeft: `${(safe?.left ?? 0) + designPx(centered ? 24 : 0)}px`,
    paddingRight: `${(safe?.right ?? 0) + designPx(centered ? 24 : 0)}px`,
    paddingBottom: `${centered ? (rootInset.value ? 0 : safe?.bottom ?? 0) + designPx(24) : 0}px`,
  };
});
const maskStyle = computed(() => ({
  backgroundColor: config.value.theme.overlay,
  opacity: shown.value ? 1 : 0,
  transitionProperty: 'opacity',
  transitionDuration: motion.value.maskDuration + 'ms',
  transitionTimingFunction: 'ease-out',
}));
const panelStyle = computed(() => ({
  ...(animate.value ? {
    transitionProperty: props.placement === 'bottom' ? 'transform' : 'transform, opacity',
    transitionDuration: motion.value.duration + 'ms',
    transitionTimingFunction: motion.value.easing,
    ...(props.placement === 'bottom'
      ? { transform: shown.value ? 'translateY(0%)' : 'translateY(100%)' }
      : { transform: shown.value ? 'scale(1)' : 'scale(.965)', opacity: shown.value ? 1 : 0 }),
  } : {}),
  backgroundColor: config.value.theme.surface,
  paddingBottom: `${designPx(16) + (props.placement === 'bottom' && !rootInset.value ? windowInfo.value?.safeAreaInsets?.bottom ?? 0 : 0)}px`,
  maxHeight: windowInfo.value ? `${Math.max(0, windowInfo.value.windowHeight - rootInset.value - (windowInfo.value.safeAreaInsets?.top ?? 0) - (props.placement === 'center' && !rootInset.value ? windowInfo.value.safeAreaInsets?.bottom ?? 0 : 0) - designPx(props.placement === 'center' ? 48 : 12))}px` : '90%',
}));
function close(reason: MzPopupCloseReason) { if (closing.value || !props.modelValue || (reason === 'mask' && !props.closeOnMask)) return; closing.value = true; emit('update:modelValue', false); emit('close', reason); }
function ignoreRetiringTap() { /* 蒙层仍参与命中，但不能执行已经结束的操作。 */ }
if (props.scope === 'page') onHide(() => {
  hiding = true; try { close('page-hide'); clearLeave(); } finally { hiding = false; }
});
</script>
<template>
  <MzView v-if="isOpen || leaving" class="mz-popup" :class="['mz-popup--' + placement, { 'mz-popup--motion': animate, 'mz-popup--leaving': leaving }]" :style="rootStyle">
    <MzView class="mz-popup__mask" :style="maskStyle" @tap="close('mask')" />
    <MzView class="mz-popup__panel" :flatten="false" :style="panelStyle" :user-interaction-enabled="leaving ? false : undefined" :native-interaction-enabled="leaving ? false : undefined" :role="isOpen ? 'dialog' : undefined" :aria-modal="isOpen ? 'true' : undefined" :aria-label="title || '弹出层'" :aria-hidden="leaving ? 'true' : undefined" :accessibility-hidden="leaving || undefined" :inert="leaving || undefined">
      <MzView v-if="placement === 'bottom'" class="mz-popup__handle" />
      <MzView v-if="title || showClose" class="mz-popup__header">
        <MzText class="mz-popup__title" :style="{ color: config.theme.text }">{{ title }}</MzText>
        <MzView v-if="showClose" class="mz-popup__close" role="button" aria-label="关闭弹出层" accessibility-label="关闭弹出层" @tap="close('close')">
          <UiGlyph class="mz-popup__close-text" name="close" :style="{ color: config.theme.textSecondary }" />
        </MzView>
      </MzView>
      <MzView class="mz-popup__body"><slot /></MzView>
    </MzView>
    <!-- 关闭时吞掉第二次触摸，不让它操作旧内容或穿到下方页面。 -->
    <MzView v-if="leaving" class="mz-popup__barrier" :flatten="false" :event-through="false" aria-hidden="true" :accessibility-hidden="true" @tap="ignoreRetiringTap" />
  </MzView>
</template>
<style lang="scss">
@use './theme' as theme;
// Must be mounted beside the page scroller, never inside it. No implicit scroller.
.mz-popup { position: absolute; top: 0; right: 0; bottom: 0; left: 0; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; box-sizing: border-box; z-index: 1000; }
.mz-popup__mask { position: absolute; top: 0; right: 0; bottom: 0; left: 0; background-color: theme.$color-overlay; }
.mz-popup__panel { position: relative; display: flex; flex-direction: column; width: 100%; max-width: 560px /* mz-rpx: physical maximum */; min-height: 0; padding: 32rpx 40rpx; border-radius: 48rpx 48rpx 0 0; box-sizing: border-box; background-color: theme.$color-surface; overflow: hidden; box-shadow: 0 -16rpx 64rpx rgba(31, 35, 48, .08); }
.mz-popup__handle { width: 64rpx; height: 8rpx; border-radius: 4rpx; background-color: theme.$color-border; align-self: center; margin-top: -12rpx; margin-bottom: 12rpx; flex-shrink: 0; }
.mz-popup--center { justify-content: center; padding: 48rpx; box-sizing: border-box; .mz-popup__panel { max-width: 420px /* mz-rpx: physical maximum */; border-radius: theme.$radius-dialog; } }
.mz-popup__header { display: flex; flex-direction: row; align-items: center; min-height: 88rpx; margin-bottom: 16rpx; flex-shrink: 0; }
.mz-popup__body { display: flex; flex-direction: column; flex: 0 1 auto; min-height: 0; gap: 28rpx; }
.mz-popup__title { flex: 1; min-width: 0; color: theme.$color-text; font-size: 34rpx; line-height: 52rpx; font-weight: 700; }
.mz-popup__close { display: flex; align-items: center; justify-content: center; width: 88rpx; height: 88rpx; flex-shrink: 0; margin-right: -20rpx; border-radius: 44rpx; }
.mz-popup__close-text { color: theme.$color-text-secondary; font-size: 36rpx; line-height: 48rpx; }
.mz-popup__barrier { position: absolute; top: 0; right: 0; bottom: 0; left: 0; }
.mz-popup--leaving .mz-popup__panel { pointer-events: none; }
</style>
