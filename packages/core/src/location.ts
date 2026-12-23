import { MizarError, normalizeMizarError } from './errors.ts';
import type { LocationInfo, LocationListener, LocationOptions, LocationUnsubscribe, LocationWatchOptions, MizarAdapter } from './types.ts';

export function validateLocation(value: unknown): LocationInfo {
  const info = value as LocationInfo;
  const finite = (number: unknown): number is number => typeof number === 'number' && Number.isFinite(number);
  if (!info || info.coordinateSystem !== 'wgs84' || !finite(info.latitude) || Math.abs(info.latitude) > 90
    || !finite(info.longitude) || Math.abs(info.longitude) > 180 || !finite(info.accuracy) || info.accuracy < 0
    || (info.altitude !== null && !finite(info.altitude))
    || (info.altitudeAccuracy !== null && (!finite(info.altitudeAccuracy) || info.altitudeAccuracy < 0))
    || (info.heading !== null && (!finite(info.heading) || info.heading < 0 || info.heading >= 360))
    || (info.speed !== null && (!finite(info.speed) || info.speed < 0))
    || (info.timestamp !== null && (!finite(info.timestamp) || info.timestamp < 0))) {
    throw new MizarError('SYSTEM_ERROR', 'The host returned invalid WGS84 location data');
  }
  return { latitude: info.latitude, longitude: info.longitude, accuracy: info.accuracy, altitude: info.altitude,
    altitudeAccuracy: info.altitudeAccuracy, heading: info.heading, speed: info.speed, timestamp: info.timestamp, coordinateSystem: 'wgs84' };
}
export function locationOptions(options: LocationOptions = {}): LocationOptions & { accuracy: 'balanced' | 'high'; timeout: number } {
  if (!options || typeof options !== 'object') throw new MizarError('INVALID_ARGUMENT', 'Location options must be an object');
  const accuracy = options.accuracy ?? 'balanced'; const timeout = options.timeout ?? 15000;
  if (!['balanced', 'high'].includes(accuracy) || !Number.isInteger(timeout) || timeout < 1 || timeout > 120000) throw new MizarError('INVALID_ARGUMENT', 'Location requires balanced/high accuracy and an integer timeout from 1 to 120000ms');
  if (options.signal !== undefined && (typeof options.signal?.addEventListener !== 'function' || typeof options.signal.removeEventListener !== 'function')) throw new MizarError('INVALID_ARGUMENT', 'Location signal must be an AbortSignal');
  return { accuracy, timeout, signal: options.signal };
}
function safely(callback: (() => void) | undefined) { try { Promise.resolve(callback?.()).catch(() => {}); } catch { /* Consumer-owned callback errors are isolated. */ } }

/** Every explicit location call owns its cancellation, deadline and returned lease. */
export function createLocationAPI(adapter?: MizarAdapter) {
  let disposed = false;
  const cleanups = new Set<() => void>();
  const cancelled = () => new MizarError('CANCELLED', 'Location operation was cancelled');
  const active = () => { if (disposed) throw cancelled(); };
  return {
    async getLocation(input: LocationOptions = {}): Promise<LocationInfo> {
      active(); const options = locationOptions(input);
      if (!adapter?.getLocation) throw new MizarError('UNSUPPORTED', 'getLocation is unavailable');
      return new Promise<LocationInfo>((resolve, reject) => {
        let settled = false;
        const controller = typeof globalThis.AbortController === 'function' ? new AbortController() : undefined;
        const cleanup = () => { clearTimeout(timer); cleanups.delete(cancel); options.signal?.removeEventListener('abort', cancel); };
        const fail = (error: unknown) => { if (settled) return; settled = true; cleanup(); controller?.abort(); reject(normalizeMizarError(error, 'SYSTEM_ERROR', 'getLocation')); };
        const cancel = () => fail(cancelled());
        const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Location acquisition timed out')), options.timeout);
        cleanups.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
        if (options.signal?.aborted) { cancel(); return; }
        Promise.resolve().then(() => { if (settled) return; return adapter.getLocation!({ ...options, signal: controller?.signal ?? options.signal }); }).then(value => {
          if (settled) return;
          try { const location = validateLocation(value); settled = true; cleanup(); resolve(location); } catch (error) { fail(error); }
        }, fail);
      });
    },
    async watchLocation(listener: LocationListener, input: LocationWatchOptions = {}): Promise<LocationUnsubscribe> {
      active(); const options = locationOptions(input);
      if (typeof listener !== 'function' || (input.onError !== undefined && typeof input.onError !== 'function')) throw new MizarError('INVALID_ARGUMENT', 'Location listeners must be functions');
      if (!adapter?.watchLocation) throw new MizarError('UNSUPPORTED', 'watchLocation is unavailable');
      return new Promise<LocationUnsubscribe>((resolve, reject) => {
        let stopped = false; let started = false; let registrationResolved = false; let stopSource: LocationUnsubscribe | undefined; let latest: LocationInfo | undefined;
        const controller = typeof globalThis.AbortController === 'function' ? new AbortController() : undefined;
        const stop = () => {
          if (stopped) return;
          stopped = true; clearTimeout(timer); cleanups.delete(cancel); options.signal?.removeEventListener('abort', cancel);
          controller?.abort(); safely(stopSource); stopSource = undefined;
        };
        const fail = (cause: unknown) => {
          if (stopped) return;
          const error = normalizeMizarError(cause, 'SYSTEM_ERROR', 'watchLocation');
          stop(); if (!registrationResolved) reject(error); else safely(() => input.onError?.(error));
        };
        const cancel = () => fail(cancelled());
        const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Initial location acquisition timed out')), options.timeout);
        cleanups.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
        if (options.signal?.aborted) { cancel(); return; }
        const establish = () => {
          if (stopped || started || !stopSource || !latest) return;
          started = true; clearTimeout(timer);
          safely(() => listener({ ...latest! }));
          if (stopped) reject(cancelled()); else { registrationResolved = true; resolve(stop); }
        };
        const receive = (value: LocationInfo) => {
          if (stopped) return;
          try { latest = validateLocation(value); } catch (error) { fail(error); return; }
          if (started) safely(() => listener({ ...latest! }));
          else establish();
        };
        Promise.resolve().then(() => {
          if (stopped) return;
          return adapter.watchLocation!(receive, { ...options, signal: controller?.signal ?? options.signal, onError: fail });
        }).then(sourceStop => {
          if (stopped) { safely(sourceStop); return; }
          if (typeof sourceStop !== 'function') { fail(new MizarError('SYSTEM_ERROR', 'Location adapter did not return an unsubscribe function')); return; }
          stopSource = sourceStop; establish();
        }, fail);
      });
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...cleanups]) cancel(); cleanups.clear(); },
  };
}
