import { watch } from 'node:fs';

/** Watch the directory so editor atomic-save/rename does not orphan the watched file. */
export function watchApplicationConfig(root, { regenerate, onError, debounceMs = 80, watchDirectory = watch } = {}) {
  if (typeof regenerate !== 'function' || typeof onError !== 'function') throw new Error('Config watcher requires regeneration and error callbacks');
  let timer, pending = false, running = false, stopped = false;
  const schedule = () => {
    if (stopped) return;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(run, debounceMs);
  };
  const run = () => {
    timer = undefined;
    if (stopped || running || !pending) return;
    pending = false; running = true;
    void Promise.resolve().then(() => { if (!stopped) return regenerate(); }).catch(error => { if (!stopped) onError(error); }).finally(() => {
      running = false;
      if (pending && !stopped) schedule();
    });
  };
  const watcher = watchDirectory(root, (_event, filename) => {
    if (stopped || filename === null || filename === undefined || String(filename) !== 'mizar.config.ts') return;
    pending = true; schedule();
  });
  watcher.on?.('error', error => { if (!stopped) onError(error); });
  return () => {
    if (stopped) return;
    stopped = true; pending = false;
    if (timer !== undefined) clearTimeout(timer);
    watcher.close();
  };
}
