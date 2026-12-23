// Taro-only: this App protocol has no current official provider here.
// Keep the original scalar validators/exports. No native calls, listeners or permissions.
import { MizarError } from '../../packages/core/src/errors.ts';
import { sandboxFields } from '../../packages/core/src/sandbox-files.mjs';
export type SensorType = 'accelerometer' | 'gyroscope' | 'compass' | 'deviceMotion';
export type SensorSource = 'android-sensor-manager' | 'ios-core-motion' | 'ios-core-location-heading' | 'harmony-sensor';
export interface SensorCapabilities { source: 'android-sensor-manager' | 'ios-core-motion' | 'harmony-sensor' | null; accelerometer: boolean; gyroscope: boolean; compass: boolean; deviceMotion: boolean; minIntervalMs: 20; maxIntervalMs: 1000; maxSubscriptions: 16; coordinateSystem: 'device-fixed'; accelerationConvention: 'android-proper' | 'apple-gravity-included' | 'harmony-proper' | null }
export interface SensorSample { kind: 'sample'; type: SensorType; source: SensorSource; sequence: number; timestamp: number; coordinateSystem: 'device-fixed'; unit: 'm/s2' | 'rad/s' | 'degrees' | 'quaternion'; referenceFrame: 'device' | 'magnetic-north' | 'east-north-up' | 'ios-arbitrary-z-vertical'; values: readonly number[]; accuracy: number | null }
export interface SensorStopped { kind: 'stopped'; type: SensorType; source: SensorSource; reason: 'background' | 'permission' | 'system'; code: 'CANCELLED' | 'PERMISSION_DENIED' | 'SYSTEM_ERROR' }
export type SensorEvent = SensorSample | SensorStopped;
export interface SensorWatchOptions { type: SensorType; intervalMs?: number }
export interface SensorSubscription { readonly type: SensorType; readonly active: boolean; stop(): Promise<void> }
export interface SensorPageOwner { active(): boolean; onRetire(listener: () => void): () => void }
export interface PhysicalSensorPort { prepare?(): Promise<void>; available?(): boolean; getSensorCapabilities?(): Promise<unknown>; subscribeSensor?(options: { type: SensorType; intervalMs: number }, publish: (event: unknown) => void): Promise<() => Promise<void>> }
export const physicalSensorOperations = ['getSensorCapabilities', 'watchSensor'] as const;
const types: SensorType[] = ['accelerometer', 'gyroscope', 'compass', 'deviceMotion'];
const sources = ['android-sensor-manager', 'ios-core-motion', 'ios-core-location-heading', 'harmony-sensor'];
const fail = (code: MizarError['code']) => new MizarError(code, 'Physical sensor operation did not complete');
const fields = (value: unknown, names: string[], code: MizarError['code']) => { try { return sandboxFields(value, names); } catch { throw fail(code); } };
export const unavailableSensorCapabilities = (): SensorCapabilities => ({ source: null, accelerometer: false, gyroscope: false, compass: false, deviceMotion: false, minIntervalMs: 20, maxIntervalMs: 1000, maxSubscriptions: 16, coordinateSystem: 'device-fixed', accelerationConvention: null });
export function sensorWatchOptions(input: unknown): Required<SensorWatchOptions> { const raw = fields(input, ['type', 'intervalMs'], 'INVALID_ARGUMENT'), intervalMs = raw.intervalMs ?? 100; if (!types.includes(raw.type as SensorType) || !Number.isInteger(intervalMs) || Number(intervalMs) < 20 || Number(intervalMs) > 1000) throw fail('INVALID_ARGUMENT'); return Object.freeze({ type: raw.type as SensorType, intervalMs: intervalMs as number }); }
export function sensorCapabilities(input: unknown): SensorCapabilities {
  const raw = fields(input, ['source', ...types, 'minIntervalMs', 'maxIntervalMs', 'maxSubscriptions', 'coordinateSystem', 'accelerationConvention'], 'SYSTEM_ERROR');
  const expected = raw.source === 'android-sensor-manager' ? 'android-proper' : raw.source === 'ios-core-motion' ? 'apple-gravity-included' : raw.source === 'harmony-sensor' ? 'harmony-proper' : null;
  if (![null, 'android-sensor-manager', 'ios-core-motion', 'harmony-sensor'].includes(raw.source as string | null) || types.some(type => typeof raw[type] !== 'boolean') || raw.minIntervalMs !== 20 || raw.maxIntervalMs !== 1000 || raw.maxSubscriptions !== 16 || raw.coordinateSystem !== 'device-fixed' || raw.accelerationConvention !== expected || raw.source === null && types.some(type => raw[type] === true)) throw fail('SYSTEM_ERROR');
  return Object.freeze(raw) as unknown as SensorCapabilities;
}
export function sensorEvent(input: unknown): SensorEvent {
  const descriptor = input && typeof input === 'object' ? Object.getOwnPropertyDescriptor(input, 'kind') : undefined;
  if (descriptor?.value === 'stopped') { const raw = fields(input, ['kind', 'type', 'source', 'reason', 'code'], 'SYSTEM_ERROR'); if (!types.includes(raw.type as SensorType) || !sources.includes(String(raw.source)) || !['background', 'permission', 'system'].includes(String(raw.reason)) || raw.code !== (raw.reason === 'background' ? 'CANCELLED' : raw.reason === 'permission' ? 'PERMISSION_DENIED' : 'SYSTEM_ERROR')) throw fail('SYSTEM_ERROR'); return Object.freeze(raw) as unknown as SensorStopped; }
  const raw = fields(input, ['kind', 'type', 'source', 'sequence', 'timestamp', 'coordinateSystem', 'unit', 'referenceFrame', 'values', 'accuracy'], 'SYSTEM_ERROR');
  const type = raw.type as SensorType, unit = type === 'accelerometer' ? 'm/s2' : type === 'gyroscope' ? 'rad/s' : type === 'compass' ? 'degrees' : 'quaternion';
  const reference = type === 'deviceMotion' ? raw.source === 'ios-core-motion' ? 'ios-arbitrary-z-vertical' : 'east-north-up' : type === 'compass' ? 'magnetic-north' : 'device';
  const count = type === 'deviceMotion' ? 4 : type === 'compass' ? 1 : 3;
  if (raw.kind !== 'sample' || !types.includes(type) || !sources.includes(String(raw.source)) || raw.source === 'ios-core-location-heading' && type !== 'compass' || !Number.isSafeInteger(raw.sequence) || Number(raw.sequence) < 1 || typeof raw.timestamp !== 'number' || !Number.isFinite(raw.timestamp) || raw.timestamp < 0 || raw.coordinateSystem !== 'device-fixed' || raw.unit !== unit || raw.referenceFrame !== reference || !Array.isArray(raw.values) || raw.values.length !== count || raw.accuracy !== null && (typeof raw.accuracy !== 'number' || !Number.isFinite(raw.accuracy) || raw.accuracy < 0)) throw fail('SYSTEM_ERROR');
  const values: number[] = []; for (let index = 0; index < count; index++) { const value = Object.getOwnPropertyDescriptor(raw.values, String(index))?.value; if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > (type === 'deviceMotion' ? 1.001 : 100000)) throw fail('SYSTEM_ERROR'); values.push(value); }
  if (type === 'compass' && (values[0]! < 0 || values[0]! >= 360) || type === 'deviceMotion' && Math.abs(values.reduce((sum, value) => sum + value * value, 0) - 1) > .02) throw fail('SYSTEM_ERROR');
  return Object.freeze({ ...raw, values: Object.freeze(values) }) as unknown as SensorSample;
}
/** Foreground hardware subscriptions are page owned. At most one application
 * callback is in flight per subscription, with one coalesced latest sample. */
export function createPhysicalSensorAPI(_port: PhysicalSensorPort | undefined, assertActive: () => void, ownerSource?: () => SensorPageOwner | undefined) {
  let disposed = false; const active = () => { assertActive(); if (disposed) throw fail('CANCELLED'); };
  return { async getSensorCapabilities(): Promise<SensorCapabilities> { active(); return unavailableSensorCapabilities(); },
    async watchSensor(input: SensorWatchOptions, listener: (event: SensorEvent) => void | Promise<void>): Promise<SensorSubscription> { active(); sensorWatchOptions(input); if (typeof listener !== 'function') throw fail('INVALID_ARGUMENT'); const owner = ownerSource?.(); if (owner && !owner.active()) throw fail('CANCELLED'); throw fail('UNSUPPORTED'); },
    dispose() { disposed = true; } };
}
export type PhysicalSensorAPI = Omit<ReturnType<typeof createPhysicalSensorAPI>, 'dispose'>;

