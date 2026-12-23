import { MizarError } from '../../../core/src/errors.ts';
import type { InputFocusSignal } from '../../../core/src/input-focus.ts';
interface Query { select(id: string): { invoke(options: { method: string; params: Record<string, unknown>; success(value: unknown): void; fail(error: unknown): void }): Query }; exec(): void }
declare const lynx: { createSelectorQuery?(): Query } | undefined;
export function requestLynxInputFocus(focused: boolean, signal: InputFocusSignal, id: string) {
  return new Promise<void>((resolve, reject) => {
    if (typeof lynx === 'undefined' || !lynx.createSelectorQuery) { reject(new MizarError('UNSUPPORTED', 'Native input focus invocation is unavailable')); return; }
    let done = false, off = () => {}; const finish = (error?: MizarError) => { if (done) return; done = true; clearTimeout(timer); off(); if (error) reject(error); else resolve(); };
    const timer = setTimeout(() => finish(new MizarError('TIMEOUT', 'Native focus command did not acknowledge dispatch')), 1500); off = signal.onCancel(() => finish(new MizarError('CANCELLED', 'Native focus request was cancelled'))); if (signal.cancelled) return;
    try { const query = lynx.createSelectorQuery().select('#' + id).invoke({ method: focused ? 'focus' : 'blur', params: {}, success() { finish(); }, fail(error) { finish(new MizarError((error as { code?: number })?.code === 3 ? 'UNSUPPORTED' : 'SYSTEM_ERROR', 'Native input focus command failed')); } }); query.exec(); } catch { finish(new MizarError('SYSTEM_ERROR', 'Native input focus command failed')); }
  });
}
