import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import { snapshotAROptions } from './ar-context-options.ts';
import type { ARContextOptions } from './ar-context-options.ts';
export { snapshotAROptions } from './ar-context-options.ts';
export type { ARContextOptions } from './ar-context-options.ts';
export interface ARCapabilities { version: 1; source: 'ios-arkit'; supported: boolean; cameraPermission: 'granted' | 'not-determined' | 'denied'; worldTracking: boolean; planes: boolean; raycast: boolean; anchors: boolean; rendering: 'owned-window'; maxSessions: 1; maxAnchors: 32; cameraPixels: false; cloud: false }
export interface ARPlane { id: string; transform: readonly number[]; alignment: 'horizontal' | 'vertical'; center: readonly number[]; extent: readonly number[] }
export interface ARFrameSnapshot { source: 'ios-arkit'; state: 'running' | 'paused'; timestampMs: number; tracking: 'normal' | 'limited' | 'unavailable'; reason: 'initializing' | 'excessive-motion' | 'insufficient-features' | 'relocalizing' | 'unknown' | null; transform: readonly number[]; planes: readonly ARPlane[] }
export interface ARRaycastResult { transform: readonly number[]; alignment: 'horizontal' | 'vertical' | 'unknown' }
export interface ARContext {
  readonly id: string;
  getCapabilities(): ARCapabilities;
  getFrame(options?: ARContextOptions): Promise<ARFrameSnapshot>;
  raycast(input: { x: number; y: number }, options?: ARContextOptions): Promise<readonly ARRaycastResult[]>;
  addAnchor(input: { transform: readonly number[] }, options?: ARContextOptions): Promise<{ anchorId: string }>;
  removeAnchor(input: { anchorId: string }, options?: ARContextOptions): Promise<void>;
  pause(options?: ARContextOptions): Promise<void>;
  resume(options?: ARContextOptions): Promise<void>;
  close(): Promise<void>;
  dispose(): Promise<void>;
}
export interface ARSessionReceipt { requestId: string; sessionId: string; source: 'ios-arkit'; state: 'running' | 'paused' }
export interface ARSessionReference { requestId: string; sessionId: string }
export interface ARPort {
  getARCapabilities?(): Promise<unknown>;
  createARSession?(input: { requestId: string }): Promise<unknown>;
  getARFrame?(input: ARSessionReference): Promise<unknown>;
  raycastARSession?(input: ARSessionReference & { x: number; y: number }): Promise<unknown>;
  addARAnchor?(input: ARSessionReference & { transform: readonly number[] }): Promise<unknown>;
  removeARAnchor?(input: ARSessionReference & { anchorId: string }): Promise<unknown>;
  pauseARSession?(input: ARSessionReference): Promise<unknown>;
  resumeARSession?(input: ARSessionReference): Promise<unknown>;
  closeARSession?(input: ARSessionReference): Promise<unknown>;
  cancelARSessionPrepare?(input: { requestId: string }): Promise<unknown>;
}
export interface ARContextOwner { active(): boolean; onRetire(listener: () => void): () => void }
const failure = (code: MizarError['code'] = 'SYSTEM_ERROR') => new MizarError(code, 'The exact system AR session did not complete');
function fields(input: unknown, keys: string[], count?: number, code: MizarError['code'] = 'SYSTEM_ERROR') { try { const value = sandboxFields(input, keys); if (count !== undefined && Object.keys(value).length !== count) throw 0; return value; } catch { throw failure(code); } }
const identifier = (input: unknown) => typeof input === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(input);
function items(input: unknown, max: number): unknown[] { if (!Array.isArray(input) || input.length > max || Reflect.ownKeys(input).length !== input.length + 1) throw failure(); const out: unknown[] = []; for (let n = 0; n < input.length; n++) { const d = Object.getOwnPropertyDescriptor(input, String(n)); if (!d || !('value' in d)) throw failure(); out.push(d.value); } return out; }
function numbers(input: unknown, count: number, minimum = -1000000, maximum = 1000000): readonly number[] { if (!Array.isArray(input) || input.length !== count || Reflect.ownKeys(input).length !== count + 1) throw failure(); const out: number[] = []; for (let n = 0; n < count; n++) { const d = Object.getOwnPropertyDescriptor(input, String(n)); if (!d || !('value' in d) || typeof d.value !== 'number' || !Number.isFinite(d.value) || d.value < minimum || d.value > maximum) throw failure(); out.push(d.value); } return Object.freeze(out); }
export function arTransform(input: unknown): readonly number[] { const a = numbers(input, 16); if ([3, 7, 11].some(n => Math.abs(a[n]!) > 1e-5) || Math.abs(a[15]! - 1) > 1e-5) throw failure(); for (let c = 0; c < 3; c++) for (let d = c; d < 3; d++) { let dot = 0; for (let r = 0; r < 3; r++) dot += a[c * 4 + r]! * a[d * 4 + r]!; if (Math.abs(dot - (c === d ? 1 : 0)) > 1e-3) throw failure(); } const determinant = a[0]! * (a[5]! * a[10]! - a[6]! * a[9]!) - a[4]! * (a[1]! * a[10]! - a[2]! * a[9]!) + a[8]! * (a[1]! * a[6]! - a[2]! * a[5]!); if (Math.abs(determinant - 1) > 1e-3) throw failure(); return a; }
export function validateARCapabilities(input: unknown): ARCapabilities { const raw = fields(input, ['version','source','supported','cameraPermission','worldTracking','planes','raycast','anchors','rendering','maxSessions','maxAnchors','cameraPixels','cloud'], 13); if (raw.version !== 1 || raw.source !== 'ios-arkit' || typeof raw.supported !== 'boolean' || !['granted','not-determined','denied'].includes(raw.cameraPermission as string) || ['worldTracking','planes','raycast','anchors'].some(key => raw[key] !== raw.supported) || raw.rendering !== 'owned-window' || raw.maxSessions !== 1 || raw.maxAnchors !== 32 || raw.cameraPixels !== false || raw.cloud !== false) throw failure(); return Object.freeze(raw) as unknown as ARCapabilities; }
export function validateARSession(input: unknown, requestId: string): ARSessionReceipt { const raw = fields(input, ['requestId','sessionId','source','state'], 4); if (raw.requestId !== requestId || !identifier(raw.sessionId) || raw.source !== 'ios-arkit' || !['running','paused'].includes(raw.state as string)) throw failure(); return Object.freeze(raw) as unknown as ARSessionReceipt; }
export function validateARFrame(input: unknown, reference: ARSessionReference): ARFrameSnapshot {
  const raw = fields(input, ['requestId','sessionId','source','state','timestampMs','tracking','reason','transform','planes'], 9); if (raw.requestId !== reference.requestId || raw.sessionId !== reference.sessionId || raw.source !== 'ios-arkit' || !['running','paused'].includes(raw.state as string) || typeof raw.timestampMs !== 'number' || !Number.isFinite(raw.timestampMs) || raw.timestampMs < 0 || !['normal','limited','unavailable'].includes(raw.tracking as string) || !(raw.reason === null || ['initializing','excessive-motion','insufficient-features','relocalizing','unknown'].includes(raw.reason as string)) || raw.tracking !== 'limited' && raw.reason !== null || !Array.isArray(raw.planes) || raw.planes.length > 64) throw failure();
  const planes = items(raw.planes, 64).map(value => { const plane = fields(value, ['id','transform','alignment','center','extent'], 5); if (!identifier(plane.id) || !['horizontal','vertical'].includes(plane.alignment as string)) throw failure(); return Object.freeze({ id: plane.id as string, alignment: plane.alignment as ARPlane['alignment'], transform: arTransform(plane.transform), center: numbers(plane.center, 3), extent: numbers(plane.extent, 2, 0) }); }); if (new Set(planes.map(p => p.id)).size !== planes.length) throw failure();
  return Object.freeze({ source: raw.source, state: raw.state, timestampMs: raw.timestampMs, tracking: raw.tracking, reason: raw.reason, transform: arTransform(raw.transform), planes: Object.freeze(planes) }) as ARFrameSnapshot;
}
let sequence = 0;
const processSessions = new Set<{ close(): Promise<void> }>();
/** Each OS source remains charged until its original create and close finish.
 * This factory does not request camera permission or synthesize AR geometry. */
export function createOwnedARFactory(port: ARPort | undefined, assertActive: () => void) {
  let disposed = false; const contexts = new Set<{ close(): Promise<void> }>();
  const active = () => { assertActive(); if (disposed) throw failure('CANCELLED'); };
  async function wait<T>(actual: Promise<T>, options: ARContextOptions & { timeout: number }): Promise<T> { let timer: ReturnType<typeof setTimeout> | undefined; let abort = () => {}; const cancellation = new Promise<never>((_, reject) => { abort = () => reject(failure('CANCELLED')); options.signal?.addEventListener('abort', abort, { once: true }); if (options.signal?.aborted) abort(); timer = setTimeout(() => reject(failure('TIMEOUT')), options.timeout); }); try { return await Promise.race([actual, cancellation]); } finally { if (timer) clearTimeout(timer); options.signal?.removeEventListener('abort', abort); } }
  async function capabilities() { active(); if (!port?.getARCapabilities) throw failure('UNSUPPORTED'); const actual = Promise.resolve().then(() => { active(); return port.getARCapabilities!(); }); const value = validateARCapabilities(await wait(actual, { timeout: 5000 })); active(); return value; }
  return {
    getARCapabilities: capabilities,
    async createARContext(input: ARContextOptions = {}, owner?: ARContextOwner): Promise<ARContext> {
      active(); const options = snapshotAROptions(input); if (options.signal?.aborted || owner && !owner.active()) throw failure('CANCELLED'); const caps = await capabilities(); active(); if (!caps.supported || !['createARSession','getARFrame','raycastARSession','addARAnchor','removeARAnchor','pauseARSession','resumeARSession','closeARSession','cancelARSessionPrepare'].every(name => typeof port?.[name as keyof ARPort] === 'function')) throw failure('UNSUPPORTED'); if (caps.cameraPermission !== 'granted') throw failure('PERMISSION_DENIED'); if (processSessions.size >= 1) throw failure('RESOURCE_EXHAUSTED');
      const requestId = 'ar-' + Date.now().toString(36) + '-' + ++sequence; let dead = false, closing: Promise<void> | undefined, reference: ARSessionReference | undefined, pending: Promise<unknown> | undefined, off: (() => void) | undefined, lastTime = -1;
      const live = () => { active(); if (dead || options.signal?.aborted || owner && !owner.active()) throw failure('CANCELLED'); };
      const lease = { close }; contexts.add(lease); processSessions.add(lease);
      let dispatched = false;
      const preparing = Promise.resolve().then(() => { live(); dispatched = true; return port!.createARSession!({ requestId }); }).then(raw => { const value = validateARSession(raw, requestId); reference = { requestId, sessionId: value.sessionId }; return value; });
      function close(): Promise<void> { dead = true; off?.(); off = undefined; options.signal?.removeEventListener('abort', retire); if (closing) return closing; const cancelPreparing = dispatched && !reference ? Promise.resolve().then(() => port!.cancelARSessionPrepare!({ requestId })) : Promise.resolve(null); closing = Promise.resolve().then(async () => { const cancellation = await cancelPreparing; if (cancellation !== null) throw failure(); await pending?.catch(() => {}); await preparing.catch(() => {}); if (reference) { if (await port!.closeARSession!(reference) !== null) throw failure(); } contexts.delete(lease); processSessions.delete(lease); }); return closing; }
      const retire = () => { void close().catch(() => {}); };
      async function invoke<T>(name: keyof ARPort, extra: object, parse: (raw: unknown) => T, rawOptions: ARContextOptions = {}): Promise<T> { live(); const settings = snapshotAROptions(rawOptions); if (settings.signal?.aborted) throw failure('CANCELLED'); if (pending) throw failure('RESOURCE_EXHAUSTED'); const actual = Promise.resolve().then(() => { live(); return (port![name] as (value: object) => Promise<unknown>)({ ...reference!, ...extra }); }); pending = actual; void actual.then(() => { if (pending === actual) pending = undefined; }, () => { if (pending === actual) pending = undefined; }); try { const value = await wait(actual, settings); live(); return parse(value); } catch (error) { if (error instanceof MizarError && ['TIMEOUT','CANCELLED','SYSTEM_ERROR'].includes(error.code)) retire(); throw error; } }
      try {
        off = owner?.onRetire(retire); options.signal?.addEventListener('abort', retire, { once: true }); await wait(preparing, options); live();
        const context: ARContext = {
          id: reference!.sessionId, getCapabilities() { live(); return { ...caps }; },
          getFrame: (settings = {}) => invoke('getARFrame', {}, raw => { const value = validateARFrame(raw, reference!); if (value.timestampMs < lastTime) throw failure(); lastTime = value.timestampMs; return value; }, settings),
          raycast(input, settings = {}) { const raw = fields(input, ['x','y'], 2, 'INVALID_ARGUMENT'); if (['x','y'].some(key => typeof raw[key] !== 'number' || !Number.isFinite(raw[key]) || Number(raw[key]) < 0 || Number(raw[key]) > 1)) return Promise.reject(failure('INVALID_ARGUMENT')); return invoke('raycastARSession', raw, output => Object.freeze(items(output, 16).map(value => { const hit = fields(value, ['transform','alignment'], 2); if (!['horizontal','vertical','unknown'].includes(hit.alignment as string)) throw failure(); return Object.freeze({ transform: arTransform(hit.transform), alignment: hit.alignment as ARRaycastResult['alignment'] }); })), settings); },
          addAnchor(input, settings = {}) { let transform: readonly number[]; try { transform = arTransform(fields(input, ['transform'], 1, 'INVALID_ARGUMENT').transform); } catch { return Promise.reject(failure('INVALID_ARGUMENT')); } return invoke('addARAnchor', { transform }, raw => { const value = fields(raw, ['anchorId'], 1); if (!identifier(value.anchorId)) throw failure(); return { anchorId: value.anchorId as string }; }, settings); },
          removeAnchor(input, settings = {}) { const raw = fields(input, ['anchorId'], 1, 'INVALID_ARGUMENT'); if (!identifier(raw.anchorId)) return Promise.reject(failure('INVALID_ARGUMENT')); return invoke('removeARAnchor', raw, value => { if (value !== null) throw failure(); }, settings); },
          pause: (settings = {}) => invoke('pauseARSession', {}, raw => { const value = validateARSession(raw, requestId); if (value.sessionId !== reference!.sessionId || value.state !== 'paused') throw failure(); }, settings),
          resume: (settings = {}) => invoke('resumeARSession', {}, raw => { const value = validateARSession(raw, requestId); if (value.sessionId !== reference!.sessionId || value.state !== 'running') throw failure(); }, settings), close, dispose: close,
        }; return Object.freeze(context);
      } catch (error) { retire(); throw error; }
    },
    dispose() { disposed = true; for (const context of contexts) void context.close().catch(() => {}); },
  };
}
