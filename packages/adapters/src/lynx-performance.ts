import { MizarError } from '../../core/src/errors.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import { validatePerformanceCapabilities, validatePerformanceSnapshot, validatePerformanceFrameSample } from '../../core/src/performance-context.ts';
import type { PerformancePort, PerformanceCapabilities, PerformanceFrameSample } from '../../core/src/performance-context.ts';
import type { MizarRuntimeBridge, RuntimeEventEmitter } from './shared.ts';
import { createLynxCpuMeasurementSource } from './lynx-performance-cpu.ts';
let serial = 0;
export function createLynxPerformance(bridge: MizarRuntimeBridge | null | undefined, events: RuntimeEventEmitter | null | undefined, ready: Promise<void>, operations: Set<string>): PerformancePort & { available(): boolean; dispose(): Promise<void> } {
  const records = new Set<{ stop(): Promise<void> }>(); let disposed = false;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'The original performance adapter retired'); };
  const frameSource = () => typeof events?.addListener === 'function' && typeof events.removeListener === 'function' && ['startPerformanceFrames', 'stopPerformanceFrames'].every(name => operations.has(name));
  const available = () => !disposed && typeof bridge?.invoke === 'function' && operations.has('getPerformanceCapabilities') && (operations.has('getPerformanceSnapshot') || frameSource());
  const invoke = (action: string, input: object): Promise<unknown> => new Promise((resolve, reject) => {
    if (!bridge?.invoke) { reject(new MizarError('UNSUPPORTED', 'No captured performance bridge')); return; }
    try { bridge.invoke(action, JSON.stringify(input), packet => {
      let nativeCode: MizarError['code'] = 'SYSTEM_ERROR';
      try {
        const raw = sandboxFields(packet, ['data', 'error']);
        if (raw.error !== undefined && raw.error !== null) { const error = sandboxFields(raw.error, ['code', 'message']); if (typeof error.code === 'string' && ['UNSUPPORTED', 'INVALID_ARGUMENT', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED'].includes(error.code)) nativeCode = error.code as 'CANCELLED'; throw 0; }
        if (!Object.prototype.hasOwnProperty.call(raw, 'data')) throw new MizarError('SYSTEM_ERROR', 'Missing actual performance callback');
        resolve(raw.data);
      } catch { reject(new MizarError(nativeCode, 'Actual performance callback or cleanup did not complete')); }
    }); } catch {
      const failure = new MizarError('SYSTEM_ERROR', 'Performance dispatch threw; actual completion is unknown');
      Object.defineProperty(failure, 'physicalPending', { value: true });
      reject(failure);
    }
  });
  async function capabilities(): Promise<PerformanceCapabilities> {
    await ready; active(); if (!available()) throw new MizarError('UNSUPPORTED', 'No actual registered performance backend');
    const actual = validatePerformanceCapabilities(await invoke('getPerformanceCapabilities', {})); active();
    const snapshot = actual.snapshot && operations.has('getPerformanceSnapshot'), frames = actual.frames && frameSource();
    return { ...actual, snapshot, frames, snapshotSource: snapshot ? actual.snapshotSource : null, frameSource: frames ? actual.frameSource : null };
  }
  const cpuMeasurement = createLynxCpuMeasurementSource(invoke, events, ready, operations, active);
  return {
    available,
    getPerformanceCapabilities: capabilities,
    beginCpuMeasurement: source => cpuMeasurement.begin(source),
    async getPerformanceSnapshot() { const caps = await capabilities(); active(); if (!caps.snapshot) throw new MizarError('UNSUPPORTED', 'No actual process snapshot source'); const value = await invoke('getPerformanceSnapshot', {}); active(); return validatePerformanceSnapshot(value, caps.snapshotSource!); },
    async subscribePerformanceFrames(input, publish) {
      active(); if (typeof publish !== 'function' || !Number.isSafeInteger(input.intervalMs) || input.intervalMs < 500 || input.intervalMs > 10000) throw new MizarError('INVALID_ARGUMENT', 'Invalid display callback observer');
      const caps = await capabilities(); active(); if (!caps.frames || !frameSource()) throw new MizarError('UNSUPPORTED', 'No actual registered display callback source');
      if (records.size >= 8) throw new MizarError('RESOURCE_EXHAUSTED', 'Original frame registrations remain owned');
      const subscriptionId = 'performance-' + Date.now().toString(36) + '-' + ++serial; let stopped = false, sequence = 0, removing: Promise<void> | undefined, started: Promise<unknown> | undefined;
      const receive = (input?: unknown) => {
        if (stopped || disposed) return;
        try {
          if (Array.isArray(input)) { if (input.length !== 1) return; input = Object.getOwnPropertyDescriptor(input, '0')?.value; }
          const raw = sandboxFields(input, ['subscriptionId', 'source', 'sequence', 'timestamp', 'windowStartMs', 'windowEndMs', 'intervals', 'callbackRate', 'lastIntervalMs']);
          if (Object.keys(raw).length !== 9 || raw.subscriptionId !== subscriptionId) return;
          const { subscriptionId: _id, ...data } = raw, sample = validatePerformanceFrameSample(data, caps.frameSource!);
          if (sample.sequence <= sequence) return; sequence = sample.sequence; try { void Promise.resolve(publish({ ...sample } as PerformanceFrameSample)).catch(() => {}); } catch {}
        } catch { /* No foreign source, getter or invented rate reaches business. */ }
      };
      const record = { stop: async () => {} };
      const stop = (): Promise<void> => {
        stopped = true; if (removing) return removing;
        removing = Promise.resolve().then(async () => {
          await started?.catch(() => {});
          if (await invoke('stopPerformanceFrames', { subscriptionId }) !== null) throw new MizarError('SYSTEM_ERROR', 'Exact display callback stop was not acknowledged');
          events!.removeListener('MizarPerformanceFrames', receive); records.delete(record);
        }); return removing;
      };
      record.stop = stop; records.add(record);
      try { events!.addListener('MizarPerformanceFrames', receive); started = invoke('startPerformanceFrames', { subscriptionId, intervalMs: input.intervalMs }); if (await started !== null) throw new MizarError('SYSTEM_ERROR', 'Actual frame source start was not acknowledged'); active(); if (stopped) throw new MizarError('CANCELLED', 'The original frame startup retired'); return stop; }
      catch (error) { void stop().catch(() => {}); throw error; }
    },
    async dispose() { disposed = true; await Promise.all([cpuMeasurement.dispose(), ...[...records].map(record => record.stop())]); },
  };
}
