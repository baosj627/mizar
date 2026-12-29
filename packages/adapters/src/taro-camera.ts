import type Taro from '@tarojs/taro';
import { MizarError, normalizeMizarError } from '../../core/src/errors.ts';
import { getTaroCameraSurface } from './taro-camera-binding.ts';
import { authorizationError } from './taro-authorization-error.ts';
import { taroCaptureSessions } from './taro-capture.ts';
import type { CameraViewPort, ManagedMedia } from '../../core/src/types.ts';
import type { TaroRuntime } from './taro.ts';

type CameraTaro = TaroRuntime & Partial<Pick<typeof Taro, 'createCameraContext' | 'getImageInfo' | 'getVideoInfo' | 'getFileSystemManager' | 'authorize'>>;
export interface TaroCameraFiles {
  register(file: Omit<ManagedMedia, 'id'>, check: () => void): Promise<ManagedMedia>;
  release(ids: string[]): Promise<void>;
  resize(fileId: string, options: { maxWidth: number; maxHeight: number; quality: number; timeout: number }): Promise<unknown>;
}
const token = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,160}$/.test(value);
const failure = (value: unknown) => {
  if (value instanceof MizarError) return value;
  const reason = value as { errMsg?: string; message?: string; code?: string };
  const code = authorizationError(reason?.errMsg ?? reason?.message ?? '');
  if (code === 'CANCELLED' || reason?.code === 'CANCELLED') return new MizarError('CANCELLED', 'Camera operation was cancelled');
  if (code === 'PERMISSION_DENIED' || reason?.code === 'PERMISSION_DENIED') return new MizarError('PERMISSION_DENIED', 'Camera permission was denied');
  return normalizeMizarError(value, 'MEDIA_ERROR', 'camera');
};
function callback<T>(work: (success: (value: T) => void, fail: (value: unknown) => void) => void): Promise<T> { return new Promise((resolve, reject) => { let done = false; const yes = (value: T) => { if (!done) { done = true; resolve(value); } }; const no = (value: unknown) => { if (!done) { done = true; reject(failure(value)); } }; try { work(yes, no); } catch (error) { no(error); } }); }
function validate(action: string, payload: Record<string, unknown>, viewId: string) {
  const extra: Record<string, string[]> = { switchCameraPreview: ['devicePosition'], setCameraZoom: ['zoom'], setCameraFlash: ['mode'], focusCamera: ['x', 'y'], startCameraRecording: ['maxDuration'], sampleCameraFrame: ['maxWidth', 'maxHeight', 'quality'] };
  const keys = action === 'startCameraPreview' ? ['viewId', 'sessionId', 'devicePosition', 'timeout'] : action === 'stopCameraPreview' ? ['viewId', 'sessionId'] : ['viewId', 'sessionId', 'requestId', 'timeout', ...(extra[action] ?? [])];
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || payload.viewId !== viewId || !token(viewId) || Object.keys(payload).some(key => !keys.includes(key)) || action !== 'getCameraControls' && !token(payload.sessionId) || action === 'getCameraControls' && payload.sessionId !== undefined && !token(payload.sessionId) || action !== 'startCameraPreview' && action !== 'stopCameraPreview' && !token(payload.requestId)) throw new MizarError('INVALID_ARGUMENT', 'Invalid camera envelope');
  if (action !== 'stopCameraPreview' && (!Number.isInteger(payload.timeout) || (payload.timeout as number) < 1 || (payload.timeout as number) > 600000) || ['startCameraPreview', 'switchCameraPreview'].includes(action) && !['front', 'back'].includes(payload.devicePosition as string) || action === 'sampleCameraFrame' && ([payload.maxWidth, payload.maxHeight].some(value => !Number.isInteger(value) || (value as number) < 16 || (value as number) > 1024) || !Number.isInteger(payload.quality) || (payload.quality as number) < 1 || (payload.quality as number) > 100)) throw new MizarError('INVALID_ARGUMENT', 'Invalid camera operation limits');
}
export function createTaroCameraViews(taro: CameraTaro, files: TaroCameraFiles, options: { faceAvailable?: () => boolean } = {}) {
  let disposed = false; const sessions = new Map<string, Session>();
  type Surface = NonNullable<ReturnType<typeof getTaroCameraSurface>>;
  interface Session { id: string; viewId: string; surface: Surface; position: 'front' | 'back'; maxZoom: number; zoom: number; closing: boolean; switching?: boolean; pending: Set<Promise<unknown>>; stop?: Promise<{ stopped: true }>; context?: Taro.CameraContext; record?: Promise<ManagedMedia>; recordWork?: Promise<ManagedMedia>; recordStop?: Promise<ManagedMedia>; recordResolve?: (file: ManagedMedia) => void; recordReject?: (error: unknown) => void; recordFile?: ManagedMedia; recordClaimed?: boolean; recordStarting?: boolean; recordStarted?: boolean; maxDuration?: number; recordTimer?: ReturnType<typeof setTimeout>; token: object }
  const available = () => !!taro.createCameraContext && !!taro.getImageInfo && !!taro.getFileSystemManager && !!taro.authorize && taro.canIUse?.('camera') === true;
  const active = (session: Session) => { if (disposed || session.closing || sessions.get(session.viewId) !== session) throw new MizarError('CANCELLED', 'Camera session ended'); };
  const emit = (session: Session, state: string, error?: unknown) => session.surface.state({ state, sessionId: session.id, ...(error ? { error: { code: (error as MizarError).code || 'MEDIA_ERROR', message: 'Mini-program camera operation failed' } } : {}) });
  const tracked = <T>(session: Session, work: () => Promise<T>): Promise<T> => { const pending = Promise.resolve().then(work); session.pending.add(pending); pending.finally(() => session.pending.delete(pending)).catch(() => {}); return pending; };
  const size = async (path: string) => { const result = await callback<Taro.FileSystemManager.StatSuccessCallbackResult>((success, fail) => taro.getFileSystemManager!().stat({ path, success, fail })); const stat = result.stats as Taro.Stats; if (!stat.isFile() || !Number.isSafeInteger(stat.size) || stat.size < 1 || stat.size > 50 * 1024 * 1024) throw new MizarError('MEDIA_ERROR', 'Camera output must be a bounded nonempty file'); return stat.size; };
  const stop = (session: Session): Promise<{ stopped: true }> => {
    if (session.stop) return session.stop;
    session.closing = true; emit(session, 'stopping');
    if (session.recordTimer !== undefined) clearTimeout(session.recordTimer); session.recordTimer = undefined;
    session.stop = (async () => {
      // A failed early Stop before the native Start callback is not an encoder
      // termination receipt. Keep the rendered component/context while the real
      // Start settles; drain any late successful encoder before detaching it.
      if (session.recordStarting) while (session.pending.size) await Promise.all([...session.pending].map(promise => promise.then(() => undefined, () => undefined)));
      if (session.record && session.recordStarted) {
        try { await stopRecording(session); }
        catch (value) {
          session.recordReject?.(value);
          // A real success callback clears recordStarted before metadata/copy.
          // Native Stop failure does not prove termination: retain the owner,
          // rendered context and ledger, and let explicit stop retry the SDK.
          if (session.recordStarted) { session.recordStop = undefined; throw failure(value); }
        }
      }
      await session.surface.detach();
      while (session.pending.size) await Promise.all([...session.pending].map(promise => promise.then(() => undefined, () => undefined)));
      if (session.record) await session.record.catch(() => {});
      if (session.recordFile && !session.recordClaimed) await files.release([session.recordFile.id]);
      session.surface.stopped = undefined;
      if (sessions.get(session.viewId) === session) sessions.delete(session.viewId);
      if (taroCaptureSessions.get(taro) === session.token) taroCaptureSessions.delete(taro);
      emit(session, 'idle'); return { stopped: true };
    })(); session.stop.catch(() => { session.stop = undefined; }); return session.stop;
  };
  const recorded = (session: Session, path: string): Promise<ManagedMedia> => {
    if (session.recordWork) return session.recordWork;
    session.recordStarted = false;
    if (session.recordTimer !== undefined) clearTimeout(session.recordTimer); session.recordTimer = undefined;
    session.recordWork = tracked(session, async () => {
    try {
      const bytes = await size(path); active(session);
      if (!taro.getVideoInfo) throw new MizarError('UNSUPPORTED', 'Mini-program video metadata is unavailable');
      const info = await taro.getVideoInfo({ src: path }); active(session);
      if (!Number.isFinite(info.duration) || info.duration <= 0 || info.duration > (session.maxDuration ?? 10) + 1 || !Number.isInteger(info.width) || !Number.isInteger(info.height) || info.width < 1 || info.height < 1 || info.width > 8192 || info.height > 8192 || info.width > 24000000 / info.height) throw new MizarError('MEDIA_ERROR', 'Recorded video metadata exceeds media budget');
      const file = await files.register({ path, size: bytes, type: 'video', duration: info.duration, width: info.width, height: info.height }, () => active(session));
      if (session.closing || disposed) { await files.release([file.id]); throw new MizarError('CANCELLED', 'Recording cancelled'); }
      session.recordFile = file; session.recordResolve?.(file); emit(session, 'previewing'); return file;
    } catch (failure) { session.recordReject?.(failure); throw failure; }
    }); return session.recordWork;
  };
  const stopRecording = (session: Session): Promise<ManagedMedia> => {
    if (session.recordStop) return session.recordStop;
    if (session.recordWork) return session.recordWork;
    session.recordStop = tracked(session, async () => { try { const result = await callback<Taro.CameraContext.StopRecordSuccessCallbackResult>((success, fail) => session.context!.stopRecord({ success, fail })); return await recorded(session, result.tempVideoPath); } catch (value) { session.recordReject?.(value); throw value; } });
    session.recordStop.catch(() => {}); return session.recordStop;
  };
  return {
    available,
    createView(viewId: string): CameraViewPort {
      const read = (payload: Record<string, unknown>) => { const session = sessions.get(viewId); if (!session || session.id !== payload.sessionId || session.closing) throw new MizarError('CANCELLED', 'Camera session is inactive'); return session; };
      const photo = async (session: Session, payload: Record<string, unknown>) => {
        if (!session.context || session.pending.size || session.record) throw new MizarError('RESOURCE_EXHAUSTED', 'An idle camera preview is required for photo sampling');
        return tracked(session, async () => {
        active(session); const raw = await callback<Taro.CameraContext.TakePhotoSuccessCallbackResult>((success, fail) => session.context!.takePhoto({ quality: payload.maxWidth ? 'low' : 'high', success, fail }));
        const bytes = await size(raw.tempImagePath); active(session);
        const info = await taro.getImageInfo!({ src: raw.tempImagePath }); active(session);
        const mimeType = info.type === 'png' ? 'image/png' : ['jpg', 'jpeg'].includes(info.type) ? 'image/jpeg' : undefined;
        if (!mimeType || !Number.isInteger(info.width) || !Number.isInteger(info.height) || info.width < 1 || info.height < 1 || info.width > 8192 || info.height > 8192 || info.width > 24000000 / info.height) throw new MizarError('MEDIA_ERROR', 'Camera returned invalid actual image metadata');
        const file = await files.register({ path: raw.tempImagePath, size: bytes, type: 'image', mimeType, width: info.width, height: info.height }, () => active(session));
        if (payload.maxWidth !== undefined) { let value: { file?: ManagedMedia } | undefined; try { value = await files.resize(file.id, { maxWidth: payload.maxWidth as number, maxHeight: payload.maxHeight as number, quality: payload.quality as number, timeout: payload.timeout as number }) as { file?: ManagedMedia }; active(session); return value; } catch (error) { if (value?.file?.id) await files.release([value.file.id]); throw error; } finally { await files.release([file.id]); } }
        return { file };
        });
      };
      return {
        async start(payload) {
          validate('startCameraPreview', payload, viewId);
          if (!available()) throw new MizarError('UNSUPPORTED', 'Mini-program embedded camera is unavailable');
          if (disposed || !token(viewId) || !token(payload.sessionId)) throw new MizarError('CANCELLED', 'Camera owner is unavailable');
          if (taroCaptureSessions.has(taro)) throw new MizarError('RESOURCE_EXHAUSTED', 'Another camera, scanner or picker is active');
          const surface = getTaroCameraSurface(taro, viewId); if (!surface) throw new MizarError('INVALID_ARGUMENT', 'Camera view is not mounted');
          const session: Session = { id: payload.sessionId, viewId, surface, position: payload.devicePosition, maxZoom: 1, zoom: 1, closing: false, pending: new Set(), token: {} };
          sessions.set(viewId, session); taroCaptureSessions.set(taro, session.token); surface.stopped = () => { if (!session.switching) void stop(session).catch(() => {}); }; emit(session, 'starting');
          return tracked(session, async () => {
            try { await taro.authorize!({ scope: 'scope.camera' }); active(session); const ready = await surface.mount(payload.devicePosition); active(session); session.maxZoom = ready.maxZoom; session.context = surface.context() as Taro.CameraContext; emit(session, 'previewing'); return { started: true }; }
            catch (value) { const error = failure(value); emit(session, 'error', error); void stop(session).catch(() => {}); throw error; }
          });
        },
        async stop(payload) { validate('stopCameraPreview', payload, viewId); const session = sessions.get(viewId); if (!session || session.id !== payload.sessionId) return { stopped: true }; return stop(session); },
        async takePhoto(payload) { validate('takeCameraPhoto', payload, viewId); return photo(read(payload), payload); },
        async invoke(action, payload) {
          validate(action, payload, viewId);
          if (action === 'getCameraControls') { const session = sessions.get(viewId); return { devicePosition: session?.position ?? null, zoom: session ? { min: 1, max: session.maxZoom, value: session.zoom } : null, flashModes: session ? ['off', 'on', 'auto', 'torch'] : [], focus: false, recording: !!taro.getVideoInfo && taro.canIUse?.('CameraContext.startRecord') === true, frames: !!files.resize, faceDetection: options.faceAvailable?.() === true }; }
          const session = read(payload); active(session);
          if (!session.context || session.pending.size && action !== 'stopCameraRecording' || session.recordStarting) throw new MizarError('RESOURCE_EXHAUSTED', 'Another real camera operation is pending');
          if (action === 'sampleCameraFrame') return photo(session, payload);
          if (action === 'focusCamera') throw new MizarError('UNSUPPORTED', 'The official mini-program camera has no focus-point API');
          if (action === 'switchCameraPreview') return tracked(session, async () => { if (session.record) throw new MizarError('RESOURCE_EXHAUSTED', 'Recording must stop before changing the lens'); if (!['front', 'back'].includes(payload.devicePosition as string)) throw new MizarError('INVALID_ARGUMENT', 'Invalid camera position'); session.switching = true; try { await surfaceDetach(session); active(session); const ready = await session.surface.mount(payload.devicePosition as 'front' | 'back'); active(session); session.position = payload.devicePosition as 'front' | 'back'; session.maxZoom = ready.maxZoom; session.zoom = 1; session.context = session.surface.context() as Taro.CameraContext; return { applied: true }; } finally { session.switching = false; } });
          if (action === 'setCameraZoom') return tracked(session, async () => { if (!Number.isFinite(payload.zoom) || (payload.zoom as number) < 1 || (payload.zoom as number) > session.maxZoom) throw new MizarError('INVALID_ARGUMENT', 'Zoom exceeds the actual camera range'); const result = await callback<Taro.CameraContext.StartRecordSuccessCallbackResult>((success, fail) => session.context!.setZoom({ zoom: payload.zoom as number, success, fail })); active(session); if (!Number.isFinite(result.zoom) || result.zoom < 1 || result.zoom > session.maxZoom) throw new MizarError('MEDIA_ERROR', 'Camera did not report actual zoom'); session.zoom = result.zoom; return { zoom: result.zoom }; });
          if (action === 'setCameraFlash') return tracked(session, async () => { if (!['off', 'on', 'auto', 'torch'].includes(payload.mode as string)) throw new MizarError('INVALID_ARGUMENT', 'Invalid flash mode'); await session.surface.setFlash(payload.mode as string); active(session); return { applied: true }; });
          if (action === 'startCameraRecording') return tracked(session, async () => {
            if (session.record) throw new MizarError('RESOURCE_EXHAUSTED', 'Recording is already active');
            if (!Number.isInteger(payload.maxDuration) || (payload.maxDuration as number) < 3 || (payload.maxDuration as number) > 30) throw new MizarError('UNSUPPORTED', 'This official CameraContext version supports at most 30 seconds');
            session.recordStarting = true;
            try {
            try { await taro.authorize!({ scope: 'scope.record' }); } catch (value) { throw failure(value); } active(session); session.maxDuration = payload.maxDuration as number; session.recordWork = undefined; session.recordStop = undefined; session.recordFile = undefined; session.recordClaimed = false; session.recordStarted = false;
            session.record = new Promise<ManagedMedia>((resolve, reject) => { session.recordResolve = resolve; session.recordReject = reject; }); session.record.catch(() => {});
            try { await callback<TaroGeneralResult>((success, fail) => session.context!.startRecord({ success, fail, timeoutCallback: value => { void recorded(session, value.tempVideoPath).catch(() => {}); } })); session.recordStarted = true; active(session); emit(session, 'recording'); session.recordTimer = setTimeout(() => { if (!session.closing && session.record && !session.recordWork) void stopRecording(session).catch(() => { void stop(session).catch(() => {}); }); }, (payload.maxDuration as number) * 1000); return { started: true }; }
            catch (failure) { session.recordReject?.(failure); if (!session.recordStarted) session.record = undefined; throw failure; }
            } finally { session.recordStarting = false; }
          });
          if (action === 'stopCameraRecording') { if (!session.record) throw new MizarError('INVALID_ARGUMENT', 'Start recording first'); if (!session.recordFile) await stopRecording(session); const file = await session.record; active(session); session.recordClaimed = true; session.record = undefined; session.recordFile = undefined; return { file }; }
          throw new MizarError('UNSUPPORTED', 'Unknown mini-program camera control');
        },
        dispose() { const session = sessions.get(viewId); if (session) void stop(session).catch(() => {}); },
      };
    },
    dispose() { disposed = true; for (const session of sessions.values()) void stop(session).catch(() => {}); },
  };
}
type TaroGeneralResult = { errMsg: string };
async function surfaceDetach(session: { surface: { detach(): Promise<void> } }) { await session.surface.detach(); }
