<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from '@mizar/vue';
import { MzView, MzText, MzVisibilityControl } from '@mizar/ui-platform';
import { boundedInteger } from './controls.ts';
import { nextVisibilityId } from './lazy-load.ts';
import type { MzLazyLoadProps } from './lazy-load.ts';
import { useDesignPx } from './responsive.ts';
import { useRenderAdmission } from './render-admission.ts';

const designPx = useDesignPx();
const props = withDefaults(defineProps<MzLazyLoadProps>(), { once: true, autoHeight: false, defer: true });
const native = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'lynx';
const admission = useRenderAdmission();
const estimate = computed(() => props.height === undefined ? designPx(120) : boundedInteger(props.height, 120, 1, 10000));
const emit = defineEmits<{ load: []; change: [visible: boolean]; unavailable: [error: unknown] }>();
const loaded = ref(false), visible = ref(false), admitted = ref(false), measuredHeight = ref<number | null>(null);
const generation = ref(0), id = nextVisibilityId();
let alive = true, revision = 0, cancelPending: (() => void) | undefined;
const renderContent = computed(() => !!props.disabled || admitted.value);
const height = computed(() => props.autoHeight && renderContent.value ? undefined
  : props.autoHeight && measuredHeight.value !== null ? measuredHeight.value : estimate.value);

function cancel() { revision++; cancelPending?.(); cancelPending = undefined; }
function enqueue(run: () => void) {
  const version = revision;
  cancelPending = admission.enqueue(() => {
    if (!alive || version !== revision) return;
    cancelPending = undefined; run();
  });
}
function mountContent() {
  if (!alive || props.disabled || !visible.value) return;
  admitted.value = true;
  if (!loaded.value) { loaded.value = true; emit('load'); }
}
function reconcile() {
  cancel();
  if (!alive) return;
  if (props.disabled) { visible.value = false; return; }
  if (props.once && loaded.value) { admitted.value = true; return; }
  if (visible.value) {
    if (!admitted.value) {
      if (native && props.defer !== false) enqueue(mountContent);
      else mountContent();
    }
    return;
  }
  if (!props.once && admitted.value) {
    // 动画中的模型几何可能暂时触发离屏；等同一条共享队列空闲后再回收。
    if (native && admission.busy()) enqueue(() => {
      if (!props.disabled && !props.once && !visible.value) admitted.value = false;
    });
    else admitted.value = false;
  }
}
function change(value: boolean) {
  if (props.disabled || (props.once && loaded.value) || visible.value === value) return;
  visible.value = value; emit('change', value); reconcile();
}
function measure(value: number) {
  if (props.autoHeight && renderContent.value && Number.isFinite(value) && value > 0 && value <= 1000000)
    measuredHeight.value = Math.ceil(value);
}
function reset() {
  cancel(); loaded.value = false; visible.value = false; admitted.value = false; measuredHeight.value = null; generation.value++;
}
watch(() => [props.disabled, props.once, props.defer], reconcile, { immediate: true });
watch(() => props.resetKey, reset);
onUnmounted(() => { alive = false; cancel(); });
defineExpose({ reset });
</script>
<template>
  <MzVisibilityControl :key="generation" :id="id" class="mz-lazy-load" :height="height"
    :min-height="autoHeight && renderContent ? 1 : undefined" :active="!disabled && !(once && loaded)"
    @change="change" @layout="measure" @unavailable="emit('unavailable', $event)">
    <slot v-if="renderContent" />
    <slot v-else name="placeholder"><MzView class="mz-lazy-load__placeholder"><MzText class="mz-lazy-load__label">进入可视区域后加载</MzText></MzView></slot>
  </MzVisibilityControl>
</template>
<style lang="scss">
@use './theme' as theme;
.mz-lazy-load__placeholder { display: flex; width: 100%; height: 100%; align-items: center; justify-content: center; background-color: theme.$color-surface-muted; }
.mz-lazy-load__label { color: theme.$color-text-secondary; font-size: 26rpx; line-height: 40rpx; padding: 24rpx; }
</style>
