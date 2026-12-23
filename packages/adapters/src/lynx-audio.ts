import { MizarError } from '../../core/src/errors.ts';
import type { AudioCapabilities, AudioPort } from '../../core/src/audio.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge, RuntimeEventEmitter } from './shared.ts';

export const audioOperations = ['createAudioContext', 'audioContextCommand', 'closeAudioContext'] as const;
export function createLynxAudioPort(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, events: RuntimeEventEmitter | null | undefined, ownedFiles: Set<string>): AudioPort & { dispose(): void } {
  const caller = bridge ? createBridgeCaller(bridge, 30000) : undefined;
  let disposed = false, listening = false;
  const listeners = new Set<(event: unknown) => void>(), ids = new Set<string>();
  const publish = (value: unknown) => { if (!disposed) for (const callback of [...listeners]) { try { callback(Array.isArray(value) ? value[0] : value); } catch { /* Keep peer contexts independent. */ } } };
  function detach() {
    if (!listening) return;
    listening = false;
    try { events?.removeListener('MizarAudioEvent', publish); } catch { /* Retired emitters must not interrupt the rest of runtime cleanup. */ }
  }
  const available = () => !disposed && !!caller && audioOperations.every(operation => operations.has(operation));
  const capabilities = (): AudioCapabilities => ({ playback: available(), ...(available() && operations.has('audioMixWithOthers') ? { mixWithOthers: true } : {}), recording: available() && operations.has('recordAudio'), recorderPause: available() && operations.has('pauseAudioRecording'), interruption: available() && operations.has('audioInterruptionEvents'), routeChange: available() && operations.has('audioRouteEvents'), foregroundOnly: true });
  const late = (value: unknown) => { const file = (value as { file?: { id?: unknown } })?.file; if (typeof file?.id === 'string' && !ownedFiles.has(file.id)) { try { bridge?.invoke?.('releaseFiles', JSON.stringify({ ids: [file.id] }), () => {}); } catch {} } };
  async function call(action: string, payload: Record<string, unknown>) { await ready; if (disposed) throw new MizarError('CANCELLED', 'Audio adapter is disposed'); if (!available()) throw new MizarError('UNSUPPORTED', 'This host has no owned audio backend'); if(action==='audioContextCommand'&&payload.action==='load'&&(typeof payload.fileId!=='string'||!ownedFiles.has(payload.fileId)))throw new MizarError('INVALID_ARGUMENT','Audio source is foreign or released');return caller!.call('invoke', [action, JSON.stringify(payload)], 120000, late); }
  return {
    prepare: () => ready, available, capabilities,
    async create(input) { const value = await call('createAudioContext', input) as { created: true }; if (value?.created === true) ids.add(input.contextId); return value; },
    async command(input) { if(input.action==='load'&&(typeof input.fileId!=='string'||!ownedFiles.has(input.fileId)))throw new MizarError('INVALID_ARGUMENT','Audio source is foreign or released');const value = await call('audioContextCommand', input), file = (value as { file?: { id?: unknown } })?.file; if (typeof file?.id === 'string') ownedFiles.add(file.id); return value; },
    async close(input) { await ready; if (!caller) throw new MizarError('UNSUPPORTED', 'Audio release transport unavailable'); const value = await caller.call('invoke', ['closeAudioContext', JSON.stringify(input)], 120000) as { closed: true }; if (value?.closed === true) ids.delete(input.contextId); return value; },
    subscribe(callback) {
      if (disposed) throw new MizarError('CANCELLED', 'Audio adapter is disposed');
      listeners.add(callback);
      if (!listening && events) {
        listening = true;
        try { events.addListener('MizarAudioEvent', publish); }
        catch (error) { listeners.delete(callback); detach(); throw new MizarError('UNSUPPORTED', 'Audio event transport is unavailable', { cause: error }); }
      }
      return () => { listeners.delete(callback); if (!listeners.size) detach(); };
    },
    dispose() { if (disposed) return; disposed = true; listeners.clear(); detach(); for (const contextId of ids) try { bridge?.invoke?.('closeAudioContext', JSON.stringify({ contextId }), () => {}); } catch {} ids.clear(); caller?.dispose(); },
  };
}
