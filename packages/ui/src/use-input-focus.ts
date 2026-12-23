import { onMounted, onHide, onShow, onUnload, onUnmounted, usePageContext, watch } from '@mizar/vue';
import { MizarError } from '../../core/src/errors.ts';
import { bindInputFocus } from '../../core/src/input-focus-binding.ts';
import { inputId as validateId } from '../../core/src/input-focus.ts';
import type { InputFocusReceipt, InputFocusSignal, InputSelectionReceipt, InputSelectionRange } from '../../core/src/input-focus.ts';
import { uiMeasureId } from './use-ui-measurement.ts';
export interface UiInputSelectionPort { available(): { read: boolean; write: boolean }; read(signal: InputFocusSignal, id: string): Promise<InputSelectionReceipt>; write?(range: InputSelectionRange, signal: InputFocusSignal, id: string): Promise<void> }
export function useInputFocus(options: { inputId(): string | undefined; nativeId?: string; enabled(): boolean; available(): boolean; request(focused: boolean, signal: InputFocusSignal, id: string): Promise<void>; selection?: UiInputSelectionPort; reset?(): void; unavailable(error: MizarError): void }) {
  const logical = options.inputId(), id = options.nativeId ?? (logical === undefined ? undefined : uiMeasureId('input'));
  if (logical === undefined) return { id, invalidate() {}, observe(_focused: boolean) {} };
  let scope: ReturnType<typeof usePageContext> | undefined; try { scope = usePageContext(); } catch {}
  let alive = true, mounted = false, shown = scope?.visible ?? false, snapshot: InputFocusReceipt | null = null, unbind: (() => void) | undefined;
  const listeners = new Set<(receipt: InputFocusReceipt) => void>(), retires = new Set<() => void>();
  const active = () => alive && mounted && shown && !!scope?.visible && !scope.unloaded;
  function retire() { snapshot = null; options.reset?.(); for (const listener of [...retires]) listener(); }
  onMounted(() => { mounted = true; try { validateId(logical); if (!scope || !id || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(id)) throw new MizarError('NOT_INITIALIZED', 'Input focus requires a real page and portable renderer id'); unbind = bindInputFocus({ inputId: logical, key: scope.key + ':' + id, active, available: () => ({ focus: options.enabled() && options.available(), blur: options.available(), ...(options.selection ? { selection: options.enabled() ? options.selection.available() : { read: false, write: false } } : {}) }), snapshot: () => snapshot ? { ...snapshot } : null, request(focused, signal) { if (!active() || signal.cancelled) return Promise.reject(new MizarError('CANCELLED', 'Input owner is hidden')); return options.request(focused, signal, id); }, ...(options.selection ? {
    async readSelection(signal: InputFocusSignal) { if (!active() || !options.enabled() || snapshot?.focused !== true || signal.cancelled) throw new MizarError('CANCELLED', 'Selection input owner is inactive'); const value = await options.selection!.read(signal, id); if (!active() || !options.enabled() || snapshot?.focused !== true || signal.cancelled) throw new MizarError('CANCELLED', 'Selection input owner was retired'); return value; },
    ...(options.selection.write ? { async writeSelection(range: InputSelectionRange, signal: InputFocusSignal) { if (!active() || !options.enabled() || snapshot?.focused !== true || signal.cancelled) throw new MizarError('CANCELLED', 'Selection input owner is inactive'); await options.selection!.write!(range, signal, id); if (!active() || !options.enabled() || snapshot?.focused !== true || signal.cancelled) throw new MizarError('CANCELLED', 'Selection input owner was retired'); } } : {}),
  } : {}), subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }, onRetire(listener) { retires.add(listener); return () => retires.delete(listener); } }); } catch (error) { options.unavailable(new MizarError(error instanceof MizarError ? error.code : 'SYSTEM_ERROR', 'The public input focus owner could not be bound')); } });
  watch(options.inputId, value => { if (value === logical) return; retire(); unbind?.(); unbind = undefined; options.unavailable(new MizarError('INVALID_ARGUMENT', 'inputId is immutable; remount the input')); });
  watch(options.enabled, enabled => { if (!enabled) retire(); }, { flush: 'sync' });
  onHide(() => { shown = false; retire(); }); onShow(() => { shown = true; }); onUnload(() => { shown = false; retire(); unbind?.(); unbind = undefined; }); onUnmounted(() => { alive = false; retire(); unbind?.(); listeners.clear(); retires.clear(); });
  return { id, invalidate: retire, observe(focused: boolean) { if (!active()) return; snapshot = { focused, timestamp: Date.now() }; for (const listener of [...listeners]) listener({ ...snapshot }); } };
}
