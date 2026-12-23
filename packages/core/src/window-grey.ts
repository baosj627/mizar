import { MizarError, normalizeMizarError } from './errors.ts';

export interface WindowGreyState { enabled: boolean; scope: 'host-content'; coversVideo: false }
export interface WindowGreyController { setEnabled(enabled: boolean): Promise<WindowGreyState>; getState(): Promise<WindowGreyState>; dispose(): Promise<void> }
export interface WindowGreyPort { setWindowGrey(options: { ownerId: string; enabled: boolean }): Promise<unknown>; getWindowGreyState(): Promise<unknown> }
let sequence = 0;
function state(value: unknown): WindowGreyState {
  if (!value || typeof value !== 'object' || typeof (value as WindowGreyState).enabled !== 'boolean' || (value as WindowGreyState).scope !== 'host-content' || (value as WindowGreyState).coversVideo !== false) throw new MizarError('SYSTEM_ERROR', 'Window grey backend returned an invalid or overstated scope');
  return { enabled: (value as WindowGreyState).enabled, scope: 'host-content', coversVideo: false };
}
/** Controllers never steal another page/runtime's lease. Backends own actual rendering. */
export function createWindowGreyAPI(adapter?: Partial<WindowGreyPort>) {
  let disposed = false;
  const controllers = new Set<WindowGreyController>();
  return {
    createController(): WindowGreyController {
      if (disposed) throw new MizarError('CANCELLED', 'Window grey runtime was disposed');
      const ownerId = `grey-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${++sequence}`;
      let retired = false, enabled = false, closing: Promise<void> | undefined, queue: Promise<unknown> = Promise.resolve();
      const check = () => { if (retired || disposed) throw new MizarError('CANCELLED', 'Window grey controller was disposed'); if (!adapter?.setWindowGrey || !adapter?.getWindowGreyState) throw new MizarError('UNSUPPORTED', 'Live host-content grayscale is unavailable on this target'); };
      const enqueue = <T>(work: () => Promise<T>): Promise<T> => { const pending = queue.then(work); queue = pending.catch(() => {}); return pending; };
      const controller: WindowGreyController = {
        setEnabled(value) {
          if (typeof value !== 'boolean') return Promise.reject(new MizarError('INVALID_ARGUMENT', 'Window grey enabled must be a boolean'));
          return enqueue(async () => {
            check();
            // An enable can physically apply before a malformed/late acknowledgement.
            // Keep a cleanup obligation even when caller waiting fails.
            if (value) enabled = true;
            try { const result = state(await adapter!.setWindowGrey!({ ownerId, enabled: value })); enabled = value; if (retired || disposed) throw new MizarError('CANCELLED', 'Window grey controller was disposed'); return result; }
            catch (error) { throw normalizeMizarError(error, 'SYSTEM_ERROR', 'setWindowGrey'); }
          });
        },
        getState() { return enqueue(async () => { check(); const result = state(await adapter!.getWindowGreyState!()); check(); return result; }); },
        dispose() {
          if (closing) return closing;
          retired = true;
          closing = enqueue(async () => { if (enabled && adapter?.setWindowGrey) { state(await adapter.setWindowGrey({ ownerId, enabled: false })); enabled = false; } controllers.delete(controller); });
          closing.catch(() => { closing = undefined; }); // Failed restore is retryable, not acknowledged as success.
          return closing;
        },
      };
      controllers.add(controller); return controller;
    },
    dispose() { if (disposed) return; disposed = true; for (const controller of [...controllers]) void controller.dispose().catch(() => {}); },
  };
}
