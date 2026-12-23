import { MizarError } from '../../core/src/errors.ts';
import type { TaroRuntime } from './taro.ts';

type PageBinding = {
  owner: object; hidden: boolean; deferred: boolean; alive: boolean;
  deliverHide(): void;
};
type Picker = {
  owner: object; token: object; deadline: number; signal?: AbortSignal;
  physical(): boolean; active(): boolean; cancel(error?: MizarError): void;
  shown(): void;
};
const pages = new WeakMap<object, Set<PageBinding>>();
const pickers = new WeakMap<object, Picker>();
function currentPage(taro: TaroRuntime): object | undefined {
  try { const stack = taro.getCurrentPages?.(); return stack?.[stack.length - 1]; }
  catch { return undefined; } // Missing/unknown ownership never protects a hide.
}
function flush(binding: PageBinding) {
  if (!binding.deferred || !binding.alive) return;
  binding.deferred = false; binding.deliverHide();
}
/** Framework page hooks only. This is not foreground evidence or a generic hide exemption. */
export function createTaroPickerPageLifecycle(taro: TaroRuntime, owner: object | undefined, deliverHide: () => void) {
  const binding: PageBinding | undefined = owner ? { owner, hidden: false, deferred: false, alive: true, deliverHide } : undefined;
  if (binding) { const entries = pages.get(taro) ?? new Set<PageBinding>(); entries.add(binding); pages.set(taro, entries); }
  return {
    hide() {
      if (!binding) { deliverHide(); return; }
      if (!binding.alive || binding.hidden) return;
      binding.hidden = true;
      const picker = pickers.get(taro);
      if (picker?.owner === binding.owner && picker.active() && currentPage(taro) === binding.owner) binding.deferred = true;
      else deliverHide();
    },
    show() {
      if (!binding?.alive) return;
      if (currentPage(taro) !== binding.owner) { flush(binding); pickers.get(taro)?.cancel(); return; }
      const wasHidden = binding.hidden; binding.hidden = false; binding.deferred = false;
      const picker = pickers.get(taro); if (wasHidden && picker?.owner === binding.owner) picker.shown();
    },
    unload() {
      if (!binding?.alive) return;
      flush(binding); binding.alive = false;
      const picker = pickers.get(taro); if (picker?.owner === binding.owner) picker.cancel();
      const entries = pages.get(taro); entries?.delete(binding); if (!entries?.size) pages.delete(taro);
    },
  };
}
/** A newly loaded/shown native page cannot keep the previous page's picker exception. */
export function reconcileTaroPickerPages(taro: TaroRuntime) {
  const current = currentPage(taro), picker = pickers.get(taro);
  if (picker && picker.owner !== current) picker.cancel();
  for (const binding of pages.get(taro) ?? []) if (binding.owner !== current) flush(binding);
}
/** Call immediately before the actual system API, never during queued/prepared work. */
export function beginTaroPickerLifecycle(taro: TaroRuntime, token: object, physical: () => boolean, deadline: number, signal?: AbortSignal) {
  const owner = currentPage(taro), binding = owner ? [...(pages.get(taro) ?? [])].find(page => page.owner === owner && page.alive) : undefined;
  if (!owner || !binding || binding.hidden || !physical() || signal?.aborted || Date.now() >= deadline) return undefined;
  let ended = false, returned = false, cause: MizarError | undefined, waiter: { resolve(): void; reject(error: MizarError): void } | undefined;
  const valid = () => !ended && !signal?.aborted && Date.now() < deadline && physical();
  const active = () => valid() && !returned;
  const finish = (error?: MizarError) => {
    if (ended) return; ended = true; cause = error;
    clearTimeout(timer); signal?.removeEventListener('abort', abort);
    if (pickers.get(taro) === picker) pickers.delete(taro);
    const pending = waiter; waiter = undefined;
    if (error) pending?.reject(error); else pending?.resolve();
    flush(binding);
  };
  const abort = () => finish(new MizarError('CANCELLED', 'The owning system-picker wait was cancelled'));
  const picker: Picker = {
    owner, token, deadline, signal, physical, active,
    cancel: error => finish(error ?? new MizarError('CANCELLED', 'The owning system-picker page is no longer active')),
    shown() { returned = true; const pending = waiter; waiter = undefined; pending?.resolve(); },
  };
  const timer = setTimeout(() => finish(new MizarError('TIMEOUT', 'The system picker did not return to its owning page before the deadline')), Math.max(1, deadline - Date.now()));
  pickers.set(taro, picker); signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  return {
    async waitForReturn() {
      if (ended) { if (cause) throw cause; return; }
      if (!valid() || currentPage(taro) !== owner || !binding.alive) { picker.cancel(); throw cause!; }
      // The real API callback can precede App/Page.onShow (observed in WeChat
      // tools). Do not adopt/copy its paths while the actual page remains hidden.
      if (binding.hidden) await new Promise<void>((resolve, reject) => { waiter = { resolve, reject }; });
      if (ended && cause) throw cause;
      if (!valid() || currentPage(taro) !== owner || !binding.alive || binding.hidden) { picker.cancel(); throw cause!; }
      returned = true;
    },
    finish: () => finish(), cancel: (error?: MizarError) => picker.cancel(error),
  };
}
