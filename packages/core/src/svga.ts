import { MizarError, normalizeMizarError } from './errors.ts';
import { sandboxFields, SANDBOX_FILE_BYTES, SVGA_INPUT_BYTES, svgaInputBase64Size } from './sandbox-files.mjs';
import { createCancellationController } from './cancellation.ts';
import type { SvgaSource, SvgaSourceLoader } from './svga-source.ts';
import type {MizarErrorCode} from './types.ts';
export interface SvgaInfo { width: number; height: number; frames: number; fps: number; sprites: number; images: number; audios?: number }
export interface SvgaLoadOptions { fileId?: string; base64?: string; url?: string; cache?: boolean; autoPlay?: boolean; loops?: number; muted?:boolean; volume?:number; timeout?: number; signal?: AbortSignal }
export interface SvgaContext { load(options: SvgaLoadOptions): Promise<SvgaInfo>; play(options?: { reverse?: boolean }): Promise<void>; pause(): Promise<void>; stop(options?: { clear?: boolean }): Promise<void>; seek(options: { frame: number; play?: boolean }): Promise<void>; setAudio(options:{muted?:boolean;volume?:number}):Promise<void>; clear(): Promise<void>; getState(): string }
/** Private renderer scratch ownership, supplied by the same adapter as its files. */
export interface SvgaAudioFilePort {
  readonly supported: boolean;
  temporary(data: ArrayBuffer, extension: 'wav' | 'mp3', guard: () => boolean): Promise<string>;
  remove(path: string): Promise<void>;
  pin(): () => void;
}
/** Private one-load scratch, never forwarded as a native command parameter. */
interface SvgaVisual { inflatedBase64: string; info: SvgaInfo }
export interface SvgaPreparation { visual?: SvgaVisual }
export interface SvgaViewPort { command(payload: Record<string, unknown>, preparation?: SvgaPreparation): Promise<unknown>; dispose(): void; setAudioFiles?(files: SvgaAudioFilePort): void }
export interface SvgaSnapshot { state: string; info?: SvgaInfo; frame?: number; error?: MizarError }
export interface SvgaBinding { viewId: string; attach(port: SvgaViewPort): void; observe(value: unknown): void; stop(): Promise<void>; unbind(): void }
export interface SvgaFilePort { readManagedFile(options: { fileId: string; maxBytes: number; purpose?: 'svga' }): Promise<unknown>; createSvgaAudioFiles?(): SvgaAudioFilePort; supportsSvgaPreparation?(): boolean }
let sequence = 0;
const id = (value: unknown) => { if (typeof value !== 'string' || !/^[A-Za-z0-9_.:-]{1,80}$/.test(value)) throw new MizarError('INVALID_ARGUMENT', 'animationId must be 1..80 ASCII identifier characters'); return value; };
const validInfo = (value: unknown): SvgaInfo => { const info = value as SvgaInfo; if (!info || !Number.isFinite(info.width) || !Number.isFinite(info.height) || info.width < 1 || info.width > 2048 || info.height < 1 || info.height > 2048 || !Number.isInteger(info.frames) || info.frames < 1 || info.frames > 1200 || !Number.isInteger(info.fps) || info.fps < 1 || info.fps > 60 || !Number.isInteger(info.sprites) || info.sprites < 1 || info.sprites > 640 || !Number.isInteger(info.images) || info.images < 0 || info.images > 512 || info.audios !== undefined && (!Number.isInteger(info.audios) || info.audios < 1 || info.audios > 4)) throw new MizarError('MEDIA_ERROR', 'SVGA backend returned invalid metadata'); return { width: info.width, height: info.height, frames: info.frames, fps: info.fps, sprites: info.sprites, images: info.images,...(info.audios ? {audios:info.audios} : {}) }; };
const audioOptions = (options:Record<string,unknown>) => { if (options.muted !== undefined && typeof options.muted !== 'boolean' || options.volume !== undefined && (typeof options.volume !== 'number' || !Number.isFinite(options.volume) || options.volume < 0 || options.volume > 1)) throw new MizarError('INVALID_ARGUMENT','SVGA audio needs boolean muted and volume 0..1'); };
export function createSvgaAPI(adapter?: Partial<SvgaFilePort>, sources?: SvgaSourceLoader) {
  // One accepted silent visual per runtime. Match actual bytes, never a file id
  // or URL; input access, host admission and playback options run on every load.
  let recent: { source: string; visual: SvgaVisual } | undefined;
  let disposed = false; const views = new Map<string, { context: SvgaContext; binding: SvgaBinding }>();
  function bind(name: string, listener: (value: SvgaSnapshot) => void, defaults: { cache?: () => boolean } = {}): SvgaBinding {
    if (disposed) throw new MizarError('CANCELLED', 'SVGA runtime disposed'); id(name); if (views.has(name)) throw new MizarError('INVALID_ARGUMENT', 'animationId is already mounted'); if (views.size >= 4) throw new MizarError('RESOURCE_EXHAUSTED', 'At most four SVGA view owners may be mounted in one runtime');
    const viewId = `mizar-svga-${Date.now().toString(36)}-${++sequence}`;
    let port: SvgaViewPort | undefined, bound = true, generation = 0, state = 'idle', info: SvgaInfo | undefined, decodePending = false, cachedLoadPending = false;
    const cancels = new Set<(error: MizarError) => void>();
    const update = (next: string, error?: MizarError, frame?: number) => { state = next; if (bound) listener({ state, ...(info ? { info } : {}), ...(error ? { error } : {}), ...(frame === undefined ? {} : { frame }) }); };
    const active = () => { if (!bound || disposed) throw new MizarError('CANCELLED', 'SVGA view is no longer active'); if (!port) throw new MizarError('UNSUPPORTED', 'SVGA view renderer is unavailable'); };
    const send = (action: string, payload = {}, revision = generation, preparation?: SvgaPreparation) => { active(); return port!.command({ action, generation: revision, ...payload }, preparation); };
    async function stop(clear = true) {
      const revision = ++generation; for (const cancel of [...cancels]) cancel(new MizarError('CANCELLED', 'SVGA load was stopped'));
      if (!port) return;
      await port.command({ action: 'stop', generation: revision, clear }); update('stopped');
    }
    const context: SvgaContext = {
      async load(input) {
        active(); const options = sandboxFields(input, ['fileId', 'base64', 'url', 'cache', 'autoPlay', 'loops', 'muted', 'volume', 'timeout', 'signal']) as SvgaLoadOptions;
        audioOptions(options as Record<string,unknown>);
        if ([options.fileId, options.base64, options.url].filter(value => value !== undefined).length !== 1 || options.fileId !== undefined && (typeof options.fileId !== 'string' || !options.fileId || options.fileId.length > 256) || options.base64 !== undefined && (typeof options.base64 !== 'string' || svgaInputBase64Size(options.base64) < 6) || options.url !== undefined && (typeof options.url !== 'string' || !options.url) || options.cache !== undefined && typeof options.cache !== 'boolean') throw new MizarError('INVALID_ARGUMENT', 'SVGA load requires exactly one fileId, base64 or URL, and a boolean cache option');
        if (options.autoPlay !== undefined && typeof options.autoPlay !== 'boolean' || options.loops !== undefined && (!Number.isInteger(options.loops) || options.loops < 0 || options.loops > 1000)) throw new MizarError('INVALID_ARGUMENT', 'Invalid SVGA playback options');
        const timeout = options.timeout ?? 30000, signal = options.signal;
        if (!Number.isInteger(timeout) || timeout < 1 || timeout > 600000 || signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw new MizarError('INVALID_ARGUMENT', 'Invalid SVGA waiting policy');
        if (decodePending) throw new MizarError('RESOURCE_EXHAUSTED', 'Previous SVGA decoding is still active'); if (signal?.aborted) throw new MizarError('CANCELLED', 'SVGA loading was cancelled');
        decodePending = true; let revision = ++generation; info = undefined; update('loading');
        return new Promise<SvgaInfo>((resolve, reject) => {
          let settled = false;
          const controller = createCancellationController();
          const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); cancels.delete(cancel); };
          const cancel = (error: MizarError) => { if (settled) return; settled = true; controller.abort(error); cleanup(); reject(error); };
          const abort = () => { cancel(new MizarError('CANCELLED', 'SVGA loading was cancelled')); void stop().catch(() => {}); };
          const timer = setTimeout(() => { cancel(new MizarError('TIMEOUT', 'SVGA loading timed out')); void stop().catch(() => {}); }, timeout);
          cancels.add(cancel); signal?.addEventListener('abort', abort, { once: true }); if (signal?.aborted) abort();
          void (async () => {
            try {
              let base64 = options.base64;
              let source: SvgaSource | undefined;
              const current = () => !settled && generation === revision && bound && !disposed;
              const sourceOptions = { url: options.url!, cache: options.cache ?? defaults.cache?.() ?? true, signal: controller.signal, timeout };
              if (options.url !== undefined) {
                if (!sources) throw new MizarError('UNSUPPORTED', 'SVGA URL loading is unavailable');
                source = await sources.read(sourceOptions); base64 = source.base64; cachedLoadPending = source.fromCache;
              } else if (!base64) {
                if (!adapter?.readManagedFile) throw new MizarError('UNSUPPORTED', 'Owned SVGA input bytes are unavailable');
                const fileId = options.fileId!;
                let raw: unknown;
                try { raw = await adapter.readManagedFile({ fileId, maxBytes: SANDBOX_FILE_BYTES }); }
                catch (error) {
                  if (!current() || (error as { code?: string })?.code !== 'RESOURCE_EXHAUSTED') throw error;
                  raw = await adapter.readManagedFile({ fileId, maxBytes: SVGA_INPUT_BYTES, purpose: 'svga' });
                }
                const value = raw as { base64?: unknown; size?: unknown };
                if (typeof value?.base64 !== 'string' || svgaInputBase64Size(value.base64) !== value.size) throw new MizarError('MEDIA_ERROR', 'Invalid managed SVGA bytes');
                base64 = value.base64;
              }
              if (!current()) return;
              const decode = async (bytes: string) => {
                const match = sourceOptions.cache && recent?.source === bytes ? recent : undefined;
                const scratch: SvgaPreparation | undefined = sourceOptions.cache && bytes.length <= 524288
                  ? { visual: match?.visual } : undefined;
                try {
                  const loaded = validInfo(await send('load', {
                    base64: bytes, autoPlay: options.autoPlay !== false, loops: options.loops ?? 0,
                    ...(adapter?.supportsSvgaPreparation?.() ? { nativePrepare: true } : {}),
                    muted: options.muted === true, volume: options.volume ?? 1,
                  }, revision, scratch));
                  const visual = scratch?.visual;
                  if (current() && visual && bytes.length + visual.inflatedBase64.length <= 524288) {
                    recent = { source: bytes, visual };
                  }
                  return loaded;
                } catch (error) {
                  if (match && recent === match) recent = undefined;
                  throw error;
                }
              };
              let loaded: SvgaInfo;
              try { loaded = await decode(base64!); }
              catch (error) {
                // Only malformed cached media gets one network retry; permission,
                // cancellation and physical decoder-budget failures stay real errors.
                if (!current() || !source?.fromCache || !['MEDIA_ERROR', 'INVALID_ARGUMENT', 'UNSUPPORTED'].includes(String((error as { code?: unknown })?.code))) throw error;
                await source.invalidate(); if (!current()) return;
                // Late events from the rejected cached decode cannot invalidate
                // the replacement stream or make a gift queue consume it early.
                revision = ++generation;
                cachedLoadPending = false;
                source = await sources!.read({ ...sourceOptions, refresh: true }); if (!current()) return;
                loaded = await decode(source.base64);
              }
              if (!current()) return;
              // Renderer acceptance, not a best-effort sandbox write, is the
              // end of loading. A slow disk must not time out a playing movie.
              cachedLoadPending = false;
              info = loaded; settled = true; cleanup(); if (state === 'loading') update(options.autoPlay === false ? 'ready' : 'playing'); resolve(info);
              const accepted = source;
              if (accepted) void Promise.resolve().then(() => accepted.commit()).catch(() => {});
            } catch (error) { if (!settled) { const failure = normalizeMizarError(error, 'MEDIA_ERROR', 'svga.load'); cancel(failure); update('error', failure); } }
            finally { decodePending = false; cachedLoadPending = false; }
          })();
        });
      },
      async play(input = {}) { const options = sandboxFields(input, ['reverse']); if (options.reverse !== undefined && typeof options.reverse !== 'boolean') throw new MizarError('INVALID_ARGUMENT', 'SVGA reverse must be boolean'); if (!info || decodePending) throw new MizarError('INVALID_ARGUMENT', 'Load SVGA before playback'); await send('play', { reverse: options.reverse === true }); update('playing'); },
      async pause() { await send('pause'); update('paused'); },
      async setAudio(input) { const options = sandboxFields(input,['muted','volume']); audioOptions(options); if (!info || decodePending) throw new MizarError('INVALID_ARGUMENT','Load SVGA before audio configuration'); await send('audio',options); },
      async stop(input = {}) { const options = sandboxFields(input, ['clear']); if (options.clear !== undefined && typeof options.clear !== 'boolean') throw new MizarError('INVALID_ARGUMENT', 'SVGA clear must be boolean'); return stop(options.clear !== false); },
      async seek(input) { const options = sandboxFields(input, ['frame', 'play']); if (!info || !Number.isInteger(options.frame) || (options.frame as number) < 0 || (options.frame as number) >= info.frames || options.play !== undefined && typeof options.play !== 'boolean') throw new MizarError('INVALID_ARGUMENT', 'SVGA frame is outside the loaded movie'); await send('seek', options); update(options.play === true ? 'playing' : 'paused', undefined, options.frame as number); },
      async clear() { return stop(true); },
      getState() { active(); return state; },
    };
    const binding: SvgaBinding = { viewId, attach(value) { activeWithoutPort(); if (port && port !== value) throw new MizarError('INVALID_ARGUMENT', 'SVGA port is already attached'); if (port === value) return; if (value.setAudioFiles && adapter?.createSvgaAudioFiles) value.setAudioFiles(adapter.createSvgaAudioFiles()); port = value; },
      observe(value) { if (!bound || !value || typeof value !== 'object') return; const event = value as { generation?: number; state?: string; frame?: number;code?:string;message?:string }; if (event.generation !== generation) return; if (event.state === 'error') { if (cachedLoadPending) return; const code = ['MEDIA_ERROR','PERMISSION_DENIED','RESOURCE_EXHAUSTED','TIMEOUT','CANCELLED','UNSUPPORTED'].includes(event.code ?? '') ? event.code as MizarErrorCode : 'MEDIA_ERROR';update('error',new MizarError(code,event.message ?? 'SVGA playback failed',{operation:'svga.playback'})); } else if (event.state === 'finished') update('finished'); else if (Number.isInteger(event.frame) && info && event.frame! >= 0 && event.frame! < info.frames) update(state, undefined, event.frame); },
      stop: () => stop(), unbind() { if (!bound) return; bound = false; generation++; for (const cancel of [...cancels]) cancel(new MizarError('CANCELLED', 'SVGA view was unmounted')); port?.dispose(); if (views.get(name)?.binding === binding) views.delete(name); },
    };
    function activeWithoutPort() { if (!bound || disposed) throw new MizarError('CANCELLED', 'SVGA view is no longer active'); }
    views.set(name, { context, binding }); return binding;
  }
  return { bind, createContext(input: { animationId: string }) { if (disposed) throw new MizarError('CANCELLED', 'SVGA runtime disposed'); const options = sandboxFields(input, ['animationId']), view = views.get(id(options.animationId)); if (!view) throw new MizarError('INVALID_ARGUMENT', 'Mount MzSvga before creating its context'); return view.context; }, dispose() { if (disposed) return; disposed = true; recent = undefined; for (const view of [...views.values()]) view.binding.unbind(); views.clear(); } };
}
