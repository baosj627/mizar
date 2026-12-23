import { mz } from '@mizar/core';
import { MizarError } from '../../../core/src/errors.ts';
import { INPUT_SELECTION_LIMIT, inputSelectionRange, inputSelectionReceipt } from '../../../core/src/input-focus.ts';
import type { InputFocusSignal, InputSelectionRange } from '../../../core/src/input-focus.ts';
import type { UiInputSelectionPort } from '../use-input-focus.ts';

interface Query { select(selector: string): { invoke(options: { method: string; params: Record<string, unknown>; success(value: unknown): void; fail(error: unknown): void }): Query }; exec(): void }
interface SelectionHost { createSelectorQuery?(): Query }
declare const lynx: SelectionHost | undefined;
const actualQueries = new Set<object>();
const cancel = () => new MizarError('CANCELLED', 'The exact selection input owner was retired');
function check(signal: InputFocusSignal) { if (signal.cancelled) throw cancel(); }

/** Physical slots survive caller cancellation; only real native callbacks release them. */
function invoke(host: SelectionHost | undefined, id: string, method: string, params: Record<string, unknown>, signal: InputFocusSignal): Promise<unknown> {
  return new Promise((resolve, reject) => {
    try { check(signal); if (typeof host?.createSelectorQuery !== 'function') throw new MizarError('UNSUPPORTED', 'Input selection UI invocation is unavailable'); if (actualQueries.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Actual selection UI work is still pending'); } catch (error) { reject(error); return; }
    const token = {}; actualQueries.add(token); let done = false, dispatched = false;
    const finish = (value?: unknown, error?: MizarError) => {
      if (done) return; done = true; actualQueries.delete(token);
      if (signal.cancelled) reject(cancel()); else if (error) reject(error); else resolve(value);
    };
    try {
      const query = host!.createSelectorQuery!().select('#' + id).invoke({ method, params, success: value => finish(value), fail: error => finish(undefined, new MizarError((error as { code?: number })?.code === 3 ? 'UNSUPPORTED' : 'SYSTEM_ERROR', 'Actual input selection UI invocation failed')) });
      dispatched = true; query.exec();
    } catch {
      // A failure before exec cannot have reached native UI. After attempted
      // dispatch its physical outcome is unknown: keep the slot until callback,
      // while the owning public context supplies its bounded caller timeout.
      if (!dispatched) finish(undefined, new MizarError('SYSTEM_ERROR', 'Input selection command could not be prepared'));
    }
  });
}
function field(value: object, name: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, name);
  if (!descriptor) return undefined;
  if (!Object.prototype.hasOwnProperty.call(descriptor, 'value')) throw new MizarError('SYSTEM_ERROR', 'Invalid actual selection response');
  return descriptor.value;
}
function payload(value: unknown): object {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new MizarError('SYSTEM_ERROR', 'Invalid actual input response');
  const data = field(value, 'data'); if (data !== undefined) { if (!data || typeof data !== 'object' || Array.isArray(data)) throw new MizarError('SYSTEM_ERROR', 'Invalid actual input response'); value = data; }
  return value as object;
}
function selection(value: unknown) {
  const raw = payload(value), text = field(raw, 'value'), nativeStart = field(raw, 'selectionStart'), webStart = field(raw, 'selectionBegin'), end = field(raw, 'selectionEnd');
  if (nativeStart !== undefined && webStart !== undefined && nativeStart !== webStart) throw new MizarError('SYSTEM_ERROR', 'Conflicting actual selection response');
  const start = nativeStart ?? webStart;
  if (start === undefined || end === undefined || start === null || end === null || start === -1 || end === -1) throw new MizarError('UNSUPPORTED', 'This actual input has not reported a selection range');
  if (typeof text !== 'string') throw new MizarError('SYSTEM_ERROR', 'The actual text length is unavailable');
  if (text.length > INPUT_SELECTION_LIMIT) throw new MizarError('RESOURCE_EXHAUSTED', 'The actual selection text exceeds its read budget');
  return inputSelectionReceipt({ start, end, textLength: text.length, isComposing: field(raw, 'isComposing') ?? null, timestamp: Date.now() });
}

/** No native text/metadata IO on mount; probe only an explicit context request. */
export function createLynxInputSelection(host: SelectionHost | undefined = typeof lynx === 'undefined' ? undefined : lynx, readHost: () => Promise<{ platform: string }> = () => mz.getHostAppInfo(), observedComposition?: () => boolean): UiInputSelectionPort {
  let platform: string | undefined = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'web' ? 'web' : undefined;
  let metadata: Promise<void> | undefined;
  let rangeSupported = false, setterSupported = false, requested: InputSelectionRange | undefined;
  const supported = () => ['android', 'ios', 'web', 'harmony'].includes(platform ?? '') && typeof host?.createSelectorQuery === 'function';
  const prepare = async (signal: InputFocusSignal) => {
    check(signal);
    if (platform === undefined) {
      if (!metadata) metadata = Promise.resolve().then(readHost).then(value => { platform = value.platform; }).catch(() => { throw new MizarError('UNSUPPORTED', 'The exact input host platform is unavailable'); });
      await metadata; check(signal);
    }
    if (!supported()) throw new MizarError('UNSUPPORTED', 'Selection control is not implemented by this input host');
  };
  return {
    available: () => ({ read: supported() && rangeSupported, write: supported() && rangeSupported && setterSupported }),
    async read(signal, id) {
      await prepare(signal);
      try {
        // Harmony's framework-owned input reports only its actual selection
        // event snapshot. It does not expose or infer native text from props.
        const value = await invoke(host, id, platform === 'harmony' ? 'getSelection' : 'getValue', {}, signal); check(signal);
        const result = platform === 'harmony' ? inputSelectionReceipt(payload(value)) : selection(value);
        if (observedComposition?.() === true) result.isComposing = true;
        rangeSupported = true;
        if (requested) { setterSupported = result.start === requested.start && result.end === requested.end; requested = undefined; }
        return result;
      } catch (error) { if (!signal.cancelled) { rangeSupported = false; setterSupported = false; requested = undefined; } throw error; }
    },
    async write(range: InputSelectionRange, signal, id) {
      const bounded = inputSelectionRange(range); await prepare(signal);
      try { await invoke(host, id, 'setSelectionRange', { selectionStart: bounded.start, selectionEnd: bounded.end }, signal); check(signal); requested = bounded; }
      catch (error) { if (!signal.cancelled) { setterSupported = false; requested = undefined; } throw error; }
    },
  };
}
