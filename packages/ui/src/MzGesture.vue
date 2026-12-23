<script setup lang="ts">
import { onMounted, onHide, onShow, onUnload, onUnmounted, usePageContext, watch } from '@mizar/vue';
import { MzGestureSurface, canQueryUiRects } from '@mizar/ui-platform';
import { MizarError } from '@mizar/core';
import { bindGesture } from '../../core/src/gesture-binding.ts';
import { gestureId as validateId } from '../../core/src/gesture.ts';
import type { GestureEvent } from '../../core/src/gesture.ts';
import { useMeasuredGesture } from './use-measured-gesture.ts';
import { createGestureRecognizer } from './public-gesture.ts';
import { uiMeasureId } from './use-ui-measurement.ts';
defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<{ gestureId?: string; disabled?: boolean }>(), { disabled: false });
const emit = defineEmits<{ gesture: [value: GestureEvent]; unavailable: [error: MizarError] }>();
const rootId = uiMeasureId('gesture'), subscribers = new Map<(value: GestureEvent) => void, (error: unknown) => void>(), retires = new Set<() => void>();
let scope: ReturnType<typeof usePageContext> | undefined; try { scope = usePageContext(); } catch {}
let alive = true, mounted = false, shown = scope?.visible ?? false, unbind: (() => void) | undefined;
const initialId = props.gestureId, active = () => alive && mounted && shown && !!scope?.visible && !scope.unloaded && !props.disabled && props.gestureId === initialId;
function publish(value: GestureEvent) { if (!active()) return; emit('gesture', value); for (const listener of [...subscribers.keys()]) { if (!active()) return; if (subscribers.has(listener)) listener({ ...value, position: { ...value.position }, translation: { ...value.translation } }); } }
const recognizer = createGestureRecognizer(publish);
function unavailable(error: unknown) { const safe = new MizarError(error instanceof MizarError ? error.code : 'SYSTEM_ERROR', 'The gesture surface could not measure actual input'); emit('unavailable', safe); for (const callback of [...subscribers.values()]) callback(safe); }
const measured = useMeasuredGesture({ enabled: active, ids: () => [rootId], ancestorId: rootId, multiple: true, retainEnded: true, start: value => recognizer.start(value, value.startedAt), move: value => recognizer.move(value, value.timestamp), end: value => recognizer.end(value, value.timestamp), longPress: (_value, at) => recognizer.nativeLongPress(at), cancel: () => recognizer.cancel(Date.now()), unavailable });
const { begin, move, finish, longPress } = measured;
function cancel() { if (!measured.cancel()) recognizer.cancel(Date.now()); }
function retire() { cancel(); for (const listener of [...retires]) listener(); }
onMounted(() => { mounted = true; if (initialId === undefined) return; try { validateId(initialId); if (!scope) throw new MizarError('NOT_INITIALIZED', 'A public gesture requires a real page owner'); unbind = bindGesture({ gestureId: initialId, key: scope.key + ':' + rootId, active, available: canQueryUiRects, subscribe(listener, onError) { subscribers.set(listener, onError); return () => subscribers.delete(listener); }, onRetire(listener) { retires.add(listener); return () => retires.delete(listener); } }); } catch (error) { unavailable(error); } });
watch(() => props.gestureId, value => { if (value === initialId) return; retire(); unbind?.(); unbind = undefined; unavailable(new MizarError('INVALID_ARGUMENT', 'gestureId is immutable; remount MzGesture')); }); watch(() => props.disabled, value => { if (value) retire(); });
onHide(() => { retire(); shown = false; }); onShow(() => { shown = true; }); onUnload(() => { retire(); shown = false; unbind?.(); unbind = undefined; }); onUnmounted(() => { retire(); alive = false; unbind?.(); subscribers.clear(); retires.clear(); });
</script>
<template><MzGestureSurface v-bind="$attrs" :id="rootId" :enabled="!disabled" @begin="begin" @move="move" @finish="finish" @longpress="longPress" @cancel="cancel" @layoutchange="cancel"><slot /></MzGestureSurface></template>
