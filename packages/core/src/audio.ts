import { MizarError, normalizeMizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';

export type AudioState = 'idle' | 'ready' | 'playing' | 'paused' | 'stopped' | 'ended' | 'recording' | 'closed' | 'error';
export interface ManagedAudio { id: string; path: string; size: number; name?: string; mimeType: string; duration?: number }
export interface AudioSnapshot { state: AudioState; currentTime: number; duration: number; volume: number; loop: boolean }
export interface AudioEvent extends AudioSnapshot { contextId: string; sequence: number; type: 'statechange' | 'timeupdate' | 'ended' | 'interruption' | 'routechange' | 'error'; errorCode?: string }
export interface AudioCapabilities { playback: boolean; mixWithOthers?: boolean; recording: boolean; recorderPause: boolean; interruption: boolean; routeChange: boolean; foregroundOnly: true }
export interface AudioPort {
  prepare?(): Promise<void>;
  available(): boolean;
  capabilities(): AudioCapabilities;
  create(input: { contextId: string; kind: 'player' | 'recorder' }): Promise<{ created: true }>;
  command(input: { contextId: string; action: string; [key: string]: unknown }): Promise<unknown>;
  close(input: { contextId: string }): Promise<{ closed: true }>;
  subscribe(publish: (event: unknown) => void): () => void;
}
export interface AudioOwner { active(): boolean; onRetire(close: () => void): () => void }
export interface AudioContext {
  readonly id: string;
  load(input: { fileId: string; loop?: boolean; volume?: number; mixWithOthers?: boolean }): Promise<AudioSnapshot>;
  play(): Promise<AudioSnapshot>; pause(): Promise<AudioSnapshot>; stop(): Promise<AudioSnapshot>;
  seek(seconds: number): Promise<AudioSnapshot>; setVolume(volume: number): Promise<AudioSnapshot>;
  getState(): Promise<AudioSnapshot>; onChange(listener: (event: AudioEvent) => void): () => void;
  close(): Promise<void>;
}
export interface RecorderContext {
  readonly id: string;
  start(input?: { maxDuration?: number }): Promise<AudioSnapshot>;
  pause(): Promise<AudioSnapshot>; resume(): Promise<AudioSnapshot>;
  stop(): Promise<ManagedAudio>; cancel(): Promise<void>;
  getState(): Promise<AudioSnapshot>; onChange(listener: (event: AudioEvent) => void): () => void;
  close(): Promise<void>;
}
const emptyCapabilities = (): AudioCapabilities => ({ playback: false, recording: false, recorderPause: false, interruption: false, routeChange: false, foregroundOnly: true });
let serial = 0;
const token = () => `mz-audio-${Date.now().toString(36)}-${++serial}-${Math.random().toString(36).slice(2, 10)}`;
const bounded = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
function snapshot(input: unknown): AudioSnapshot {
  const value = sandboxFields(input, ['state', 'currentTime', 'duration', 'volume', 'loop']);
  if (!['idle', 'ready', 'playing', 'paused', 'stopped', 'ended', 'recording', 'closed', 'error'].includes(String(value.state)) || !bounded(value.currentTime, 0, 86400) || !bounded(value.duration, 0, 86400) || !bounded(value.volume, 0, 1) || typeof value.loop !== 'boolean') throw new MizarError('MEDIA_ERROR', 'Audio backend returned an invalid state');
  return value as unknown as AudioSnapshot;
}
function audioFile(input: unknown): ManagedAudio {
  const value = sandboxFields(input, ['id', 'path', 'size', 'name', 'mimeType', 'duration']);
  if (typeof value.id !== 'string' || !value.id || value.id.length > 256 || typeof value.path !== 'string' || !value.path || value.path.length > 8192 || !Number.isSafeInteger(value.size) || Number(value.size) < 1 || Number(value.size) > 16 * 1024 * 1024 || typeof value.mimeType !== 'string' || !['audio/mp4', 'audio/aac', 'audio/mpeg', 'audio/webm', 'audio/ogg', 'audio/wav'].includes(value.mimeType) || value.name !== undefined && (typeof value.name !== 'string' || value.name.length > 256) || value.duration !== undefined && !bounded(value.duration, 0, 301)) throw new MizarError('MEDIA_ERROR', 'Recorder returned an invalid owned audio file');
  return value as unknown as ManagedAudio;
}
/** Contexts are owned by a runtime/page. No URL fetching or automatic microphone action. */
export function createAudioAPI(port: AudioPort | undefined, ownerSource?: () => AudioOwner | undefined, releaseFile?: (id: string) => Promise<unknown>) {
  let disposed = false;
  const contexts = new Set<{ close(): Promise<void> }>();
  function make(kind: 'player' | 'recorder') {
    if (disposed) throw new MizarError('CANCELLED', 'Audio runtime is disposed');
    if (contexts.size >= 4) throw new MizarError('RESOURCE_EXHAUSTED', 'This runtime already owns four audio contexts');
    const owner = ownerSource?.(), id = token(), listeners = new Set<(event: AudioEvent) => void>();
    let dead = false, created: Promise<void> | undefined, closing: Promise<void> | undefined, work: Promise<unknown> = Promise.resolve(), lastSequence = -1;
    const active = () => { if (disposed || dead || owner && !owner.active()) throw new MizarError('CANCELLED', 'Audio context was retired'); };
    const ready = async (requiresMix: boolean) => { active(); await port?.prepare?.(); active(); if (!port?.available() || !port.capabilities()[kind === 'player' ? 'playback' : 'recording']) throw new MizarError('UNSUPPORTED', 'Requested audio backend is unavailable');
      // 在能力握手之后、分配原生播放器之前拒绝不支持混音的基座。
      if (requiresMix && port.capabilities().mixWithOthers !== true) throw new MizarError('UNSUPPORTED', 'Audio backend does not support mixing with other playback');
      if (!created) created = port.create({ contextId: id, kind }).then(receipt => { if (receipt?.created !== true) throw new MizarError('MEDIA_ERROR', 'Audio owner was not created'); }); await created; active(); };
    const off = port?.subscribe(value => {
      if (dead || disposed || owner && !owner.active()) return;
      try {
        const event = sandboxFields(value, ['contextId', 'sequence', 'type', 'state', 'currentTime', 'duration', 'volume', 'loop', 'errorCode']);
        if (event.contextId !== id || !Number.isSafeInteger(event.sequence) || Number(event.sequence) <= lastSequence || !['statechange', 'timeupdate', 'ended', 'interruption', 'routechange', 'error'].includes(String(event.type))) return;
        const state = snapshot({ state: event.state, currentTime: event.currentTime, duration: event.duration, volume: event.volume, loop: event.loop });
        lastSequence = Number(event.sequence); const output = { ...state, contextId: id, sequence: lastSequence, type: event.type, ...(typeof event.errorCode === 'string' ? { errorCode: event.errorCode } : {}) } as AudioEvent;
        for (const listener of [...listeners]) { try { listener(output); } catch { /* One observer cannot stop the backend. */ } }
      } catch { /* Malformed or late host packets are ignored. */ }
    });
    let offOwner: (() => void) | undefined;
    const context = {
      id,
      onChange(listener: (event: AudioEvent) => void) { active(); if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Audio observer must be a function'); listeners.add(listener); return () => listeners.delete(listener); },
      close(): Promise<void> {
        if (closing) return closing;
        dead = true; listeners.clear(); off?.(); offOwner?.();
        // Do not release the backend while its current OS command or final file is pending.
        closing = work.catch(() => {}).then(async () => { if (created) { await created.catch(() => {}); const receipt = await port!.close({ contextId: id }); if (receipt?.closed !== true) throw new MizarError('MEDIA_ERROR', 'Audio resources are still releasing'); } contexts.delete(context); }).catch(error => { closing = undefined; throw normalizeMizarError(error, 'MEDIA_ERROR', 'audio.close'); });
        return closing;
      },
    };
    contexts.add(context); offOwner = owner?.onRetire(() => { void context.close().catch(() => {}); });
    if (owner && !owner.active()) { void context.close().catch(() => {}); throw new MizarError('CANCELLED', 'Audio page already retired'); }
    function command<T>(action: string, input: Record<string, unknown>, validate: (value: unknown) => T): Promise<T> {
      active();
      const operation = work.catch(() => {}).then(async () => { await ready(action === 'load' && input.mixWithOthers === true);
        const raw = await port!.command({ contextId: id, action, ...input }); try { if (dead || disposed || owner && !owner.active()) throw new MizarError('CANCELLED', 'Audio page retired before completion'); return validate(raw); } catch (failure) { if (action === 'recordStop') { const file = (raw as { file?: { id?: unknown } })?.file; if (typeof file?.id === 'string') await releaseFile?.(file.id).catch(() => {}); } throw failure; } });
      work = operation; return operation.catch(error => { throw normalizeMizarError(error, 'MEDIA_ERROR', `audio.${action}`); });
    }
    const state = (raw: unknown) => snapshot((raw as { snapshot?: unknown })?.snapshot);
    const getState = () => command('getState', {}, state);
    if (kind === 'player') return { ...context, getState,
      load(input: { fileId: string; loop?: boolean; volume?: number; mixWithOthers?: boolean }) {
        const args = sandboxFields(input, ['fileId', 'loop', 'volume', 'mixWithOthers']), volume = args.volume ?? 1, loop = args.loop ?? false;
        if (typeof args.fileId !== 'string' || !args.fileId || args.fileId.length > 256 || !bounded(volume, 0, 1) || typeof loop !== 'boolean' || (args.mixWithOthers !== undefined && typeof args.mixWithOthers !== 'boolean')) throw new MizarError('INVALID_ARGUMENT', 'Invalid owned audio source or playback options');
        // 未启用混音时沿用原协议，旧基座仍可正常播放普通媒体。
        return command('load', { fileId: args.fileId, volume, loop, ...(args.mixWithOthers === true ? { mixWithOthers: true } : {}) }, state);
      },
      play: () => command('play', {}, state), pause: () => command('pause', {}, state), stop: () => command('stop', {}, state),
      seek(seconds: number) { if (!bounded(seconds, 0, 86400)) throw new MizarError('INVALID_ARGUMENT', 'Audio seek must be 0..86400 seconds'); return command('seek', { seconds }, state); },
      setVolume(volume: number) { if (!bounded(volume, 0, 1)) throw new MizarError('INVALID_ARGUMENT', 'Audio volume must be 0..1'); return command('volume', { volume }, state); },
    } as AudioContext;
    return { ...context, getState,
      start(input: { maxDuration?: number } = {}) { const args = sandboxFields(input, ['maxDuration']), maxDuration = args.maxDuration ?? 60; if (!Number.isInteger(maxDuration) || !bounded(maxDuration, 1, 300)) throw new MizarError('INVALID_ARGUMENT', 'Recording limit must be 1..300 seconds'); return command('recordStart', { maxDuration }, state); },
      pause: () => command('recordPause', {}, state), resume: () => command('recordResume', {}, state),
      stop: () => command('recordStop', {}, raw => audioFile((raw as { file?: unknown })?.file)),
      cancel: () => command('recordCancel', {}, raw => { if ((raw as { cancelled?: unknown })?.cancelled !== true) throw new MizarError('MEDIA_ERROR', 'Recorder did not acknowledge cancellation'); }),
    } as RecorderContext;
  }
  return {
    getAudioCapabilities: (): AudioCapabilities => !disposed && port?.available() ? port.capabilities() : emptyCapabilities(),
    createAudioContext: () => make('player') as AudioContext,
    createRecorderContext: () => make('recorder') as RecorderContext,
    dispose() { if (disposed) return; disposed = true; for (const context of [...contexts]) void context.close().catch(() => {}); },
  };
}
export type AudioAPI = Pick<ReturnType<typeof createAudioAPI>, 'getAudioCapabilities' | 'createAudioContext' | 'createRecorderContext'>;
