<script setup lang="ts">
import { computed, nextTick, onHide, onUnmounted, ref, watch } from '@mizar/vue';
import { MzGestureSurface } from '@mizar/ui-platform';
import { useRpxRenderer } from '../use-rpx-renderer.ts';
import { gestureAxis } from '../gesture.ts';
import type { SwiperControlProps } from '../swiper.ts';
import { useUiTicker } from '../use-ui-ticker.ts';
import { useMeasuredGesture } from '../use-measured-gesture.ts';
import type { MeasuredGesture } from '../use-measured-gesture.ts';
import { uiMeasureId, useUiMeasurement } from '../use-ui-measurement.ts';
const { style: renderStyle } = useRpxRenderer();
const props = defineProps<SwiperControlProps>();
const emit = defineEmits<{ change: [index: number]; select: [index: number] }>();
const controlId = uiMeasureId('swiper');
const width = ref(0), offset = ref(0), dragging = ref(false), settling = ref(false), animated = ref(true);
const circular = computed(() => props.circular && props.items.length > 1);
const visualIndex = ref(props.current + (circular.value ? 1 : 0));
const slides = computed(() => {
  const actual = props.items.map((item, index) => ({ item, index, key: 'item-' + index }));
  if (!circular.value) return actual;
  return [{ ...actual[actual.length - 1]!, key: 'clone-last' }, ...actual, { ...actual[0]!, key: 'clone-first' }];
});
let axis = 'pending', suppressTapUntil = 0, intendedStep = 0, generation = 0;
let settleTimer: ReturnType<typeof setTimeout> | undefined, frameTimer: ReturnType<typeof setTimeout> | undefined;
function cancelDrag() { offset.value = 0; dragging.value = false; axis = 'pending'; }
function clearSettle() { generation++; clearTimeout(settleTimer); clearTimeout(frameTimer); settleTimer = frameTimer = undefined; settling.value = false; }
function resetVisual() { clearSettle(); visualIndex.value = props.current + (circular.value ? 1 : 0); animated.value = true; }
function measureWidth(value: number) { if (!(value > 0) || value === width.value) return; gestures.cancel(); cancelDrag(); resetVisual(); width.value = value; }
const measurement = useUiMeasurement({ enabled: () => props.items.length > 0, ids: () => [controlId], ancestorId: controlId,
  onMeasure: boxes => { if (boxes[0]) measureWidth(boxes[0].width); }, interval: 1000 });
function slide(value: MeasuredGesture) {
  const start = value.start[0]!, point = value.points[0]!;
  const dx = point.x - start.x, dy = point.y - start.y;
  if (axis === 'pending') axis = gestureAxis(dx, dy);
  if (axis === 'vertical') { gestures.cancel(); cancelDrag(); return; }
  if (axis === 'horizontal') offset.value = Math.max(circular.value || props.current < props.items.length - 1 ? -width.value : 0,
    Math.min(circular.value || props.current > 0 ? width.value : 0, dx));
}
const gestures = useMeasuredGesture({ enabled: () => !props.disabled && props.items.length > 1 && !settling.value,
  ids: () => [controlId], ancestorId: controlId, lockScroll: false,
  start(value) { width.value = value.rect.width; }, move: slide,
  end() {
    const delta = offset.value, horizontal = axis === 'horizontal';
    const next = props.current + (delta < 0 ? 1 : -1);
    const changes = horizontal && Math.abs(delta) >= Math.min(48, width.value * .2) && (circular.value || next >= 0 && next < props.items.length);
    if (horizontal) suppressTapUntil = Date.now() + 300;
    cancelDrag();
    if (changes && !props.disabled) { intendedStep = delta < 0 ? 1 : -1; emit('change', (next + props.items.length) % props.items.length); }
  }, cancel: cancelDrag, unavailable: cancelDrag });
function begin(event: { event: unknown; space: 'viewport' | 'lynx-view' }) {
  if (props.disabled || props.items.length < 2 || settling.value) return;
  dragging.value = true; axis = 'pending'; gestures.begin(event);
}
function cancel() { gestures.cancel(); cancelDrag(); }
function select(index: number) { if (!props.disabled && !dragging.value && !settling.value && Date.now() >= suppressTapUntil) emit('select', index); }
const trackStyle = computed(() => ({ width: width.value ? width.value * slides.value.length + 'px' : '100%', height: props.height + 'px',
  transform: 'translateX(' + (-visualIndex.value * width.value + offset.value) + 'px)', transitionDuration: dragging.value || !animated.value ? '0ms' : '260ms' }));
useUiTicker(() => { intendedStep = 1; emit('change', circular.value ? (props.current + 1) % props.items.length : props.current + 1); }, () => props.interval,
  () => props.autoplay && !props.disabled && !dragging.value && !settling.value && width.value > 0 && props.items.length > 1 && (circular.value || props.current < props.items.length - 1));
watch(() => props.current, (current, previous) => {
  cancel(); clearSettle(); animated.value = true;
  const forwardWrap = circular.value && previous === props.items.length - 1 && current === 0 && intendedStep !== -1;
  const backwardWrap = circular.value && previous === 0 && current === props.items.length - 1 && intendedStep === -1;
  intendedStep = 0;
  visualIndex.value = forwardWrap ? props.items.length + 1 : backwardWrap ? 0 : current + (circular.value ? 1 : 0);
  if (forwardWrap || backwardWrap) {
    settling.value = true; const token = generation;
    settleTimer = setTimeout(() => {
      settleTimer = undefined; animated.value = false; visualIndex.value = props.current + 1;
      void nextTick(() => { if (token !== generation) return; frameTimer = setTimeout(() => { if (token !== generation) return; frameTimer = undefined; animated.value = true; settling.value = false; }, 16); });
    }, 260);
  }
});
watch(() => [props.items, props.disabled, props.circular, props.height], () => { cancel(); resetVisual(); measurement.invalidate(); });
onHide(() => { cancel(); resetVisual(); }); onUnmounted(() => { cancel(); clearSettle(); });
</script>
<template>
  <MzGestureSurface :id="controlId" class="mz-swiper-control" axis="x" :enabled="!disabled && items.length > 1" :style="renderStyle({ height: height + 'px' })"
    @layoutchange="measurement.refresh" @begin="begin" @move="gestures.move" @finish="gestures.finish" @cancel="cancel">
    <view class="mz-swiper-control__track" :style="renderStyle(trackStyle)">
      <view v-for="slide in slides" :key="slide.key" class="mz-swiper-control__item" :style="renderStyle({ width: width ? width + 'px' : '100%', height: height + 'px' })"
        :aria-hidden="slide.key.startsWith('clone') || slide.index !== current ? 'true' : undefined" @tap="select(slide.index)">
        <slot name="item" :item="slide.item" :index="slide.index" />
      </view>
    </view>
  </MzGestureSurface>
</template>
<style lang="scss">
.mz-swiper-control { position: relative; width: 100%; overflow: hidden; border-radius: 28rpx; flex-shrink: 0; }
.mz-swiper-control__track { display: flex; flex-direction: row; transition-property: transform; transition-timing-function: cubic-bezier(.22,.61,.36,1); }
.mz-swiper-control__item { flex-shrink: 0; display: flex; flex-direction: column; overflow: hidden; }
</style>
