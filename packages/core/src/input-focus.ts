import { MizarError } from './errors.ts';
import { navigationFields } from './navigation-bar.ts';
export interface InputContextOptions { inputId: string }
export interface InputFocusReceipt { focused: boolean; timestamp: number }
export interface InputSelectionRange { start: number; end: number }
export interface InputSelectionReceipt extends InputSelectionRange { textLength: number | null; isComposing: boolean | null; timestamp: number }
export interface InputContext { focus(): Promise<InputFocusReceipt>; blur(): Promise<InputFocusReceipt>; getSelection(): Promise<InputSelectionReceipt>; setSelectionRange(range: InputSelectionRange): Promise<InputSelectionReceipt>; dispose(): void }
export interface InputFocusSignal { cancelled: boolean; onCancel(listener: () => void): () => void }
export interface InputFocusPort { inputId: string; key: string; active(): boolean; available(): { focus: boolean; blur: boolean; selection?: { read: boolean; write: boolean } }; request(focused: boolean, signal: InputFocusSignal): Promise<void>; readSelection?(signal: InputFocusSignal): Promise<InputSelectionReceipt>; writeSelection?(range: InputSelectionRange, signal: InputFocusSignal): Promise<void>; snapshot(): InputFocusReceipt | null; subscribe(listener: (value: InputFocusReceipt) => void): () => void; onRetire(listener: () => void): () => void }
export const INPUT_SELECTION_LIMIT = 1048576;
export function inputSelectionRange(input: unknown): InputSelectionRange {
  const raw = navigationFields(input, ['start', 'end']);
  if (!Number.isSafeInteger(raw.start) || !Number.isSafeInteger(raw.end) || Number(raw.start) < 0 || Number(raw.end) < Number(raw.start) || Number(raw.end) > INPUT_SELECTION_LIMIT) throw new MizarError('INVALID_ARGUMENT', 'Selection must be an ordered bounded UTF-16 range');
  return { start: Number(raw.start), end: Number(raw.end) };
}
export function inputSelectionReceipt(input: unknown): InputSelectionReceipt {
  let raw: Record<string, unknown>; try { raw = navigationFields(input, ['start', 'end', 'textLength', 'isComposing', 'timestamp']); } catch { throw new MizarError('SYSTEM_ERROR', 'Invalid actual input selection receipt'); }
  if (!Number.isSafeInteger(raw.start) || !Number.isSafeInteger(raw.end) || Number(raw.start) < 0 || Number(raw.end) < Number(raw.start) || Number(raw.end) > INPUT_SELECTION_LIMIT
    || raw.textLength !== null && (!Number.isSafeInteger(raw.textLength) || Number(raw.textLength) < Number(raw.end) || Number(raw.textLength) > INPUT_SELECTION_LIMIT)
    || raw.isComposing !== null && typeof raw.isComposing !== 'boolean' || !Number.isSafeInteger(raw.timestamp) || Number(raw.timestamp) < 0) throw new MizarError('SYSTEM_ERROR', 'Invalid actual input selection receipt');
  return { start: Number(raw.start), end: Number(raw.end), textLength: raw.textLength as number | null, isComposing: raw.isComposing as boolean | null, timestamp: Number(raw.timestamp) };
}
export function inputId(input: unknown) { if (typeof input !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,95}$/.test(input)) throw new MizarError('INVALID_ARGUMENT', 'inputId must be a portable logical identifier'); return input; }
const cancelled = () => new MizarError('CANCELLED', 'The input focus owner was retired');
const safe = (error: unknown) => new MizarError(error instanceof MizarError ? error.code : 'SYSTEM_ERROR', 'The input did not confirm its real focus state');
function receipt(value: InputFocusReceipt): InputFocusReceipt { if (!value || typeof value.focused !== 'boolean' || !Number.isSafeInteger(value.timestamp) || value.timestamp < 0) throw new MizarError('SYSTEM_ERROR', 'Invalid actual input focus event'); return { focused: value.focused, timestamp: value.timestamp }; }
type Run = { target: boolean; confirmation?: InputFocusReceipt; abort(): void; finish(error?: MizarError, value?: InputFocusReceipt): void };
type SelectionRun = { abort(): void; finish(error?: MizarError, value?: InputSelectionReceipt): void };
type Entry = { port: InputFocusPort; alive: boolean; pending?: Run; focusWork?: Run; selectionWork?: SelectionRun; retire: Set<() => void>; release(): void };
export function createInputFocusAPI() {
  const entries = new Set<Entry>(), contexts = new Set<InputContext>(), selectionWork = new Set<SelectionRun>(); let disposed = false;
  function active(entry: Entry) { if (disposed || !entry.alive || !entry.port.active()) throw cancelled(); }
  function select(id: string) { if (disposed) throw cancelled(); const matches = [...entries].filter(entry => entry.alive && entry.port.active() && entry.port.inputId === id); if (!matches.length) throw new MizarError('UNSUPPORTED', 'No visible MzInput/MzTextarea is bound to this inputId'); if (matches.length !== 1) throw new MizarError('INVALID_ARGUMENT', 'inputId is ambiguous across visible page owners'); return matches[0]!; }
  return {
    createInputContext(input: InputContextOptions): InputContext {
      const options = navigationFields(input, ['inputId']), entry = select(inputId(options.inputId)); const support = entry.port.available(); if (!support.focus && !support.blur && !(entry.port.readSelection && support.selection?.read === true)) throw new MizarError('UNSUPPORTED', 'The bound input has no supported focus or selection control'); if (contexts.size >= 64) throw new MizarError('RESOURCE_EXHAUSTED', 'Input context quota is exhausted'); let alive = true, owned: Run | undefined, ownedSelection: SelectionRun | undefined;
      function run(target: boolean): Promise<InputFocusReceipt> {
        try { if (!alive) throw cancelled(); active(entry); if (!entry.port.available()[target ? 'focus' : 'blur']) throw new MizarError('UNSUPPORTED', 'The input renderer cannot control this focus operation'); if (entry.pending || entry.focusWork || entry.selectionWork) throw new MizarError('RESOURCE_EXHAUSTED', 'Another request owns this input'); const previous = entry.port.snapshot(); if (previous?.focused === target) return Promise.resolve(receipt(previous)); } catch (error) { return Promise.reject(safe(error)); }
        const listeners = new Set<() => void>(), signal: InputFocusSignal = { cancelled: false, onCancel(listener) { listeners.add(listener); if (signal.cancelled) listener(); return () => listeners.delete(listener); } };
        return new Promise((resolve, reject) => { let done = false; const current: Run = { target, abort() { signal.cancelled = true; for (const listener of [...listeners]) { try { listener(); } catch {} } listeners.clear(); }, finish(error, value) { if (done) return; if (!error && value && entry.focusWork === current) { current.confirmation = receipt(value); return; } done = true; clearTimeout(timer); if (entry.pending === current) entry.pending = undefined; if (owned === current) owned = undefined; if (error) { current.abort(); reject(safe(error)); } else { listeners.clear(); resolve(receipt(value!)); } } };
          const timer = setTimeout(() => current.finish(new MizarError('TIMEOUT', 'The native input did not emit the requested focus/blur event')), 1800); entry.pending = owned = entry.focusWork = current;
          void Promise.resolve().then(() => { active(entry); if (!alive || signal.cancelled) throw cancelled(); return entry.port.request(target, signal); }).catch(error => current.finish(safe(error))).finally(() => { if (entry.focusWork === current) entry.focusWork = undefined; if (current.confirmation) current.finish(undefined, current.confirmation); });
        });
      }
      const selectionSafe = (error: unknown) => new MizarError(error instanceof MizarError ? error.code : 'SYSTEM_ERROR', 'The input did not confirm its actual selection');
      function selection(range?: InputSelectionRange, write = false): Promise<InputSelectionReceipt> {
        let requested: InputSelectionRange | undefined;
        const check = (signal?: InputFocusSignal) => {
          if (!alive || signal?.cancelled) throw cancelled(); active(entry);
          const focused = entry.port.snapshot();
          if (!focused || receipt(focused).focused !== true) throw new MizarError('UNSUPPORTED', 'Selection requires this exact observed focused input');
          if ([...entries].some(peer => peer !== entry && peer.alive && peer.port.active() && peer.port.snapshot()?.focused === true)) throw new MizarError('INVALID_ARGUMENT', 'The actual focused input owner is ambiguous');
        };
        try {
          if (write) requested = inputSelectionRange(range);
          check();
          if (!entry.port.readSelection || requested && !entry.port.writeSelection) throw new MizarError('UNSUPPORTED', 'This renderer has no supported selection operation');
          if (entry.pending || entry.focusWork || entry.selectionWork) throw new MizarError('RESOURCE_EXHAUSTED', 'Another actual request owns this input');
          if (selectionWork.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Actual input selection work is still pending');
        } catch (error) { return Promise.reject(selectionSafe(error)); }
        const listeners = new Set<() => void>(), signal: InputFocusSignal = { cancelled: false, onCancel(listener) { listeners.add(listener); if (signal.cancelled) listener(); return () => listeners.delete(listener); } };
        return new Promise((resolve, reject) => {
          let done = false;
          const current: SelectionRun = {
            abort() { signal.cancelled = true; for (const listener of [...listeners]) { try { listener(); } catch {} } listeners.clear(); },
            finish(error, value) { if (done) return; done = true; clearTimeout(timer); if (ownedSelection === current) ownedSelection = undefined; if (error) { current.abort(); reject(selectionSafe(error)); } else { listeners.clear(); resolve(inputSelectionReceipt(value)); } },
          };
          const timer = setTimeout(() => current.finish(new MizarError('TIMEOUT', 'Actual input selection did not complete')), 4500);
          entry.selectionWork = ownedSelection = current; selectionWork.add(current);
          const read = async () => { check(signal); const value = inputSelectionReceipt(await entry.port.readSelection!(signal)); check(signal); return value; };
          void Promise.resolve().then(async () => {
            const before = await read();
            if (!requested) return before;
            if (before.textLength === null) throw new MizarError('UNSUPPORTED', 'The renderer cannot verify actual text length');
            if (requested.end > before.textLength) throw new MizarError('INVALID_ARGUMENT', 'Selection exceeds the actual current text length');
            if (before.isComposing === true) throw new MizarError('CANCELLED', 'An observed IME composition owns the selection');
            check(signal); await entry.port.writeSelection!(requested, signal); check(signal);
            const after = await read();
            if (after.start !== requested.start || after.end !== requested.end) throw new MizarError('SYSTEM_ERROR', 'The actual selection does not match the request');
            return after;
          }).then(value => { release(); current.finish(undefined, value); }, error => { release(); current.finish(selectionSafe(error)); });
          function release() {
            // Timeout/retirement only stops caller waiting. The exact physical
            // provider chain retains its input/work slot until it truly settles.
            if (entry.selectionWork === current) entry.selectionWork = undefined; selectionWork.delete(current);
          }
        });
      }
      const context: InputContext = { focus: () => run(true), blur: () => run(false), getSelection: () => selection(), setSelectionRange: range => selection(range, true), dispose() { if (!alive) return; alive = false; entry.retire.delete(retire); owned?.finish(cancelled()); ownedSelection?.finish(cancelled()); contexts.delete(context); } }, retire = () => context.dispose(); contexts.add(context); entry.retire.add(retire); return context;
    },
    getCapabilities() { const flags = { focus: false, blur: false }; if (disposed) return flags; for (const entry of entries) { try { if (entry.alive && entry.port.active()) { const present = entry.port.available(); flags.focus ||= present.focus; flags.blur ||= present.blur; } } catch {} } return flags; },
    getSelectionCapabilities() { const flags = { readSelection: false, setSelectionRange: false }; if (disposed) return flags; for (const entry of entries) { try { if (entry.alive && entry.port.active()) { const present = entry.port.available().selection; flags.readSelection ||= !!entry.port.readSelection && present?.read === true; flags.setSelectionRange ||= !!entry.port.readSelection && !!entry.port.writeSelection && present?.write === true; } } catch {} } return flags; },
    bind(port: InputFocusPort) { inputId(port.inputId); if (disposed) throw cancelled(); if (entries.size >= 128 || [...entries].some(entry => entry.alive && entry.port.key === port.key && entry.port.inputId === port.inputId)) throw new MizarError('RESOURCE_EXHAUSTED', 'Input focus binding is duplicate or exceeds quota'); let off = () => {}, offRetire = () => {}; const entry: Entry = { port, alive: true, retire: new Set(), release() {} }; const retire = () => { for (const listener of [...entry.retire]) listener(); entry.pending?.finish(cancelled()); entry.selectionWork?.finish(cancelled()); };
      entry.release = () => { if (!entry.alive) return; entry.alive = false; retire(); off(); offRetire(); entries.delete(entry); }; entries.add(entry); try { offRetire = port.onRetire(retire); off = port.subscribe(value => { const pending = entry.pending; if (!pending) return; if (disposed || !entry.alive || !port.active()) { pending.finish(cancelled()); return; } try { const confirmed = receipt(value); if (confirmed.focused === pending.target) pending.finish(undefined, confirmed); else pending.confirmation = undefined; } catch (error) { pending.finish(safe(error)); } }); } catch (error) { entry.release(); throw safe(error); } return entry.release; },
    dispose() { if (disposed) return; disposed = true; for (const context of [...contexts]) context.dispose(); for (const entry of [...entries]) entry.release(); },
  };
}
