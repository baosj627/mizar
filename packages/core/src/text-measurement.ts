import { MizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
import { validateImageCompositionCapabilities } from './image-composition-features.ts';
import type { MizarErrorCode } from './types.ts';

export interface MeasureTextOptions { text: string; fontSize: number; fontFamily?: 'system'; timeout?: number; signal?: AbortSignal }
export interface CanvasMeasureTextOptions { text: string; timeout?: number; signal?: AbortSignal }
export type MeasureTextSource = 'android-paint' | 'ios-coretext' | 'harmony-paragraph';
export interface MeasureTextMetrics { width: number; ascent: number; descent: number; fontSize: number; fontFamily: 'system'; coordinateSpace: 'image-pixels'; source: MeasureTextSource }
export interface TextMeasurementRequest { requestId: string; text: string; fontSize: number; fontFamily: 'system'; timeout: number }
export interface TextMeasurementPort {
  available?(): boolean;
  getImageCompositionCapabilities?(): Promise<unknown>;
  measureText?(input: TextMeasurementRequest): Promise<unknown>;
  cancelTextMeasurement?(input: { requestId: string }): Promise<void>;
}
type Controller = ReturnType<typeof createCancellationController>;
export interface TextMeasurementLifecycle { begin(controller: Controller): void; finish(controller: Controller): void; assertActive(): void }
export interface TextMeasurementCaptured { deadline?: number; lifecycle?: TextMeasurementLifecycle }
export interface TextMeasurementRunner { available(): boolean; run(input: MeasureTextOptions, captured?: TextMeasurementCaptured): Promise<MeasureTextMetrics>; dispose(): void }
const failure = (code: MizarErrorCode, message = 'Owned system-font measurement did not complete') => new MizarError(code, message);
const codes = ['INVALID_ARGUMENT', 'UNSUPPORTED', 'RESOURCE_EXHAUSTED', 'NOT_INITIALIZED', 'CANCELLED', 'TIMEOUT', 'MEDIA_ERROR', 'SYSTEM_ERROR'] as const;
function ownCode(error: unknown): MizarErrorCode { const descriptor = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined; return descriptor && 'value' in descriptor && codes.includes(descriptor.value) ? descriptor.value : 'MEDIA_ERROR'; }
function fields(input: unknown, names: string[], code: MizarErrorCode) { try { const prototype = input && typeof input === 'object' ? Object.getPrototypeOf(input) : undefined; if (prototype !== null && prototype !== Object.prototype) throw failure(code); return sandboxFields(input, names); } catch { throw failure(code); } }
export function snapshotMeasureTextOptions(input: unknown): Readonly<MeasureTextOptions & { fontFamily: 'system'; timeout: number }> {
  const raw = fields(input, ['text', 'fontSize', 'fontFamily', 'timeout', 'signal'], 'INVALID_ARGUMENT');
  if (typeof raw.text !== 'string' || !raw.text.length || raw.text.length > 1024 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(raw.text)) throw failure('INVALID_ARGUMENT');
  let bytes: number; try { bytes = sandboxUtf8Size(raw.text); } catch { throw failure('INVALID_ARGUMENT'); }
  if (bytes > 4096 || typeof raw.fontSize !== 'number' || !Number.isFinite(raw.fontSize) || raw.fontSize < 1 || raw.fontSize > 256 || raw.fontFamily !== undefined && raw.fontFamily !== 'system') throw failure('INVALID_ARGUMENT');
  const timeout = raw.timeout === undefined ? 5000 : raw.timeout;
  if (!Number.isSafeInteger(timeout) || Number(timeout) < 1 || Number(timeout) > 120000) throw failure('INVALID_ARGUMENT');
  if (raw.signal !== undefined) { const signal = raw.signal as AbortSignal; if (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function') throw failure('INVALID_ARGUMENT'); }
  return Object.freeze({ text: raw.text, fontSize: raw.fontSize, fontFamily: 'system', timeout: Number(timeout), ...(raw.signal === undefined ? {} : { signal: raw.signal as AbortSignal }) });
}
/** Private physical completion envelope. Its marker never enters public metrics. */
export function validateTextMeasurementReceipt(input: unknown, fontSize: number): { metrics?: MeasureTextMetrics; errorCode?: MizarErrorCode } {
  const raw = fields(input, ['physicalEnded', 'errorCode', 'width', 'ascent', 'descent', 'fontSize', 'fontFamily', 'coordinateSpace', 'source'], 'MEDIA_ERROR');
  if (raw.physicalEnded !== true) throw failure('MEDIA_ERROR');
  if (Object.prototype.hasOwnProperty.call(raw, 'errorCode')) {
    if (Object.keys(raw).length !== 2 || !codes.includes(raw.errorCode as typeof codes[number])) throw failure('MEDIA_ERROR');
    return { errorCode: raw.errorCode as MizarErrorCode };
  }
  if (Object.keys(raw).length !== 8 || ['width', 'ascent', 'descent'].some(key => typeof raw[key] !== 'number' || !Number.isFinite(raw[key]) || Number(raw[key]) < 0 || Number(raw[key]) > 1048576) || raw.fontSize !== fontSize || raw.fontFamily !== 'system' || raw.coordinateSpace !== 'image-pixels' || !['android-paint', 'ios-coretext', 'harmony-paragraph'].includes(raw.source as string)) throw failure('MEDIA_ERROR');
  return { metrics: Object.freeze({ width: raw.width as number, ascent: raw.ascent as number, descent: raw.descent as number, fontSize, fontFamily: 'system', coordinateSpace: 'image-pixels', source: raw.source as MeasureTextSource }) };
}
let ownerSequence = 0;
/** One actual preparation/worker per captured runner, shared by public API and
 * Canvas. Timeout/cancel ends only logical waiting; unknown callbacks retain it. */
export function createTextMeasurementRunner(ports: TextMeasurementPort, assertActive: () => void): TextMeasurementRunner {
  let disposed = false, sequence = 0, pending: { cancel(): void } | undefined;
  const owner = `text-${Date.now().toString(36)}-${++ownerSequence}`;
  const active = () => { assertActive(); if (disposed) throw failure('CANCELLED'); };
  const available = () => !disposed && (ports.available === undefined || ports.available() === true) && typeof ports.getImageCompositionCapabilities === 'function' && typeof ports.measureText === 'function';
  return {
    available,
    async run(input, captured = {}) {
      const started = Date.now(), options = snapshotMeasureTextOptions(input), deadline = captured.deadline ?? started + options.timeout;
      active(); captured.lifecycle?.assertActive();
      if (!Number.isSafeInteger(deadline) || deadline <= started) throw failure('TIMEOUT');
      if (options.signal?.aborted) throw failure('CANCELLED'); if (!available()) throw failure('UNSUPPORTED');
      if (pending) throw failure('RESOURCE_EXHAUSTED', 'The original text measurement still owns physical work');
      const controller = createCancellationController(), requestId = `${owner}-${++sequence}`;
      let logical = false, dispatched = false, cancelSent = false, known = false, retired = false, timer: ReturnType<typeof setTimeout> | undefined;
      let resolve!: (value: MeasureTextMetrics) => void, reject!: (error: MizarError) => void;
      const result = new Promise<MeasureTextMetrics>((yes, no) => { resolve = yes; reject = no; });
      const detachWait = () => { if (timer !== undefined) clearTimeout(timer); try { options.signal?.removeEventListener('abort', abort); } catch {} };
      const sendCancel = () => { if (!dispatched || cancelSent || !ports.cancelTextMeasurement) return; cancelSent = true; void Promise.resolve().then(() => ports.cancelTextMeasurement!({ requestId })).catch(() => {}); };
      const fail = (code: MizarErrorCode) => { if (logical) return; logical = true; detachWait(); reject(failure(code)); controller.abort(); sendCancel(); };
      const abort = () => fail('CANCELLED'), job = { cancel: abort }; pending = job;
      const guard = () => { active(); captured.lifecycle?.assertActive(); if (Date.now() >= deadline) { fail('TIMEOUT'); throw failure('TIMEOUT'); } if (controller.signal.aborted || logical) throw failure('CANCELLED'); };
      const retire = () => { if (!known || retired) return; retired = true; controller.signal.removeEventListener('abort', abort); detachWait(); if (pending === job) pending = undefined; captured.lifecycle?.finish(controller); };
      try { captured.lifecycle?.begin(controller); controller.signal.addEventListener('abort', abort, { once: true }); options.signal?.addEventListener('abort', abort, { once: true }); if (options.signal?.aborted) abort(); }
      catch { known = true; fail('INVALID_ARGUMENT'); retire(); return result; }
      timer = setTimeout(() => fail('TIMEOUT'), Math.max(1, deadline - Date.now()));
      void Promise.resolve().then(async () => {
        guard(); const capabilities = validateImageCompositionCapabilities(await ports.getImageCompositionCapabilities!()); guard();
        if (capabilities.measureText !== true) throw failure('UNSUPPORTED');
        dispatched = true;
        const raw = await ports.measureText!({ requestId, text: options.text, fontSize: options.fontSize, fontFamily: 'system', timeout: Math.max(1, Math.min(options.timeout, deadline - Date.now())) });
        const receipt = validateTextMeasurementReceipt(raw, options.fontSize); known = true;
        if (receipt.errorCode) throw failure(receipt.errorCode); guard();
        retire(); if (!logical) { logical = true; detachWait(); resolve(receipt.metrics!); }
      }).catch(error => {
        const code = ownCode(error);
        if (!dispatched || ['INVALID_ARGUMENT', 'UNSUPPORTED', 'RESOURCE_EXHAUSTED', 'NOT_INITIALIZED'].includes(code)) known = true;
        retire();
        fail(code);
      }).finally(retire).catch(() => { /* Internal teardown cannot produce an unhandled rejection. */ });
      return result;
    },
    dispose() { if (disposed) return; disposed = true; pending?.cancel(); },
  };
}
