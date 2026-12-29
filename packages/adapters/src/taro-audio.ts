import { MizarError } from '../../core/src/errors.ts';
import { authorizationError } from './taro-authorization-error.ts';
import type { AudioPort, ManagedAudio } from '../../core/src/audio.ts';
import type { ManagedFile } from '../../core/src/types.ts';

type Listener = (value?: any) => void;
interface InnerAudio {
  src: string; volume: number; loop: boolean; currentTime: number; duration: number;
  play(): void; pause(): void; stop(): void; seek(position: number): void; destroy(): void;
  onCanplay(listener: Listener): void; offCanplay(listener: Listener): void;
  onPlay(listener: Listener): void; offPlay(listener: Listener): void;
  onPause(listener: Listener): void; offPause(listener: Listener): void;
  onStop(listener: Listener): void; offStop(listener: Listener): void;
  onSeeked(listener: Listener): void; offSeeked(listener: Listener): void;
  onEnded(listener: Listener): void; offEnded(listener: Listener): void;
  onTimeUpdate(listener: Listener): void; offTimeUpdate(listener: Listener): void;
  onError(listener: Listener): void; offError(listener: Listener): void;
}
interface Recorder {
  start(options: Record<string, unknown>): void; pause(): void; resume(): void; stop(): void;
  onStart(listener: Listener): void; offStart(listener: Listener): void;
  onPause(listener: Listener): void; offPause(listener: Listener): void;
  onResume(listener: Listener): void; offResume(listener: Listener): void;
  onStop(listener: Listener): void; offStop(listener: Listener): void;
  onError(listener: Listener): void; offError(listener: Listener): void;
  onInterruptionBegin?(listener: Listener): void; offInterruptionBegin?(listener: Listener): void;
}
export interface TaroAudioRuntime {
  canIUse?(name: string): boolean;
  createInnerAudioContext?(): InnerAudio;
  getRecorderManager?(): Recorder;
  onAppHide?(callback: () => void): void; offAppHide?(callback: () => void): void;
  onAppShow?(callback: () => void): void; offAppShow?(callback: () => void): void;
}
export interface TaroAudioFiles {
  supported: boolean;
  acquire(id: string): { file: ManagedFile; release(): void };
  register(source: string, size: number, check: () => void): Promise<ManagedFile>;
  size(source: string): Promise<number>;
  release(id: string): Promise<void>;
}
const recorderOwners = new WeakMap<Recorder, object>();
const error = (code: 'UNSUPPORTED' | 'CANCELLED' | 'INVALID_ARGUMENT' | 'MEDIA_ERROR' | 'PERMISSION_DENIED' | 'RESOURCE_EXHAUSTED' | 'TIMEOUT') => new MizarError(code, 'Mini-program audio operation did not complete');
type Session = { id: string; kind: 'player' | 'recorder'; state: string; volume: number; loop: boolean; sequence: number; audio?: InnerAudio; source?: { file: ManagedFile; release(): void }; recorder?: Recorder; file?: ManagedAudio; claimed?: boolean; closing: boolean; keep: boolean; busy: boolean; permissionPending: boolean; off: (() => void)[]; work: Promise<unknown>; final?: Promise<void>; finishResolve?: () => void; finishReject?: (error: unknown) => void; closeWork?: Promise<{ closed: true }> };

/** Official inner audio and singleton recorder; temporary recorder paths are copied, never deleted. */
export function createTaroAudioPort(taro: TaroAudioRuntime, files: TaroAudioFiles): AudioPort & { dispose(): void } {
  let disposed = false, foreground = true;
  const sessions = new Map<string, Session>(), listeners = new Set<(event: unknown) => void>();
  const playback = !!taro.createInnerAudioContext && taro.canIUse?.('createInnerAudioContext') === true && files.supported;
  const recording = !!taro.getRecorderManager && taro.canIUse?.('getRecorderManager') === true && files.supported;
  const check = (s: Session) => { if (disposed || s.closing || !foreground || sessions.get(s.id) !== s) throw error('CANCELLED'); };
  const snapshot = (s: Session) => ({ state: s.state, currentTime: Math.max(0, Number.isFinite(s.audio?.currentTime) ? s.audio!.currentTime : 0), duration: Math.max(0, Number.isFinite(s.audio?.duration) ? s.audio!.duration : s.file?.duration ?? 0), volume: s.volume, loop: s.loop });
  const emit = (s: Session, type: string, code?: string) => { if (!disposed && !s.closing) { const event = { ...snapshot(s), contextId: s.id, sequence: ++s.sequence, type, ...(code ? { errorCode: code } : {}) }; for (const listener of [...listeners]) listener(event); } };
  const state = (s: Session) => ({ snapshot: snapshot(s) });
  const releasePlayer = (s: Session) => { if (s.audio) { s.audio.destroy(); s.audio = undefined; } for (const off of s.off.splice(0)) off(); s.source?.release(); s.source = undefined; };
  async function close(s: Session): Promise<{ closed: true }> {
    if (s.closeWork) return s.closeWork; s.closing = true; s.keep = false;
    s.closeWork = s.work.catch(() => {}).then(async () => { releasePlayer(s); if (s.recorder) { s.recorder.stop(); await s.final; } if (s.file && !s.claimed) { await files.release(s.file.id); s.file = undefined; } sessions.delete(s.id); s.state = 'closed'; return { closed: true as const }; }).catch(failure => { s.closeWork = undefined; throw failure; }); return s.closeWork;
  }
  function wait(s: Session, object: InnerAudio | Recorder, on: string, off: string, work: () => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const target = object as unknown as Record<string, (listener: Listener) => void>; if (typeof target[on] !== 'function' || typeof target[off] !== 'function') { reject(error('UNSUPPORTED')); return; }
      let settled = false; const finish = (failure?: unknown) => { if (settled) return; settled = true; clearTimeout(timer); target[off](ready); object.offError(broken); failure ? reject(failure) : resolve(); };
      const ready = () => finish(), timer = setTimeout(() => finish(error('TIMEOUT')), 30000);
      const broken = (value?: unknown) => {
        const reason = on === 'onStart' ? authorizationError(String((value as { errMsg?: string })?.errMsg)) : undefined;
        finish(error(reason ?? 'MEDIA_ERROR'));
      };
      target[on](ready); object.onError(broken); try { work(); } catch (failure) { finish(failure); }
    });
  }
  async function player(s: Session, input: Record<string, unknown>) {
    const action = input.action;
    if (action === 'load') {
      if (!playback || typeof input.fileId !== 'string') throw error('UNSUPPORTED'); releasePlayer(s); s.source = files.acquire(input.fileId); s.audio = taro.createInnerAudioContext!(); const audio = s.audio;
      s.volume = input.volume as number; s.loop = input.loop as boolean; audio.volume = s.volume; audio.loop = s.loop;
      const ended = () => { s.state = 'ended'; emit(s, 'ended'); }, time = () => emit(s, 'timeupdate'); audio.onEnded(ended); audio.onTimeUpdate(time); s.off.push(() => audio.offEnded(ended), () => audio.offTimeUpdate(time));
      try { await wait(s, audio, 'onCanplay', 'offCanplay', () => { audio.src = s.source!.file.path; }); check(s); s.state = 'ready'; }
      catch (failure) { releasePlayer(s); throw failure; }
    } else {
      const audio = s.audio; if (!audio) throw error('INVALID_ARGUMENT');
      if (action === 'play') { await wait(s, audio, 'onPlay', 'offPlay', () => audio.play()); s.state = 'playing'; }
      else if (action === 'pause') { await wait(s, audio, 'onPause', 'offPause', () => audio.pause()); s.state = 'paused'; }
      else if (action === 'stop') { await wait(s, audio, 'onStop', 'offStop', () => audio.stop()); s.state = 'stopped'; }
      else if (action === 'seek') { if (typeof input.seconds !== 'number' || input.seconds > audio.duration) throw error('INVALID_ARGUMENT'); await wait(s, audio, 'onSeeked', 'offSeeked', () => audio.seek(input.seconds as number)); }
      else if (action === 'volume') { s.volume = input.volume as number; audio.volume = s.volume; }
      else throw error('UNSUPPORTED');
    }
    check(s); emit(s, 'statechange'); return state(s);
  }
  async function record(s: Session, input: Record<string, unknown>) {
    if (input.action === 'recordStart') {
      if (!recording) throw error('UNSUPPORTED'); const manager = taro.getRecorderManager!();
      if (recorderOwners.has(manager) || s.recorder || s.file) throw error('RESOURCE_EXHAUSTED');
      // Actual onStart/onStop are required; a JS start return is not microphone readiness.
      if (typeof manager.offStart !== 'function' || typeof manager.offStop !== 'function' || typeof manager.offError !== 'function') throw error('UNSUPPORTED');
      recorderOwners.set(manager, s); s.recorder = manager; s.keep = true; s.permissionPending = true;
      s.final = new Promise<void>((resolve, reject) => { s.finishResolve = resolve; s.finishReject = reject; }); s.final.catch(() => {});
      const stopped = (value?: { tempFilePath?: string; duration?: number }) => {
        s.permissionPending = false;
        void Promise.resolve().then(async () => {
          if (s.keep && !s.closing && !disposed) {
            if (typeof value?.tempFilePath !== 'string') throw error('MEDIA_ERROR'); const size = await files.size(value.tempFilePath); if (!Number.isSafeInteger(size) || size < 1 || size > 16 * 1024 * 1024) throw error('RESOURCE_EXHAUSTED');
            const file = await files.register(value.tempFilePath, size, () => check(s));
            s.file = { ...file, name: 'recording.mp3', mimeType: 'audio/mpeg', ...(Number.isFinite(value.duration) && Number(value.duration) > 0 ? { duration: Number(value.duration) / 1000 } : {}) };
          }
          s.state = 'stopped'; emit(s, 'ended'); s.finishResolve?.();
        }).catch(failure => { s.state = 'error'; emit(s, 'error', 'MEDIA_ERROR'); s.finishReject?.(failure); }).finally(() => {
          manager.offStop(stopped); manager.offError(broken); if (manager.offInterruptionBegin) manager.offInterruptionBegin(interruption); if (recorderOwners.get(manager) === s) recorderOwners.delete(manager); s.recorder = undefined;
        });
      };
      const broken = (value?: unknown) => {
        s.keep = false;
        const message = String((value as { errMsg?: string })?.errMsg);
        const beforeStart = s.permissionPending && authorizationError(message);
        const code = beforeStart || 'MEDIA_ERROR';
        const noRecording = s.permissionPending && (beforeStart || /auth|privacy|permission/i.test(message));
        s.permissionPending = false;
        emit(s, 'error', code);
        if (noRecording) {
          manager.offStop(stopped); manager.offError(broken); manager.offInterruptionBegin?.(interruption);
          if (recorderOwners.get(manager) === s) recorderOwners.delete(manager);
          s.recorder = undefined; s.finishReject?.(error(code)); return;
        }
        try { manager.stop(); } catch { /* Keep actual singleton owner until a stop receipt. */ }
      };
      const interruption = () => { s.keep = false; emit(s, 'interruption'); try { manager.stop(); } catch {} };
      manager.onStop(stopped); manager.onError(broken); if (manager.onInterruptionBegin && manager.offInterruptionBegin) manager.onInterruptionBegin(interruption);
      try { await wait(s, manager, 'onStart', 'offStart', () => manager.start({ duration: Number(input.maxDuration) * 1000, sampleRate: 44100, numberOfChannels: 1, encodeBitRate: 64000, format: 'mp3' })); s.permissionPending = false; check(s); s.state = 'recording'; }
      catch (failure) { s.keep = false; try { manager.stop(); } catch {} throw failure; }
    } else {
      if (input.action === 'recordCancel') { s.keep = false; if (s.recorder) s.recorder.stop(); await s.final; return { cancelled: true }; }
      if (input.action === 'recordStop') { if (!s.recorder && !s.file) throw error('INVALID_ARGUMENT'); if (s.recorder) s.recorder.stop(); await s.final; check(s); if (!s.file) throw error('MEDIA_ERROR'); s.claimed = true; return { file: s.file }; }
      if (!s.recorder) throw error('INVALID_ARGUMENT');
      if (input.action === 'recordPause') { await wait(s, s.recorder, 'onPause', 'offPause', () => s.recorder!.pause()); s.state = 'paused'; }
      else if (input.action === 'recordResume') { await wait(s, s.recorder, 'onResume', 'offResume', () => s.recorder!.resume()); s.state = 'recording'; }
      else throw error('INVALID_ARGUMENT');
    }
    check(s); emit(s, 'statechange'); return state(s);
  }
  const hidden = () => { foreground = false; for (const s of sessions.values()) { if (s.kind === 'recorder') { emit(s, 'interruption'); void close(s).catch(() => {}); } else if (s.audio && s.state === 'playing') { s.audio.pause(); s.state = 'paused'; emit(s, 'interruption'); } } }, shown = () => { foreground = true; };
  // Runtime/page context creates a new owner after entering again. No automatic recording resume.
  const observing = (playback || recording) && !!taro.onAppHide && !!taro.offAppHide && !!taro.onAppShow && !!taro.offAppShow;
  if (observing) { taro.onAppHide!(hidden); taro.onAppShow!(shown); }
  return {
    available: () => !disposed && (playback || recording),
    capabilities: () => ({ playback, recording, recorderPause: recording, interruption: !!taro.onAppHide && !!taro.offAppHide && !!taro.onAppShow && !!taro.offAppShow, routeChange: false, foregroundOnly: true }),
    async create(input) { if (disposed) throw error('CANCELLED'); if (sessions.has(input.contextId)) throw error('INVALID_ARGUMENT'); if (sessions.size >= 4) throw error('RESOURCE_EXHAUSTED'); sessions.set(input.contextId, { id: input.contextId, kind: input.kind, state: 'idle', volume: 1, loop: false, sequence: 0, closing: false, keep: false, busy: false, permissionPending: false, off: [], work: Promise.resolve() }); return { created: true }; },
    async command(input) { const s = sessions.get(input.contextId); if (!s) throw error('CANCELLED'); check(s); if (input.action === 'getState') return state(s); if (s.busy) throw error('RESOURCE_EXHAUSTED'); s.busy = true; s.work = Promise.resolve().then(() => s.kind === 'player' ? player(s, input) : record(s, input)); try { return await s.work; } finally { s.busy = false; } },
    async close(input) { const s = sessions.get(input.contextId); return s ? close(s) : { closed: true }; },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    dispose() { if (disposed) return; disposed = true; if (observing) { try { taro.offAppHide!(hidden); } catch {} try { taro.offAppShow!(shown); } catch {} } listeners.clear(); for (const s of sessions.values()) void close(s).catch(() => {}); },
  };
}
