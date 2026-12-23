import { MizarError, normalizeMizarError } from './errors.ts';
import { chooseMediaResult, mediaIds } from './capture.ts';
import { sandboxFields } from './sandbox-files.mjs';
import type { CameraContext, CameraContextOptions, CameraStartOptions, CameraState, CameraViewPort, CaptureOptions, ManagedImage, MizarAdapter, MizarErrorCode } from './types.ts';
import type { CameraCapabilities, CameraContextExtensions, CameraFlashOptions, CameraFocusOptions, CameraFrameOptions, CameraFrameSubscription, CameraSamplingOptions, CameraFaceOptions, CameraRecordOptions, CameraSwitchOptions, CameraZoomOptions, CameraOperation } from './camera-types.ts';
import type { ManagedMedia } from './types.ts';
import { createFaceAPI } from './face.ts';

export interface CameraViewSnapshot { state: CameraState; error?: MizarError }
export interface CameraViewBinding { viewId: string; observe(value: unknown): void; stop(): Promise<void>; unbind(): void }
let sequence = 0;
const token = (kind: string) => `${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${++sequence}`;
function options(input: CaptureOptions | CameraStartOptions | undefined, start: boolean) {
  const raw = sandboxFields(input ?? {}, start ? ['timeout', 'signal', 'devicePosition'] : ['timeout', 'signal']) as CameraStartOptions;
  const { timeout = start ? 120000 : 15000, signal } = raw;
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 600000) throw new MizarError('INVALID_ARGUMENT', 'Camera timeout must be within 1..600000 milliseconds');
  if (signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw new MizarError('INVALID_ARGUMENT', 'Camera signal must be an AbortSignal');
  const devicePosition = (raw as CameraStartOptions).devicePosition ?? 'back';
  if (start && devicePosition !== 'back' && devicePosition !== 'front') throw new MizarError('INVALID_ARGUMENT', 'Camera position must be back or front');
  return { timeout, signal, devicePosition };
}
function cameraId(input: unknown) {
  if (typeof input !== 'string' || !/^[A-Za-z0-9_.:-]{1,80}$/.test(input)) throw new MizarError('INVALID_ARGUMENT', 'cameraId must be 1..80 ASCII identifier characters');
  return input;
}
const unavailable = (): never => { throw new MizarError('UNSUPPORTED', 'Embedded camera preview is not declared by this runtime'); };
function eventError(value: unknown) {
  const error = value as { code?: unknown; message?: unknown } | undefined;
  const codes: MizarErrorCode[] = ['UNSUPPORTED', 'INVALID_ARGUMENT', 'TIMEOUT', 'CANCELLED', 'PERMISSION_DENIED', 'RESOURCE_EXHAUSTED', 'MEDIA_ERROR', 'SYSTEM_ERROR'];
  if (error && typeof error.code === 'string' && codes.includes(error.code as MizarErrorCode)) return new MizarError(error.code as MizarErrorCode, typeof error.message === 'string' ? error.message : 'Camera operation failed');
  return normalizeMizarError(value, 'MEDIA_ERROR', 'camera');
}

/** Runtime-scoped UI ownership; the OS/device lease remains in the actual adapter. */
export function createCameraAPI(adapter: MizarAdapter | undefined, faceDetectionIncluded = true) {
  let disposed = false;
  const faces = createFaceAPI(adapter);
  const views = new Map<string, { context: CameraContext; binding: CameraViewBinding }>();
  const retired = new Set<() => void>();
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Camera runtime was disposed'); };
  function bind(id: string, listener: (value: CameraViewSnapshot) => void): CameraViewBinding {
    active(); cameraId(id);
    if (views.has(id)) throw new MizarError('INVALID_ARGUMENT', 'cameraId is already mounted in this runtime');
    const viewId = token('mz-camera');
    const port: CameraViewPort = adapter?.createCameraView?.(viewId) ?? { async start() { unavailable(); }, async stop() { return { stopped: true }; }, async takePhoto() { unavailable(); } };
    let bound = true; let state: CameraState = 'idle'; let sessionId: string | undefined; let closing: Promise<void> | undefined;
    let generation = 0; let dispatchedSession: string | undefined; const cancels = new Set<(error: MizarError) => void>();
    let controlBusy = false, recordActive = false, recordClaimed = false, recordDuration = 10;
    let controlCompletion: Promise<void> = Promise.resolve(), recordFinishing = false;
    let recordTimer: ReturnType<typeof setTimeout> | undefined;
    let recordResult: Promise<ManagedMedia> | undefined;
    const subscriptions = new Set<CameraFrameSubscription>();
    const update = (next: CameraState, error?: MizarError) => { state = next; if (bound) listener({ state, ...(error ? { error } : {}) }); };
    const ensure = () => { active(); if (!bound) throw new MizarError('CANCELLED', 'Camera view was unmounted'); };
    const release = (value: unknown) => {
      const ids = mediaIds({ files: [(value as { file?: unknown })?.file] });
      if (ids.length) { try { void Promise.resolve(adapter?.releaseFiles?.({ ids })).catch(() => {}); } catch { /* Native owner cleanup remains authoritative. */ } }
    };
    function stop(reason = new MizarError('CANCELLED', 'Camera session was stopped')): Promise<void> {
      if (closing) return closing;
      generation++;
      if (recordTimer !== undefined) clearTimeout(recordTimer); recordTimer = undefined;
      const draining = [...subscriptions].map(subscription => subscription.stop());
      if (recordResult && !recordClaimed) void recordResult.then(file => { release({ file }); }, () => {});
      recordActive = false;
      for (const cancel of [...cancels]) cancel(reason);
      const stopping = sessionId;
      if (!stopping) { update('idle'); return Promise.resolve(); }
      // No port call means no permission, native graph or physical lease exists.
      // Cancel the queued microtask instead of manufacturing a native session.
      if (dispatchedSession !== stopping) { sessionId = undefined; update('idle'); return Promise.resolve(); }
      update('stopping');
      closing = Promise.resolve().then(() => port.stop({ viewId, sessionId: stopping })).then(async value => {
        if (!value || (value as { stopped?: unknown }).stopped !== true) throw new MizarError('MEDIA_ERROR', 'Camera backend did not acknowledge resource release');
        if (sessionId === stopping) { sessionId = undefined; dispatchedSession = undefined; }
        await Promise.all(draining);
        update('idle');
      }).catch(error => { const normalized = normalizeMizarError(error, 'MEDIA_ERROR', 'camera.stop'); update('error', normalized); throw normalized; })
        .finally(() => { closing = undefined; });
      return closing;
    }
    function run<T>(operation: 'start' | 'takePhoto', input: CaptureOptions | CameraStartOptions | undefined): Promise<T> {
      ensure(); const snapshot = options(input, operation === 'start');
      if (snapshot.signal?.aborted) return Promise.reject(new MizarError('CANCELLED', 'Camera operation was cancelled'));
      if (closing || controlBusy || state === 'starting' || state === 'capturing' || state === 'stopping' || recordActive) return Promise.reject(new MizarError('RESOURCE_EXHAUSTED', 'Camera is busy or still releasing resources'));
      if (operation === 'start' ? !!sessionId : !sessionId || state !== 'previewing') return Promise.reject(new MizarError('INVALID_ARGUMENT', operation === 'start' ? 'Stop this camera session before restarting it' : 'Start camera preview before taking a photo'));
      if (operation === 'start') sessionId = token('camera-session');
      const ownedSession = sessionId!; const revision = ++generation;
      update(operation === 'start' ? 'starting' : 'capturing');
      return new Promise<T>((resolve, reject) => {
        let settled = false;
        const cleanup = () => { clearTimeout(timer); cancels.delete(cancel); snapshot.signal?.removeEventListener('abort', abort); };
        const cancel = (error: MizarError) => { if (settled) return; settled = true; cleanup(); reject(error); };
        const fail = (error: unknown) => { if (settled) return; const normalized = normalizeMizarError(error, 'MEDIA_ERROR', `camera.${operation}`); cancel(normalized); update('error', normalized); void stop(normalized).catch(() => {}); };
        const abort = () => fail(new MizarError('CANCELLED', 'Camera operation was cancelled'));
        const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Camera operation timed out')), snapshot.timeout);
        cancels.add(cancel); snapshot.signal?.addEventListener('abort', abort, { once: true });
        if (snapshot.signal?.aborted) { abort(); return; }
        Promise.resolve().then(() => {
          if (settled) return undefined;
          if (operation === 'start') dispatchedSession = ownedSession;
          return operation === 'start' ? port.start({ viewId, sessionId: ownedSession, devicePosition: snapshot.devicePosition, timeout: snapshot.timeout })
            : port.takePhoto({ viewId, sessionId: ownedSession, requestId: token('camera-photo'), timeout: snapshot.timeout });
        }).then(value => {
          if (settled || !bound || disposed || generation !== revision) { if (operation === 'takePhoto') release(value); else if (value && !closing) void Promise.resolve().then(() => port.stop({ viewId, sessionId: ownedSession })).catch(() => {}); return; }
          try {
            let result: ManagedImage | undefined;
            if (operation === 'start') { if (!value || (value as { started?: unknown }).started !== true) throw new MizarError('MEDIA_ERROR', 'Camera backend did not acknowledge preview readiness'); }
            else {
              const file = chooseMediaResult({ files: [(value as { file?: unknown })?.file] }, { mediaType: ['image'], count: 1 }).files[0];
              if (file.type !== 'image' || !['image/jpeg', 'image/png'].includes(file.mimeType ?? '') || !Number.isInteger(file.width) || !Number.isInteger(file.height) || file.width! <= 0 || file.height! <= 0 || file.width! > 8192 || file.height! > 8192 || file.width! > 24000000 / file.height! || file.size <= 0 || file.size > 50 * 1024 * 1024) throw new MizarError('MEDIA_ERROR', 'Camera returned invalid or oversized image metadata');
              result = file as ManagedImage;
            }
            settled = true; cleanup(); update('previewing'); resolve(result as T);
          } catch (error) { if (operation === 'takePhoto') release(value); fail(error); }
        }, fail);
      });
    }
    const invoke = port as CameraViewPort & { invoke?: (action: string, payload: Record<string, unknown>) => Promise<unknown> };
    function imageResult(value: unknown, frame = false): ManagedImage {
      const file = chooseMediaResult({ files: [(value as { file?: unknown })?.file] }, { mediaType: ['image'], count: 1 }).files[0];
      if (file.type !== 'image' || !['image/jpeg', 'image/png'].includes(file.mimeType ?? '') || !Number.isInteger(file.width) || !Number.isInteger(file.height) || file.width! < 1 || file.height! < 1 || file.width! > (frame ? 1024 : 8192) || file.height! > (frame ? 1024 : 8192) || file.width! > (frame ? 1048576 : 24000000) / file.height! || file.size < 1 || file.size > (frame ? 4 : 50) * 1024 * 1024) throw new MizarError('MEDIA_ERROR', 'Camera returned invalid managed image');
      return file as ManagedImage;
    }
    function frameOptions(input: CameraFrameOptions | CameraSamplingOptions | CameraFaceOptions | undefined, sampling = false, face = false) {
      const raw = sandboxFields(input ?? {}, ['timeout', 'signal', 'maxWidth', 'maxHeight', 'quality', ...(sampling ? ['interval'] : []), ...(face ? ['maxFaces'] : [])]) as CameraFaceOptions;
      const base = options({ timeout: raw.timeout, signal: raw.signal }, false);
      const maxWidth = raw.maxWidth ?? 640, maxHeight = raw.maxHeight ?? 640, quality = raw.quality ?? 80, interval = raw.interval ?? 500, maxFaces = raw.maxFaces ?? 8;
      if (!Number.isInteger(maxWidth) || !Number.isInteger(maxHeight) || maxWidth < 16 || maxHeight < 16 || maxWidth > 1024 || maxHeight > 1024 || !Number.isInteger(quality) || quality < 1 || quality > 100 || sampling && (!Number.isInteger(interval) || interval < 250 || interval > 5000) || face && (!Number.isInteger(maxFaces) || maxFaces < 1 || maxFaces > 32)) throw new MizarError('INVALID_ARGUMENT', 'Invalid camera sampling limits');
      return { ...base, maxWidth, maxHeight, quality, interval, maxFaces };
    }
    function command<T>(action: CameraOperation, raw: Record<string, unknown>, validate: (value: unknown) => T, allowed: string[] = []) {
      ensure(); const args = sandboxFields(raw, ['timeout', 'signal', ...allowed]); const snapshot = options({ timeout: args.timeout, signal: args.signal } as CaptureOptions, false);
      if (snapshot.signal?.aborted) return Promise.reject(new MizarError('CANCELLED', 'Camera operation was cancelled'));
      if (!invoke.invoke) return Promise.reject(new MizarError('UNSUPPORTED', 'This camera transport does not declare extended controls'));
      if (action !== 'getCameraControls' && (!sessionId || !dispatchedSession || closing || controlBusy || recordFinishing && action !== 'stopCameraRecording' || !['previewing', 'recording'].includes(state))) return Promise.reject(new MizarError('RESOURCE_EXHAUSTED', 'Camera control requires an active idle preview'));
      const ownedSession = sessionId, revision = generation;
      if (action !== 'getCameraControls') controlBusy = true;
      const result = new Promise<T>((resolve, reject) => {
        let settled = false;
        const cleanup = () => { clearTimeout(timer); cancels.delete(cancel); snapshot.signal?.removeEventListener('abort', abort); if (action !== 'getCameraControls') controlBusy = false; };
        const cancel = (failure: MizarError) => { if (settled) return; settled = true; cleanup(); reject(failure); };
        const fail = (failure: unknown) => { if (settled) return; const normalized = normalizeMizarError(failure, 'MEDIA_ERROR', `camera.${action}`); cancel(normalized); if (action !== 'getCameraControls') { if (['UNSUPPORTED', 'INVALID_ARGUMENT', 'PERMISSION_DENIED'].includes(normalized.code)) update(recordActive ? 'recording' : 'previewing', normalized); else { update('error', normalized); void stop(normalized).catch(() => {}); } } };
        const abort = () => fail(new MizarError('CANCELLED', 'Camera operation was cancelled'));
        const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Camera operation timed out')), snapshot.timeout);
        cancels.add(cancel); snapshot.signal?.addEventListener('abort', abort, { once: true });
        if (snapshot.signal?.aborted) { abort(); return; }
        const payload = { viewId, ...(ownedSession ? { sessionId: ownedSession } : {}), requestId: token('camera-action'), timeout: snapshot.timeout, ...Object.fromEntries(allowed.filter(key => args[key] !== undefined).map(key => [key, args[key]])) };
        Promise.resolve().then(() => settled ? undefined : invoke.invoke!(action, payload)).then(value => {
          if (settled || disposed || !bound || revision !== generation) { if (action === 'sampleCameraFrame' || action === 'stopCameraRecording') release(value); if (!settled) cancel(new MizarError('CANCELLED', 'Camera generation ended')); return; }
          try { const result = validate(value); settled = true; cleanup(); resolve(result); } catch (failure) { if (action === 'sampleCameraFrame' || action === 'stopCameraRecording') release(value); fail(failure); }
        }, fail);
      });
      if (action !== 'getCameraControls') controlCompletion = result.then(() => {}, () => {});
      return result;
    }
    const acknowledged = (value: unknown) => { if (!value || (value as { applied?: boolean }).applied !== true) throw new MizarError('MEDIA_ERROR', 'Camera backend did not acknowledge the control'); };
    function finishRecord(input?: CaptureOptions): Promise<ManagedMedia> {
      if (!recordActive && !recordResult) return Promise.reject(new MizarError('INVALID_ARGUMENT', 'Start a recording before stopping it'));
      if (recordTimer !== undefined) clearTimeout(recordTimer); recordTimer = undefined;
      if (!recordResult) {
        recordFinishing = true;
        // Native maxDuration may finalize while a real zoom/focus operation is
        // pending. Drain that command before collecting the final artifact;
        // never cache an undispatched RESOURCE_EXHAUSTED as the recording.
        recordResult = controlCompletion.then(() => command('stopCameraRecording', (input ?? {}) as Record<string, unknown>, value => {
        const file = chooseMediaResult({ files: [(value as { file?: unknown })?.file] }, { mediaType: ['video'], count: 1 }).files[0];
        if (file.type !== 'video' || file.size < 1 || file.size > 50 * 1024 * 1024 || file.duration !== undefined && file.duration > recordDuration + 1 || file.width !== undefined && file.width > 8192 || file.height !== undefined && file.height > 8192 || file.width && file.height && file.width > 24000000 / file.height) throw new MizarError('MEDIA_ERROR', 'Camera returned invalid managed video');
        recordActive = false; update('previewing'); return file;
        })).finally(() => { recordFinishing = false; });
      }
      return recordResult;
    }
    function subscribe(input: CameraSamplingOptions | CameraFaceOptions, callback: (value: never) => void | Promise<void>, face = false): CameraFrameSubscription {
      ensure();
      if (face && !faceDetectionIncluded) throw new MizarError('UNSUPPORTED', 'Camera face detection was disabled in mizar.modules.json', { operation: 'camera.startFaceDetection' });
      const snapshot = frameOptions(input, true, face);
      if (typeof callback !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Camera sampling requires a callback');
      if (!sessionId || state !== 'previewing' || recordActive || subscriptions.size) throw new MizarError('RESOURCE_EXHAUSTED', 'Camera sampling requires an idle preview and one subscription');
      let running = true, serial = 0, timer: ReturnType<typeof setTimeout> | undefined, work: Promise<void> = Promise.resolve(), backendWork: Promise<unknown> = Promise.resolve();
      const subscription: CameraFrameSubscription = {
        get active() { return running; },
        async stop() { if (running) { running = false; if (timer !== undefined) clearTimeout(timer); snapshot.signal?.removeEventListener('abort', abort); } await backendWork; subscriptions.delete(subscription); },
      };
      const abort = () => { void subscription.stop().catch(() => {}); };
      const sample = () => {
        if (!running || disposed || !bound || !sessionId || snapshot.signal?.aborted) { abort(); return; }
        work = (async () => {
          let file: ManagedImage | undefined;
          try {
            backendWork = (async () => {
              file = await context.sampleFrame({ maxWidth: snapshot.maxWidth, maxHeight: snapshot.maxHeight, quality: snapshot.quality, timeout: snapshot.timeout, signal: snapshot.signal });
              if (!running) return undefined;
              return face ? await faces.detectFaces({ fileId: file.id, maxFaces: snapshot.maxFaces, timeout: snapshot.timeout, signal: snapshot.signal }) : { file, sequence: ++serial };
            })();
            const result = await backendWork;
            // stop() drains real capture/detection, not an arbitrary consumer
            // Promise. The consumer may itself await subscription/camera.stop;
            // keep its ephemeral file alive until that callback finally settles.
            if (running) await callback(result as never);
          } catch (failure) { if (running) { running = false; const normalized = normalizeMizarError(failure, 'MEDIA_ERROR', 'camera.frames'); update('error', normalized); } }
          finally { if (file) { try { await adapter?.releaseFiles?.({ ids: [file.id] }); } catch (failure) { running = false; update('error', normalizeMizarError(failure, 'MEDIA_ERROR', 'camera.frame.release')); } } if (!running) subscriptions.delete(subscription); }
        })().finally(() => { if (running) timer = setTimeout(sample, snapshot.interval); });
      };
      subscriptions.add(subscription); snapshot.signal?.addEventListener('abort', abort, { once: true });
      if (snapshot.signal?.aborted) abort(); else timer = setTimeout(sample, 0);
      return subscription;
    }
    const context: CameraContext & CameraContextExtensions = {
      async start(input) { return run<void>('start', input); }, stop: () => stop(), async takePhoto(input) { return run<ManagedImage>('takePhoto', input); }, getState() { ensure(); return state; },
      async getCapabilities(input) { return command<CameraCapabilities>('getCameraControls', (input ?? {}) as Record<string, unknown>, value => {
        const packet = value as CameraCapabilities;
        if (!packet || ![null, 'front', 'back'].includes(packet.devicePosition) || !Array.isArray(packet.flashModes) || packet.flashModes.some(mode => !['off', 'on', 'auto', 'torch'].includes(mode)) || [packet.focus, packet.recording, packet.frames, packet.faceDetection].some(value => typeof value !== 'boolean') || packet.zoom !== null && (!packet.zoom || !Number.isFinite(packet.zoom.min) || !Number.isFinite(packet.zoom.max) || !Number.isFinite(packet.zoom.value) || packet.zoom.min <= 0 || packet.zoom.max < packet.zoom.min || packet.zoom.value < packet.zoom.min || packet.zoom.value > packet.zoom.max)) throw new MizarError('MEDIA_ERROR', 'Camera backend returned invalid control capabilities');
        return { ...packet, faceDetection: faceDetectionIncluded && packet.faceDetection, flashModes: [...packet.flashModes], zoom: packet.zoom ? { ...packet.zoom } : null };
      }); },
      async switchCamera(input: CameraSwitchOptions) {
        const raw = sandboxFields(input, ['devicePosition', 'timeout', 'signal']) as unknown as CameraSwitchOptions;
        if (!['front', 'back'].includes(raw.devicePosition)) throw new MizarError('INVALID_ARGUMENT', 'Camera position must be front or back');
        if (recordActive || subscriptions.size) throw new MizarError('RESOURCE_EXHAUSTED', 'Stop recording and frame sampling before switching the lens');
        await command('switchCameraPreview', raw as unknown as Record<string, unknown>, acknowledged, ['devicePosition']);
      },
      async setZoom(input: CameraZoomOptions) { const raw = sandboxFields(input, ['zoom', 'timeout', 'signal']); if (typeof raw.zoom !== 'number' || !Number.isFinite(raw.zoom) || raw.zoom <= 0 || raw.zoom > 1000) throw new MizarError('INVALID_ARGUMENT', 'Invalid camera zoom'); return command('setCameraZoom', raw, value => { const zoom = (value as { zoom?: unknown })?.zoom; if (typeof zoom !== 'number' || !Number.isFinite(zoom) || zoom <= 0) throw new MizarError('MEDIA_ERROR', 'Camera backend returned invalid actual zoom'); return { zoom }; }, ['zoom']); },
      async setFlash(input: CameraFlashOptions) { const raw = sandboxFields(input, ['mode', 'timeout', 'signal']); if (!['off', 'on', 'auto', 'torch'].includes(raw.mode as string)) throw new MizarError('INVALID_ARGUMENT', 'Invalid camera flash'); await command('setCameraFlash', raw, acknowledged, ['mode']); },
      async focus(input: CameraFocusOptions) { const raw = sandboxFields(input, ['x', 'y', 'timeout', 'signal']); if ([raw.x, raw.y].some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1)) throw new MizarError('INVALID_ARGUMENT', 'Focus coordinates must lie in the preview'); await command('focusCamera', raw, acknowledged, ['x', 'y']); },
      async sampleFrame(input) { const raw = frameOptions(input); if (recordActive) throw new MizarError('RESOURCE_EXHAUSTED', 'Frame sampling is disabled during recording'); return command('sampleCameraFrame', { maxWidth: raw.maxWidth, maxHeight: raw.maxHeight, quality: raw.quality, timeout: raw.timeout, signal: raw.signal }, value => { const file = imageResult(value, true); if (file.width > raw.maxWidth || file.height > raw.maxHeight) throw new MizarError('MEDIA_ERROR', 'Camera frame exceeds the requested sampling size'); return file; }, ['maxWidth', 'maxHeight', 'quality']); },
      subscribeFrames(input, callback) { return subscribe(input, callback as (value: never) => void | Promise<void>); },
      startFaceDetection(input, callback) { return subscribe(input, callback as (value: never) => void | Promise<void>, true); },
      async startRecord(input: CameraRecordOptions = {}) { const raw = sandboxFields(input, ['maxDuration', 'timeout', 'signal']); const maxDuration = raw.maxDuration ?? 10; if (!Number.isInteger(maxDuration) || (maxDuration as number) < 3 || (maxDuration as number) > 60) throw new MizarError('INVALID_ARGUMENT', 'Recording duration must be 3..60 seconds'); if (recordActive || subscriptions.size) throw new MizarError('RESOURCE_EXHAUSTED', 'Stop frame sampling or the previous recording first'); await command('startCameraRecording', { ...raw, timeout: raw.timeout ?? 120000, maxDuration }, value => { if ((value as { started?: unknown })?.started !== true) throw new MizarError('MEDIA_ERROR', 'Camera recorder did not acknowledge start'); }, ['maxDuration']); recordActive = true; recordDuration = maxDuration as number; recordClaimed = false; recordResult = undefined; update('recording'); recordTimer = setTimeout(() => { void finishRecord().catch(() => {}); }, (maxDuration as number) * 1000); },
      async stopRecord(input) { recordClaimed = true; return finishRecord(input); },
    };
    const retire = () => { bound = false; if (views.get(id)?.context === context) views.delete(id); void stop().then(() => { retired.delete(retire); port.dispose?.(); }, () => { /* Retryable native quarantine; runtime destruction remains a backstop. */ }); };
    const binding: CameraViewBinding = {
      viewId, stop: () => stop(),
      observe(value) {
        if (!bound || !value || typeof value !== 'object') return;
        const event = value as { state?: string; sessionId?: unknown; error?: unknown };
        if (!sessionId || event.sessionId !== sessionId) return;
        if (event.state === 'error') { const failure = eventError(event.error); update('error', failure); void stop(failure).catch(() => {}); }
        else if (event.state === 'idle') { void stop().catch(() => {}); }
      },
      unbind() { if (!bound) return; retired.add(retire); retire(); },
    };
    views.set(id, { context, binding }); return binding;
  }
  return {
    bind,
    hasActiveViews() { return retired.size > 0 || [...views.values()].some(view => !['idle', 'stopped'].includes(view.context.getState())); },
    createContext(input: CameraContextOptions): CameraContext {
      active(); const snapshot = sandboxFields(input, ['cameraId']); const id = cameraId(snapshot.cameraId); const view = views.get(id);
      if (!view) throw new MizarError('INVALID_ARGUMENT', 'Mount MzCamera before creating its camera context');
      return view.context;
    },
    dispose() { if (disposed) return; disposed = true; faces.dispose(); for (const view of [...views.values()]) view.binding.unbind(); for (const retry of [...retired]) retry(); views.clear(); },
  };
}
