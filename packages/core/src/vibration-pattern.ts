import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import type { MizarErrorCode } from './types.ts';

export interface VibrationSegment { duration: number; /** 0 = silent gap; absent = system default. */ intensity?: number }
export interface VibrationPatternOptions { segments: readonly VibrationSegment[] }
export interface VibrationCapabilities {
  platform: 'android' | 'ios' | 'harmony' | 'web' | 'mp-weixin' | 'mp-alipay';
  hardware: boolean | null; pattern: boolean; intensity: boolean; maxSegments: 16; maxDuration: 1000;
}
export interface VibrationPatternPort {
  getVibrationCapabilities?(): Promise<unknown>;
  vibratePattern?(options: VibrationPatternOptions): Promise<unknown>;
}
export interface VibrationPatternAPI {
  getVibrationCapabilities(): Promise<VibrationCapabilities>;
  /** One OS request, at most 16 segments / 1000ms including silent gaps. */
  vibratePattern(options: VibrationPatternOptions): Promise<void>;
}
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
const own = (value: object, key: string) => Object.getOwnPropertyDescriptor(value, key);
function fields(value: unknown, names: string[], code: MizarErrorCode): Record<string, unknown> {
  try { return sandboxFields(value, names); } catch { throw new MizarError(code, 'Invalid vibration fields'); }
}
export function snapshotVibrationPattern(value: unknown): VibrationPatternOptions {
  const raw = fields(value, ['segments'], 'INVALID_ARGUMENT'), segments = raw.segments;
  if (!Array.isArray(segments) || segments.length < 1 || segments.length > 16
      || Reflect.ownKeys(segments).some(key => key !== 'length' && (typeof key !== 'string' || !/^\d+$/.test(key) || String(Number(key)) !== key || Number(key) >= segments.length))) throw new MizarError('INVALID_ARGUMENT', 'Invalid vibration segments');
  let total = 0, pulse = false;
  const result: VibrationSegment[] = [];
  for (let index = 0; index < segments.length; index++) {
    const descriptor = own(segments, String(index));
    if (!descriptor || !('value' in descriptor)) throw new MizarError('INVALID_ARGUMENT', 'Invalid vibration segment');
    const entry = fields(descriptor.value, ['duration', 'intensity'], 'INVALID_ARGUMENT');
    if (!Number.isInteger(entry.duration) || (entry.duration as number) < 1 || (entry.duration as number) > 1000
        || entry.intensity !== undefined && (typeof entry.intensity !== 'number' || !Number.isFinite(entry.intensity) || entry.intensity < 0 || entry.intensity > 1)) throw new MizarError('INVALID_ARGUMENT', 'Invalid vibration segment');
    total += entry.duration as number; pulse ||= entry.intensity !== 0;
    result.push(Object.freeze({ duration: entry.duration as number, ...(entry.intensity === undefined ? {} : { intensity: entry.intensity as number }) }));
  }
  if (total > 1000 || !pulse) throw new MizarError('INVALID_ARGUMENT', 'Vibration must contain a bounded pulse');
  return Object.freeze({ segments: Object.freeze(result) });
}
export function validateVibrationCapabilities(value: unknown): VibrationCapabilities {
  const raw = fields(value, ['platform', 'hardware', 'pattern', 'intensity', 'maxSegments', 'maxDuration'], 'SYSTEM_ERROR');
  if (Object.keys(raw).length !== 6 || !['android', 'ios', 'harmony', 'web', 'mp-weixin', 'mp-alipay'].includes(raw.platform as string)
      || !(raw.hardware === null || typeof raw.hardware === 'boolean') || typeof raw.pattern !== 'boolean' || typeof raw.intensity !== 'boolean'
      || raw.maxSegments !== 16 || raw.maxDuration !== 1000 || raw.intensity && !raw.pattern || raw.hardware !== true && (raw.pattern || raw.intensity)) throw new MizarError('SYSTEM_ERROR', 'Invalid vibration capability receipt');
  return Object.freeze({ platform: raw.platform as VibrationCapabilities['platform'], hardware: raw.hardware as boolean | null,
    pattern: raw.pattern, intensity: raw.intensity, maxSegments: 16, maxDuration: 1000 });
}
/** No inference from fixed haptics; physical in-flight slots end only at the actual provider settlement. */
export function createVibrationPatternAPI(ports: VibrationPatternPort, run: Runner, assertActive: () => void, onCapabilities?: (value: VibrationCapabilities) => void): VibrationPatternAPI & { dispose(): void } {
  let disposed = false, physical = 0;
  const waiters = new Set<() => void>();
  function execute<T>(operation: string, work: () => Promise<T>): Promise<T> {
    assertActive(); if (disposed) return Promise.reject(new MizarError('CANCELLED', 'Vibration owner was retired'));
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const cancel = () => { if (settled) return; settled = true; waiters.delete(cancel); reject(new MizarError('CANCELLED', 'Vibration owner was retired')); };
      waiters.add(cancel);
      const actual = Promise.resolve().then(() => run(operation, 'SYSTEM_ERROR', async () => {
        assertActive(); if (disposed) throw new MizarError('CANCELLED', 'Vibration owner was retired');
        return work();
      }));
      actual.then(value => { if (settled) return; settled = true; waiters.delete(cancel); if (disposed) reject(new MizarError('CANCELLED', 'Vibration owner was retired')); else resolve(value); }, error => { if (settled) return; settled = true; waiters.delete(cancel); reject(error); });
    });
  }
  return {
    async getVibrationCapabilities() { return execute('getVibrationCapabilities', async () => {
      if (!ports.getVibrationCapabilities || !ports.vibratePattern) throw new MizarError('UNSUPPORTED', 'Vibration pattern host is absent');
      const result = validateVibrationCapabilities(await ports.getVibrationCapabilities());
      try { onCapabilities?.({ ...result }); } catch { /* Observers cannot change actual OS metadata. */ }
      return result;
    }); },
    async vibratePattern(value) {
      const input = snapshotVibrationPattern(value);
      return execute('vibratePattern', async () => {
        if (!ports.getVibrationCapabilities || !ports.vibratePattern) throw new MizarError('UNSUPPORTED', 'Vibration pattern host is absent');
        if (physical >= 4) throw new MizarError('RESOURCE_EXHAUSTED', 'Vibration requests are still pending');
        physical++;
        try {
          const caps = validateVibrationCapabilities(await ports.getVibrationCapabilities());
          assertActive(); if (disposed) throw new MizarError('CANCELLED', 'Vibration owner was retired');
          if (!caps.pattern || input.segments.some(segment => segment.intensity !== undefined && segment.intensity > 0) && !caps.intensity) throw new MizarError('UNSUPPORTED', 'Requested vibration intensity is unavailable');
          const result = await ports.vibratePattern(input);
          if (result !== null) throw new MizarError('SYSTEM_ERROR', 'Invalid vibration acknowledgement');
        } finally { physical--; }
      });
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...waiters]) cancel(); }
  };
}
