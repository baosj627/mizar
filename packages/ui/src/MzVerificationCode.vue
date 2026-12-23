<script setup lang="ts">
import { computed, ref } from '@mizar/vue';
import { MzButton } from '@mizar/ui-platform';
import { boundedInteger } from './controls.ts';
import { useUiTicker } from './use-ui-ticker.ts';
const props = withDefaults(defineProps<{ seconds?: number; disabled?: boolean; loading?: boolean; startText?: string; endText?: string; countdownText?: string }>(), { seconds: 60, startText: '获取验证码', endText: '重新获取', countdownText: '{seconds} 秒后重新获取' });
const emit = defineEmits<{ request: []; start: []; end: []; change: [remaining: number] }>();
const remaining = ref(0); const pending = ref(false); const hasStarted = ref(false); const running = ref(false); let deadline = 0;
const canRequest = computed(() => !props.disabled && !props.loading && !pending.value && !running.value && remaining.value === 0);
const text = computed(() => remaining.value > 0 ? props.countdownText.replace(/\{seconds\}/g, String(remaining.value)) : pending.value || props.loading ? '发送中' : hasStarted.value ? props.endText : props.startText);
function update() {
  if (!running.value) return;
  const next = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  if (next !== remaining.value) { remaining.value = next; emit('change', next); }
  if (!next) { running.value = false; emit('end'); }
}
const ticker = useUiTicker(update, () => 200, () => remaining.value > 0, update);
/** Request only asks the application to send; successful sending must call start. */
function request() { if (!canRequest.value) return; pending.value = true; emit('request'); }
function start() {
  if (running.value) return;
  pending.value = false; hasStarted.value = true; running.value = true;
  const seconds = boundedInteger(props.seconds, 60, 0, 86400); deadline = Date.now() + seconds * 1000;
  emit('start'); update(); ticker.restart();
}
/** Application calls reset after a failed/cancelled send. No SMS or storage is accessed. */
function reset() { running.value = false; pending.value = false; deadline = 0; const changed = remaining.value !== 0; remaining.value = 0; ticker.stop(); if (changed) emit('change', 0); }
defineExpose({ request, start, reset, canRequest, remaining, text });
</script>
<template><slot :can-request="canRequest" :remaining="remaining" :text="text" :request="request" :start="start" :reset="reset"><MzButton class="mz-verification-code" :disabled="!canRequest" :loading="pending || loading" @tap="request">{{ text }}</MzButton></slot></template>
