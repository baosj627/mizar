<script setup lang="ts">
import { computed, onMounted, onHide, onShow, onUnmounted, ref, watch } from '@mizar/vue';
import { MzView } from '@mizar/ui-platform';
import { boundedInteger } from './controls.ts';
const props = withDefaults(defineProps<{ show?: boolean; name?: 'fade' | 'slide-up' | 'slide-down' | 'slide-left' | 'slide-right' | 'zoom-in'; duration?: number; appear?: boolean }>(), { show: true, name: 'fade', duration: 220 });
const emit = defineEmits<{ beforeEnter: []; afterEnter: []; beforeLeave: []; afterLeave: []; enterCancelled: []; leaveCancelled: [] }>();
const rendered = ref(props.show); const active = ref(props.show && !props.appear); const duration = computed(() => boundedInteger(props.duration, 220, 0, 10000));
let mounted = false; let hidden = false; let phase: 'enter' | 'leave' | undefined; let timer: ReturnType<typeof setTimeout> | undefined; let frame: ReturnType<typeof setTimeout> | undefined;
function clear() { if (timer !== undefined) clearTimeout(timer); if (frame !== undefined) clearTimeout(frame); timer = undefined; frame = undefined; }
function cancel() { clear(); if (phase === 'enter') emit('enterCancelled'); if (phase === 'leave') emit('leaveCancelled'); phase = undefined; }
function settle() { active.value = props.show; rendered.value = props.show; }
function run() {
  if (!mounted) return;
  cancel(); if (hidden) { settle(); return; }
  const entering = props.show; phase = entering ? 'enter' : 'leave';
  if (entering) { rendered.value = true; active.value = false; emit('beforeEnter'); } else { active.value = false; emit('beforeLeave'); }
  const finish = () => { timer = undefined; phase = undefined; if (entering) { active.value = true; emit('afterEnter'); } else { rendered.value = false; emit('afterLeave'); } };
  if (!duration.value) { finish(); return; }
  if (entering) frame = setTimeout(() => { frame = undefined; active.value = true; timer = setTimeout(finish, duration.value); }, 16);
  else timer = setTimeout(finish, duration.value);
}
watch(() => props.show, run);
onMounted(() => { mounted = true; if (props.show && props.appear) run(); });
onHide(() => { hidden = true; cancel(); settle(); });
onShow(() => { hidden = false; settle(); });
onUnmounted(() => { mounted = false; clear(); phase = undefined; });
const transform = computed(() => active.value ? 'translateY(0px) scale(1)' : ({ fade: 'translateY(0px) scale(1)', 'slide-up': 'translateY(32rpx)', 'slide-down': 'translateY(-32rpx)', 'slide-left': 'translateX(32rpx)', 'slide-right': 'translateX(-32rpx)', 'zoom-in': 'scale(0.92)' })[props.name]);
</script>
<template><MzView v-if="rendered" class="mz-transition" :style="{ opacity: active ? 1 : 0, transform, transitionDuration: duration + 'ms', pointerEvents: show ? 'auto' : 'none' }" :aria-hidden="!show ? 'true' : undefined"><slot /></MzView></template>
<style lang="scss">.mz-transition { display: flex; flex-direction: column; transition-property: opacity, transform; transition-timing-function: ease-out; }</style>
