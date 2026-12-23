<script setup lang="ts">
import { onMounted, onHide, onShow, onUnload, onUnmounted, usePageContext, watch } from '@mizar/vue';
import { MzView } from '@mizar/ui-platform';
import { mz, MizarError } from '@mizar/core';
import { bindMotion } from '../../core/src/motion-binding.ts';
import { motionId as validateId } from '../../core/src/motion.ts';
import type { MotionEvent } from '../../core/src/motion.ts';
import { canUseNativeMotion, nativeMotionProperties, startNativeMotion, cancelNativeMotion } from './lynx-motion.ts';
import { uiMeasureId } from './use-ui-measurement.ts';
defineOptions({ inheritAttrs: false });
const props = defineProps<{ motionId: string }>(), emit = defineEmits<{ unavailable: [error: MizarError] }>();
const rootId = uiMeasureId('motion'), listeners = new Set<(event: MotionEvent) => void>(), retires = new Set<() => void>(), initialId = props.motionId;
let scope: ReturnType<typeof usePageContext> | undefined; try { scope = usePageContext(); } catch {}
let alive = true, mounted = false, shown = scope?.visible ?? false, platform: string | undefined, unbind: (() => void) | undefined;
const active = () => alive && mounted && shown && !!scope?.visible && !scope.unloaded;
const retire = () => { for (const listener of [...retires]) listener(); };
function unavailable(error: unknown) { emit('unavailable', new MizarError(error instanceof MizarError ? error.code : 'SYSTEM_ERROR', 'The motion surface could not bind a confirmed native renderer')); }
function event(type: MotionEvent['type'], raw: unknown) { if (!active()) return; const detail = (raw as { detail?: { animation_name?: unknown } })?.detail; if (typeof detail?.animation_name !== 'string') return; for (const listener of [...listeners]) listener({ id: detail.animation_name, type, timestamp: Date.now() }); }
onMounted(() => { mounted = true; try { validateId(initialId); if (!scope) throw new MizarError('NOT_INITIALIZED', 'Motion requires a real page owner'); unbind = bindMotion({ motionId: initialId, key: scope.key + ':' + rootId, active, available: () => canUseNativeMotion(rootId, platform), properties: () => nativeMotionProperties(rootId, platform), async start(name, options, signal) { if (!active() || signal.cancelled) throw new MizarError('CANCELLED', 'Motion owner is hidden'); if (!canUseNativeMotion(rootId, platform)) throw new MizarError('UNSUPPORTED', 'Confirmed native motion is unavailable'); await startNativeMotion(rootId, name, options, signal); if (!active() || signal.cancelled) throw new MizarError('CANCELLED', 'Motion owner was retired'); }, cancel: name => cancelNativeMotion(rootId, name), subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }, onRetire(listener) { retires.add(listener); return () => retires.delete(listener); } });
    if (__MIZAR_TARGET__ === 'lynx') void mz.getHostAppInfo().then(info => { if (alive) platform = info.platform; }).catch(unavailable);
  } catch (error) { unavailable(error); } });
watch(() => props.motionId, value => { if (value === initialId) return; retire(); unbind?.(); unbind = undefined; unavailable(new MizarError('INVALID_ARGUMENT', 'motionId is immutable; remount MzMotion')); });
onHide(() => { shown = false; retire(); }); onShow(() => { shown = true; }); onUnload(() => { shown = false; retire(); unbind?.(); unbind = undefined; }); onUnmounted(() => { alive = false; retire(); unbind?.(); listeners.clear(); retires.clear(); });
</script>
<template><MzView v-bind="$attrs" :id="rootId" :flatten="false" @animationstart="event('start', $event)" @animationend="event('end', $event)" @animationcancel="event('cancel', $event)"><slot /></MzView></template>
