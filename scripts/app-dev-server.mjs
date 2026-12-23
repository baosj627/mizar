import { createServer } from 'node:net';
import { createOwnedProcessScope } from './android-run-process.mjs';

/** Use a free port without terminating an unrelated service on the old port. */
export function selectAppDevelopmentPort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen({ host: '0.0.0.0', port: 0 }, () => {
      const port = probe.address().port;
      probe.close(error => error ? reject(error) : resolve(port));
    });
  });
}

/** Raw dev:app owns the compiler and config preparation, including their HTTP
 * workers. Native runners already provide their own scope and do not use this.
 */
export function createAppDevelopmentSession({
  scope = createOwnedProcessScope(), processEvents = process,
  onStopping = () => {}, onStopped = () => {},
} = {}) {
  let stopped, stopping = false;
  const listeners = new Map();
  const detach = () => {
    for (const [event, handler] of listeners) processEvents.removeListener(event, handler);
    listeners.clear();
  };
  const stop = (signal = 'SIGTERM') => {
    if (stopped) return stopped;
    if (!['SIGINT', 'SIGTERM', 'SIGHUP'].includes(signal)) throw new Error('Unsupported App development shutdown signal.');
    stopping = true;
    onStopping();
    // SIGHUP is a terminal close, not a reason to orphan the compiler group.
    stopped = scope.stop(signal === 'SIGHUP' ? 'SIGTERM' : signal).then(() => {
      detach();
      onStopped();
    });
    return stopped;
  };
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
    const handler = () => {
      if (stopping) return;
      // Keep the event loop alive until every owned process has closed its pipes.
      void stop(signal).then(() => { processEvents.exitCode = code; });
    };
    listeners.set(signal, handler);
    processEvents.on(signal, handler);
  }
  const onExit = () => { void stop(); };
  listeners.set('exit', onExit);
  processEvents.once('exit', onExit);
  return {
    spawn: (...args) => scope.spawn(...args), run: (...args) => scope.run(...args),
    stop, get stopping() { return stopping; },
  };
}
