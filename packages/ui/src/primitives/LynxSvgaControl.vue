<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs } = __mizarUseRpxRenderer();

import { onMounted, onUnmounted } from '@mizar/vue';
import { MizarError } from '@mizar/core';
import { invokeSvgaAfterMount } from './lynx-svga-invoke.ts';
import type { SvgaPreparation, SvgaViewPort } from '../../../core/src/svga.ts';
import { preflightSvga } from '../../../adapters/src/svga-preflight.mjs';
import { svgaBytes, svgaBase64 } from '../../../adapters/src/svga-codec.mjs';
import { createBridgeCaller, getRuntimeBridge } from '../../../adapters/src/shared.ts';
defineOptions({ inheritAttrs: false });
const props = defineProps<{ viewId: string }>();
const emit = defineEmits<{ ready: [value: SvgaViewPort]; state: [value: unknown] }>();
interface Query { select(selector: string): { invoke(options: { method: string; params: Record<string, unknown>; success(value: unknown): void; fail(error: unknown): void }): Query }; exec(): void }
declare const lynx: { createSelectorQuery?(): Query } | undefined;
let disposed = false;
let currentGeneration: unknown;
const webCaller = __MIZAR_TARGET__ === 'web' && getRuntimeBridge() ? createBridgeCaller(getRuntimeBridge()!, 600000) : undefined;
function command(payload: Record<string, unknown>, scratch?: SvgaPreparation): Promise<unknown> {
  if (disposed && payload.action !== 'dispose') return Promise.reject(new MizarError('CANCELLED', 'SVGA element was disposed'));
  currentGeneration = payload.generation;
  let info: unknown;
  let portable: Record<string, unknown> | undefined;
  if (payload.action === 'load') {
    try {
      const { base64, nativePrepare, ...options } = payload;
      if (__MIZAR_TARGET__ !== 'web' && scratch?.visual) {
        info = scratch.visual.info;
        payload = { ...options, ...scratch.visual, audio: { assets: [], cues: [] } };
      } else if (__MIZAR_TARGET__ !== 'web' && nativePrepare === true) {
        portable = { ...options, base64 };
        payload = { ...options, sourceBase64: base64 };
      } else {
        const prepared = preflightSvga(svgaBytes(base64), __MIZAR_TARGET__ === 'web' ? 'compressed' : 'inflated');
        info = prepared.info;
        const visual = __MIZAR_TARGET__ === 'web'
          ? { base64: svgaBase64(prepared.compressed), matte: prepared.movie.sprites.some(sprite => sprite.matteKey)
              ? prepared.movie.sprites.map(({ imageKey, matteKey }) => ({ imageKey, matteKey })) : undefined }
          : { inflatedBase64: svgaBase64(prepared.inflated) };
        payload = { ...options, ...visual, info, audio: { assets: prepared.audio.assets.map(asset => ({
          key: asset.key, mimeType: asset.mimeType, durationMs: asset.durationMs, base64: svgaBase64(asset.bytes)
        })), cues: prepared.audio.cues } };
        if (__MIZAR_TARGET__ !== 'web' && scratch && !prepared.audio.assets.length && !prepared.audio.cues.length) {
          scratch.visual = { inflatedBase64: payload.inflatedBase64 as string, info: prepared.info };
        }
      }
    } catch (error) { return Promise.reject(error); }
  }
  if (__MIZAR_TARGET__ === 'web') {
    if (!webCaller) return Promise.reject(new MizarError('UNSUPPORTED','Scoped Web SVGA bridge is unavailable'));
    return webCaller.call('invoke',['svgaCommand',JSON.stringify({viewId:props.viewId,payload})]).then(packet => {
      const value = packet as {error?:{code?:string;message?:string}};
      if(value?.error) throw Object.assign(new Error(value.error.message),{code:value.error.code});
      return payload.action === 'load' ? info : undefined;
    });
  }
  const invoke = () => new Promise<unknown>((resolve, reject) => {
    if (typeof lynx === 'undefined' || !lynx.createSelectorQuery) { reject(new MizarError('UNSUPPORTED', 'Native SVGA view invocation is unavailable')); return; }
    let settled = false; const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'SVGA renderer did not settle')), 600000);
    function fail(error: unknown) { if (!settled) { settled = true; clearTimeout(timer); reject(error); } }
    try { const query = lynx.createSelectorQuery().select('#' + props.viewId).invoke({ method: 'mizarSvga', params: payload,
      fail, success(value) { if (settled) return; const envelope = value as { error?: { code?: string; message?: string }; data?: unknown }; if (envelope?.error) { fail(Object.assign(new Error(envelope.error.message), { code: envelope.error.code })); return; } settled = true; clearTimeout(timer); resolve(portable ? envelope?.data : payload.action === 'load' ? info : undefined); } }); query.exec(); } catch (error) { fail(error); }
  });
  if (payload.action !== 'load') return invoke();
  const current = () => !disposed && payload.generation === currentGeneration;
  return invokeSvgaAfterMount(invoke, current).catch(error => {
    // Only a pre-decoder miss can fall back. Never replay a renderer operation.
    if (portable && current() && error?.code === 'SVGA_PORTABLE') return command(portable, scratch);
    throw error;
  });
}
const port: SvgaViewPort = { command, dispose() { if (disposed) return; disposed = true; void command({ action: 'dispose', generation: 2147483647 }).catch(() => {}); } };
onMounted(() => emit('ready', port)); onUnmounted(() => { port.dispose(); webCaller?.dispose(); });
function state(event: unknown) { emit('state', (event as { detail?: unknown })?.detail ?? event); }
</script>
<template><mizar-svga v-bind="__mizarRpxAttrs($attrs)" :id="viewId" :flatten="false" @svgastate="state" /></template>
