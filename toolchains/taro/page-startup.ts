import { MizarError } from '../../packages/core/src/errors.ts';

/** Alipay does not expose an owning page during App setup. Start shared work
 * after the first real native load, without waiting for a business child mount. */
export function createPageOwnedStartup(work: () => unknown | Promise<unknown>) {
  let started = false, disposed = false;
  let resolve!: (value: unknown) => void, reject!: (error: unknown) => void;
  const ready = new Promise<unknown>((yes, no) => { resolve = yes; reject = no; });
  return {
    ready,
    start() {
      if (started || disposed) return;
      started = true;
      Promise.resolve().then(() => {
        if (disposed) throw new MizarError('CANCELLED', 'Application startup owner retired');
        return work();
      }).then(resolve, reject);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      reject(new MizarError('CANCELLED', 'Application startup owner retired'));
    },
  };
}
