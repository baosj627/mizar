import { MizarError } from '../../core/src/errors.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import { sensorCapabilities, sensorEvent, unavailableSensorCapabilities } from '../../core/src/physical-sensors.ts';
import type { PhysicalSensorPort, SensorCapabilities } from '../../core/src/physical-sensors.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge, RuntimeEventEmitter } from './shared.ts';
export const physicalSensorNativeOperations = ['getSensorCapabilities', 'startSensorListener', 'stopSensorListener'] as const;
export function createLynxPhysicalSensors(bridge: MizarRuntimeBridge | null | undefined, events: RuntimeEventEmitter | null | undefined, ready: Promise<void>, operations: Set<string>): PhysicalSensorPort & { getCapabilitiesSnapshot(): SensorCapabilities; dispose(): void } {
  const caller = bridge ? createBridgeCaller(bridge, 10000) : undefined, records = new Set<{ stop(): Promise<void> }>(); let disposed = false, sequence = 0;
  const owner = `sensor-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let snapshot: SensorCapabilities = unavailableSensorCapabilities();
  const available = () => !disposed && !!caller && !!events?.addListener && !!events.removeListener && physicalSensorNativeOperations.every(name => operations.has(name));
  const invoke = (action: string, input: object) => caller!.call('invoke', [action, JSON.stringify(input)], 10000);
  return {
    prepare: () => ready, available,
    getCapabilitiesSnapshot: () => available() ? snapshot : unavailableSensorCapabilities(),
    async getSensorCapabilities() { await ready; if (!available()) return unavailableSensorCapabilities(); snapshot = sensorCapabilities(await invoke('getSensorCapabilities', {})); return snapshot; },
    async subscribeSensor(input, publish) {
      await ready; if (!available()) throw new MizarError('UNSUPPORTED', 'This host has no declared physical sensors'); if (records.size >= 16) throw new MizarError('RESOURCE_EXHAUSTED', 'Physical sensor registration quota reached');
      const subscriptionId = `${owner}-${++sequence}`; let stopped = false, started: Promise<unknown>, removing: Promise<void> | undefined;
      const receive = (value?: unknown) => { if (disposed || stopped) return; try { if (Array.isArray(value)) value = Object.getOwnPropertyDescriptor(value, '0')?.value; const raw = sandboxFields(value, ['subscriptionId', 'event']); if (raw.subscriptionId === subscriptionId) publish(sensorEvent(raw.event)); } catch {} };
      const record = { stop() { stopped = true; if (removing) return removing; removing = Promise.resolve().then(async () => { await started.catch(() => {}); const result = await invoke('stopSensorListener', { subscriptionId }); if (result !== null) throw new MizarError('SYSTEM_ERROR', 'Sensor listener was not physically removed'); events!.removeListener('MizarSensorEvent', receive); records.delete(record); }).catch(error => { removing = undefined; throw error; }); return removing; } };
      records.add(record); events!.addListener('MizarSensorEvent', receive); started = invoke('startSensorListener', { subscriptionId, ...input });
      try { if (await started !== null) throw new MizarError('SYSTEM_ERROR', 'Sensor registration was not acknowledged'); if (disposed) throw new MizarError('CANCELLED', 'Sensor owner retired'); return () => record.stop(); }
      catch (error) { void record.stop().catch(() => {}); throw error; }
    },
    dispose() { if (disposed) return; for (const record of [...records]) void record.stop().catch(() => {}); disposed = true; /* Preserve exact cleanup transport until OS stop callbacks complete. */ },
  };
}
