import { MizarError, normalizeMizarError } from '../../core/src/index.ts';
import { locationOptions, validateLocation } from '../../core/src/location.ts';
import type { LocationInfo, LocationListener, LocationOptions, LocationUnsubscribe, LocationWatchOptions } from '../../core/src/index.ts';
import type { TaroRuntime } from './taro.ts';

type TaroPosition = { latitude: number; longitude: number; accuracy: number; altitude?: number; verticalAccuracy?: number; speed?: number };
function normalize(value: TaroPosition): LocationInfo {
  const number = (n: unknown): number | null => typeof n === 'number' && Number.isFinite(n) ? n : null;
  return validateLocation({ latitude: value.latitude, longitude: value.longitude, accuracy: value.accuracy,
    altitude: number(value.altitude), altitudeAccuracy: typeof value.verticalAccuracy === 'number' && value.verticalAccuracy > 0 ? value.verticalAccuracy : null,
    speed: typeof value.speed === 'number' && value.speed >= 0 ? value.speed : null, heading: null,
    // WeChat does not provide the measurement timestamp. Receipt time is not measurement time.
    timestamp: null, coordinateSystem: 'wgs84' });
}
function failure(cause: unknown): MizarError {
  if (cause instanceof MizarError) return cause;
  const value = cause as { errMsg?: string; message?: string; errCode?: number }; const message = value?.errMsg ?? value?.message ?? String(cause);
  return new MizarError(/auth|deny|denied|permission/i.test(message) ? 'PERMISSION_DENIED' : /cancel/i.test(message) ? 'CANCELLED' : /timeout/i.test(message) ? 'TIMEOUT' : 'SYSTEM_ERROR', message, { cause });
}
function safe(callback: () => void) { try { Promise.resolve(callback()).catch(() => {}); } catch { /* A consumer cannot interrupt other owners. */ } }
interface WatchEntry { first?: LocationInfo; established: boolean; registrationResolved: boolean; stopped: boolean; emit(value: LocationInfo): void; fail(error: MizarError): void; establish(): void }

/** WeChat start/stop is process-wide. Share ownership across adapters using the same runtime. */
const managers = new WeakMap<TaroRuntime, ReturnType<typeof createManager>>();
function createManager(taro: TaroRuntime) {
  const foreground = new Set<() => void>();
  const entries = new Set<WatchEntry>();
  let lifecycleOwners = 0; let inForeground = true;
  let running = false; let attached = false; let queue = Promise.resolve(); let uncertainStop = false;
  const hidden = () => { inForeground = false; for (const cancel of [...foreground]) cancel(); };
  const shown = () => { inForeground = true; };
  const ownForeground = (cancel: () => void) => {
    foreground.add(cancel);
    return () => { foreground.delete(cancel); };
  };
  const changed = (value: TaroPosition) => {
    let location: LocationInfo;
    try { location = normalize(value); } catch (error) { for (const entry of [...entries]) entry.fail(failure(error)); return; }
    for (const entry of [...entries]) {
      if (entry.stopped) continue;
      if (entry.established) entry.emit(location); else { entry.first = location; if (running) entry.establish(); }
    }
  };
  const sourceError = (value: { errCode: number; errMsg?: string }) => { for (const entry of [...entries]) entry.fail(failure(value)); };
  const detach = () => { if (!attached) return; attached = false; taro.offLocationChange!(changed); taro.offLocationChangeError!(sourceError); };
  const call = (action: 'startLocationUpdate' | 'stopLocationUpdate'): Promise<void> => new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error?: unknown) => { if (settled) return; settled = true; clearTimeout(timer); if (error) reject(failure(error)); else resolve(); };
    const timer = setTimeout(() => finish(new MizarError('TIMEOUT', `${action} did not acknowledge`)), 4000);
    const success = () => {
      if (settled) {
        // A cancelled start may be acknowledged after local timeout. Stop it
        // only if no current owner needs the shared WGS84 engine.
        if (action === 'startLocationUpdate' && !entries.size) { uncertainStop = true; reconcile(); }
        return;
      }
      finish();
    };
    try { if (action === 'startLocationUpdate') taro.startLocationUpdate!({ type: 'wgs84', success, fail: finish }); else taro.stopLocationUpdate!({ success, fail: finish }); }
    catch (error) { finish(error); }
  });
  const reconcile = () => {
    queue = queue.then(async () => {
      if (uncertainStop) { await call('stopLocationUpdate'); uncertainStop = false; running = false; }
      if (!entries.size) {
        detach();
        if (running) { uncertainStop = true; await call('stopLocationUpdate'); uncertainStop = false; running = false; }
        return;
      }
      if (running) return;
      if (!attached) { taro.onLocationChange!(changed); taro.onLocationChangeError!(sourceError); attached = true; }
      uncertainStop = true;
      await call('startLocationUpdate');
      uncertainStop = false; running = true;
      for (const entry of [...entries]) entry.establish();
      if (!entries.size) reconcile();
    }).catch(async error => {
      detach();
      for (const entry of [...entries]) entry.fail(failure(error));
      // A failed registration may still have started the process-wide service.
      if (uncertainStop) {
        try { await call('stopLocationUpdate'); uncertainStop = false; running = false; } catch { /* Keep the uncertainty flag: a new owner must retry stop before starting. */ }
      }
    });
  };
  return {
    // Foreground lifecycle signals are not location observations. Keep them for
    // the adapter lifetime so idle/background reentry cannot start the sensor.
    retain() {
      if (!lifecycleOwners++) { taro.onAppHide!(hidden); taro.onAppShow!(shown); }
      let released = false;
      return () => { if (released) return; released = true; if (!--lifecycleOwners) { taro.offAppHide!(hidden); taro.offAppShow!(shown); } };
    },
    isForeground: () => inForeground,
    ownForeground,
    watch(listener: LocationListener, input: LocationWatchOptions): { ready: Promise<LocationUnsubscribe>; cancel(): void } {
      const options = locationOptions(input);
      let resolve!: (stop: LocationUnsubscribe) => void; let reject!: (error: MizarError) => void;
      const ready = new Promise<LocationUnsubscribe>((done, fail) => { resolve = done; reject = fail; });
      let releaseForeground = () => {};
      const stop = () => { if (entry.stopped) return; entry.stopped = true; entries.delete(entry); clearTimeout(timer); options.signal?.removeEventListener('abort', cancel); releaseForeground(); reconcile(); };
      const entry: WatchEntry = {
        established: false, registrationResolved: false, stopped: false,
        emit: value => { if (!entry.stopped) safe(() => listener({ ...value })); },
        fail: error => { if (entry.stopped) return; stop(); if (entry.registrationResolved) safe(() => input.onError?.(error)); else reject(error); },
        establish() {
          if (entry.stopped || entry.established || !entry.first || !running) return;
          entry.established = true; clearTimeout(timer); entry.emit(entry.first);
          if (entry.stopped) reject(new MizarError('CANCELLED', 'Location watch was cancelled')); else { entry.registrationResolved = true; resolve(stop); }
        },
      };
      const cancel = () => entry.fail(new MizarError('CANCELLED', 'Location watch was cancelled or left the foreground'));
      const timer = setTimeout(() => entry.fail(new MizarError('TIMEOUT', 'Initial location acquisition timed out')), options.timeout);
      entries.add(entry); releaseForeground = ownForeground(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
      if (options.signal?.aborted) cancel(); else reconcile();
      return { ready, cancel };
    },
  };
}

export function createTaroLocation(taro: TaroRuntime) {
  let manager = managers.get(taro); if (!manager) { manager = createManager(taro); managers.set(taro, manager); }
  const shared = manager; const owned = new Set<() => void>(); let disposed = false;
  const foreground = !!taro.onAppHide && !!taro.offAppHide && !!taro.onAppShow && !!taro.offAppShow;
  // Official WeChat tooling documents GCJ-02-only simulation, even for WGS84 requests.
  let simulated = false;
  try { simulated = taro.getDeviceInfo?.().platform === 'devtools'; } catch { /* A device-info read failure does not break unrelated first-batch APIs. */ }
  const capabilities = { getLocation: !simulated && foreground && !!taro.getLocation,
    watchLocation: !simulated && foreground && !!taro.startLocationUpdate && !!taro.stopLocationUpdate && !!taro.onLocationChange && !!taro.offLocationChange && !!taro.onLocationChangeError && !!taro.offLocationChangeError };
  const releaseLifecycle = capabilities.getLocation || capabilities.watchLocation ? shared.retain() : () => {};
  const active = (operation: 'getLocation' | 'watchLocation') => { if (disposed) throw new MizarError('CANCELLED', 'Location adapter was disposed'); if (!capabilities[operation]) throw new MizarError('UNSUPPORTED', simulated ? '微信开发者工具仅提供 GCJ-02 模拟位置，请使用微信真机预览验证 WGS84 定位' : `${operation} requires real WGS84 foreground location APIs`); if (!shared.isForeground()) throw new MizarError('CANCELLED', 'Location requires a foreground application'); };
  return {
    capabilities,
    async getLocation(input: LocationOptions = {}): Promise<LocationInfo> {
      active('getLocation'); const options = locationOptions(input);
      return new Promise<LocationInfo>((resolve, reject) => {
        let settled = false; let releaseForeground = () => {};
        const cleanup = () => { clearTimeout(timer); owned.delete(cancel); releaseForeground(); options.signal?.removeEventListener('abort', cancel); };
        const fail = (error: unknown) => { if (settled) return; settled = true; cleanup(); reject(failure(error)); };
        const cancel = () => fail(new MizarError('CANCELLED', 'Location acquisition was cancelled or left the foreground'));
        const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Location acquisition timed out')), options.timeout);
        owned.add(cancel); releaseForeground = shared.ownForeground(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
        if (options.signal?.aborted) { cancel(); return; }
        // The official one-shot API has no abort handle; cancellation drops late
        // results immediately and never exposes or stores those coordinates.
        Promise.resolve().then(() => settled ? undefined : taro.getLocation!({ type: 'wgs84', altitude: true, isHighAccuracy: options.accuracy === 'high', highAccuracyExpireTime: options.timeout })).then(value => {
          if (settled) return;
          try { const result = normalize(value!); settled = true; cleanup(); resolve(result); } catch (error) { fail(error); }
        }, fail);
      });
    },
    async watchLocation(listener: LocationListener, input: LocationWatchOptions = {}): Promise<LocationUnsubscribe> {
      active('watchLocation'); const options = locationOptions(input);
      if (options.accuracy === 'high') throw new MizarError('UNSUPPORTED', 'Taro continuous location does not expose a high-accuracy switch');
      let operation: ReturnType<typeof shared.watch> | undefined;
      const cancel = () => operation?.cancel();
      operation = shared.watch(listener, { ...input, ...options, onError: error => { owned.delete(cancel); input.onError?.(error); } }); owned.add(cancel);
      try { const stop = await operation.ready; if (disposed) { stop(); throw new MizarError('CANCELLED', 'Location adapter was disposed'); } return () => { owned.delete(cancel); stop(); }; }
      catch (error) { owned.delete(cancel); throw normalizeMizarError(error, 'SYSTEM_ERROR', 'watchLocation'); }
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...owned]) cancel(); owned.clear(); releaseLifecycle(); },
  };
}
