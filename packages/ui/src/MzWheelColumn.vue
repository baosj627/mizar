<script setup lang="ts">
import { computed, nextTick, onHide, onShow, onUnmounted, ref, watch } from '@mizar/vue';
import { MzView, MzText, MzScroll } from '@mizar/ui-platform';
import type { RegionOption } from '@mizar/core';
import { useDesignPx } from './responsive.ts';
import { readScrollTop } from './scroll.ts';
import type { MzScrollHandle } from './scroll.ts';

const props = withDefaults(defineProps<{ options: RegionOption[]; modelValue?: string; disabled?: boolean; loading?: boolean; label?: string; first?: boolean; last?: boolean }>(), { disabled: false, loading: false, label: '', first: true, last: true });
const emit = defineEmits<{ change: [option: RegionOption]; scrolling: [value: boolean] }>();
const designPx = useDesignPx();
const rowHeight = computed(() => designPx(48));
const visibleRows = 3;
const spacerHeight = computed(() => rowHeight.value * (visibleRows - 1) / 2);
const selectedIndex = computed(() => props.options.findIndex(option => option.value === props.modelValue));
// MzScroll reads its initial offset only at mount. Keep the viewport (not an
// empty scroll owner) while async columns and the restored path are loading.
const ready = computed(() => !props.loading && props.options.length > 0);
const initialTop = computed(() => Math.max(0, selectedIndex.value) * rowHeight.value);
const scroller = ref<MzScrollHandle>();
let alive = true, hidden = false, touching = false, gestureScrolled = false, moving = false;
let offset = initialTop.value, commandTarget: number | undefined, emittedValue: string | undefined;
let settleTimer: ReturnType<typeof setTimeout> | undefined;
const canInteract = () => alive && !hidden && !props.disabled && !props.loading;

function setMoving(value: boolean) { if (moving !== value) { moving = value; emit('scrolling', value); } }
function clearTimer() { if (settleTimer !== undefined) { clearTimeout(settleTimer); settleTimer = undefined; } }
function resetInteraction() { clearTimer(); touching = false; gestureScrolled = false; commandTarget = undefined; emittedValue = undefined; setMoving(false); }
function afterQuiet(callback: () => void, delay = 160) {
  clearTimer();
  settleTimer = setTimeout(() => { settleTimer = undefined; if (alive && !hidden && !touching) callback(); }, delay);
}
function position(index: number, animated = false) {
  if (!alive || hidden || index < 0) { setMoving(false); return; }
  const top = index * rowHeight.value;
  if (Math.abs(offset - top) < .5) { commandTarget = undefined; setMoving(false); return; }
  commandTarget = top;
  setMoving(true);
  if (!scroller.value?.scrollTo({ top, animated })) { commandTarget = undefined; setMoving(false); return; }
  // Native scroll commands may finish without another scroll event (for example,
  // a shortened child list has already clamped to this offset).
  afterQuiet(() => { offset = top; commandTarget = undefined; setMoving(false); }, 500);
}
function align() { position(Math.max(0, selectedIndex.value)); }
function select(index: number) {
  const option = props.options[index];
  if (!canInteract() || !option || option.disabled) { setMoving(false); return; }
  if (option.value !== props.modelValue) { emittedValue = option.value; emit('change', option); }
  position(index, true);
}
function settle() {
  if (!canInteract() || touching || !props.options.length) { setMoving(false); return; }
  const center = Math.max(0, Math.min(props.options.length - 1, Math.round(offset / rowHeight.value)));
  let nearest = -1;
  props.options.forEach((option, index) => {
    if (!option.disabled && (nearest < 0 || Math.abs(index - center) < Math.abs(nearest - center))) nearest = index;
  });
  // A fully unavailable column remains inspectable, but must never select or
  // reschedule itself forever while attempting to find an enabled row.
  if (nearest < 0) { setMoving(false); return; }
  select(nearest);
}
function scroll(event: unknown) {
  if (!alive || hidden) return;
  const top = readScrollTop(event);
  // Mount/layout notifications at the existing offset are not user choices.
  if (commandTarget === undefined && !touching && !moving && Math.abs(top - offset) < .5) return;
  if (touching && Math.abs(top - offset) > .5) gestureScrolled = true;
  offset = top;
  if (commandTarget !== undefined) {
    if (!touching) afterQuiet(() => { commandTarget = undefined; setMoving(false); });
    return;
  }
  if (!canInteract()) return;
  setMoving(true);
  if (!touching) afterQuiet(settle);
}
function touchStart() {
  if (!canInteract()) return;
  clearTimer(); commandTarget = undefined; touching = true; gestureScrolled = false; setMoving(true);
}
function touchEnd() {
  if (!touching) return;
  touching = false;
  if (gestureScrolled) afterQuiet(settle);
  else setMoving(false);
}
function tapOption(option: RegionOption) {
  if (!canInteract() || option.disabled) return;
  const index = props.options.findIndex(item => item.value === option.value);
  clearTimer(); touching = false; commandTarget = undefined; select(index);
}
const optionKey = computed(() => JSON.stringify(props.options.map(option => [option.value, !!option.disabled])));
watch([ready, optionKey, rowHeight, () => props.disabled, () => props.modelValue], (
  [active, key, height, disabled, value], [wasActive, oldKey, oldHeight, wasDisabled]
) => {
  if (active && wasActive && key === oldKey && height === oldHeight && disabled === wasDisabled && value === emittedValue) {
    emittedValue = undefined;
    return;
  }
  resetInteraction();
  if (!active || !wasActive) {
    offset = initialTop.value;
    return;
  }
  void nextTick(() => { if (alive && !hidden && !touching && ready.value) align(); });
});
onHide(() => { hidden = true; resetInteraction(); });
onShow(() => { hidden = false; void nextTick(align); });
onUnmounted(() => { alive = false; resetInteraction(); });
</script>

<template>
  <MzView class="mz-wheel-column" :aria-label="label">
    <MzView class="mz-wheel-column__viewport" :style="{ height: rowHeight * visibleRows + 'px' }">
      <MzView class="mz-wheel-column__selection" :class="{ 'mz-wheel-column__selection--first': first, 'mz-wheel-column__selection--last': last }" :style="{ top: spacerHeight + 'px', height: rowHeight + 'px' }" />
      <MzScroll v-if="ready" ref="scroller" class="mz-wheel-column__scroll" :show-scrollbar="false" :scroll-bar-enable="false" :initial-scroll-top="initialTop" :style="{ height: rowHeight * visibleRows + 'px', flex: '0 0 auto' }" @scroll="scroll" @touchstart="touchStart" @touchend="touchEnd" @touchcancel="touchEnd">
        <MzView class="mz-wheel-column__content">
          <MzView class="mz-wheel-column__spacer" :style="{ height: spacerHeight + 'px' }" />
          <MzView v-for="option in options" :key="option.value" class="mz-wheel-column__option" :class="{ 'mz-wheel-column__option--active': option.value === modelValue, 'mz-wheel-column__option--disabled': disabled || option.disabled }" :style="{ height: rowHeight + 'px' }" role="radio" :aria-checked="option.value === modelValue ? 'true' : 'false'" :aria-disabled="disabled || loading || option.disabled ? 'true' : undefined" :aria-label="option.label + (option.description ? '，' + option.description : '')" :accessibility-label="option.label + (option.description ? '，' + option.description : '')" @tap="tapOption(option)">
            <MzView class="mz-wheel-column__label" :class="{ 'mz-wheel-column__label--tagged': !!option.description }">
              <MzView class="mz-wheel-column__name">
                <MzText class="mz-wheel-column__text" :max-lines="1" text-maxline="1">{{ option.label }}</MzText>
                <MzView v-if="option.description" class="mz-wheel-column__tag"><MzText class="mz-wheel-column__tag-text" :max-lines="1" text-maxline="1">{{ option.description }}</MzText></MzView>
              </MzView>
            </MzView>
          </MzView>
          <MzView class="mz-wheel-column__spacer" :style="{ height: spacerHeight + 'px' }" />
        </MzView>
      </MzScroll>
      <MzView v-else class="mz-wheel-column__status"><MzText class="mz-wheel-column__status-text">{{ loading ? '加载中…' : '暂无选项' }}</MzText></MzView>
    </MzView>
  </MzView>
</template>

<style lang="scss">
@use './theme' as theme;
.mz-wheel-column { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.mz-wheel-column__viewport { position: relative; width: 100%; flex-shrink: 0; overflow: hidden; }
.mz-wheel-column__selection { position: absolute; left: 0; right: 0; border-radius: 0; background-color: theme.$color-primary-soft; pointer-events: none; }
.mz-wheel-column__selection--first { border-top-left-radius: 16rpx; border-bottom-left-radius: 16rpx; }
.mz-wheel-column__selection--last { border-top-right-radius: 16rpx; border-bottom-right-radius: 16rpx; }
.mz-wheel-column__scroll { position: relative; width: 100%; min-height: 0; }
// #ifndef APP
// 部分微信 WebView 仍绘制内部滚动条；只隐藏滚轮的指示条，不改变滚动区域和手势。
.mz-wheel-column__scroll::-webkit-scrollbar,
.mz-wheel-column__scroll ::-webkit-scrollbar { display: none; width: 0; height: 0; }
// #endif
.mz-wheel-column__content { display: flex; flex-direction: column; width: 100%; flex-shrink: 0; }
.mz-wheel-column__spacer { width: 100%; flex-shrink: 0; }
.mz-wheel-column__option { display: flex; flex-direction: column; align-items: center; justify-content: center; flex-shrink: 0; width: 100%; padding-left: 8rpx; padding-right: 8rpx; box-sizing: border-box; }
.mz-wheel-column__label { display: flex; flex-direction: row; align-items: center; justify-content: center; width: 100%; min-width: 0; box-sizing: border-box; }
// Reserve the same space on both sides so a tag never shifts the name's center.
// The option's existing 8rpx inset supplies the remainder of the right clearance.
.mz-wheel-column__label--tagged { padding-left: 56rpx; padding-right: 56rpx; }
.mz-wheel-column__name { position: relative; display: flex; flex-direction: row; align-items: center; width: auto; min-width: 0; max-width: 100%; flex-shrink: 1; }
.mz-wheel-column__tag { position: absolute; left: 100%; top: 2rpx; display: flex; align-items: center; justify-content: center; width: 56rpx; height: 32rpx; margin-left: 8rpx; padding: 2rpx 8rpx; box-sizing: border-box; border-radius: 8rpx; background-color: #f38b7d; }
.mz-wheel-column__tag-text { min-width: 0; max-width: 100%; color: #ffffff; font-size: 20rpx; line-height: 28rpx; font-weight: 500; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mz-wheel-column__text { flex-shrink: 1; min-width: 0; max-width: 100%; color: theme.$color-text-secondary; font-size: 28rpx; line-height: 36rpx; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mz-wheel-column__option--active .mz-wheel-column__text { color: theme.$color-primary; font-weight: 600; }
.mz-wheel-column__option--disabled .mz-wheel-column__text { color: theme.$color-text-muted; }
.mz-wheel-column__status { position: absolute; top: 0; right: 0; bottom: 0; left: 0; display: flex; align-items: center; justify-content: center; background-color: theme.$color-surface; }
.mz-wheel-column__status-text { color: theme.$color-text-muted; font-size: 24rpx; line-height: 36rpx; }
</style>
