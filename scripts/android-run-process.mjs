import { spawn as spawnProcess } from 'node:child_process';

const CAPTURE_BYTES = 256 * 1024;
const cancellation = () => Object.assign(new Error('The development process scope is stopping.'), { code: 'MIZAR_PROCESS_CANCELLED' });
const requireSignal = signal => {
  if (!['SIGINT', 'SIGTERM'].includes(signal)) throw new Error('Only SIGINT and SIGTERM may be forwarded to an owned child.');
  return signal;
};
const tail = (previous, chunk) => {
  const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
  if (bytes.length >= CAPTURE_BYTES) return Buffer.from(bytes.subarray(bytes.length - CAPTURE_BYTES));
  const combined = Buffer.concat([previous, bytes]);
  return combined.length > CAPTURE_BYTES ? Buffer.from(combined.subarray(combined.length - CAPTURE_BYTES)) : combined;
};

/** Each real POSIX child owns a separate process group, including its compiler
 * workers. Never signal the caller's terminal group or a discovered stranger.
 * Test/injected children retain the simple ChildProcess acknowledgement contract.
 */
export function createOwnedProcessScope({ spawnChild = spawnProcess, stdout = process.stdout, stderr = process.stderr } = {}) {
  if (typeof spawnChild !== 'function') throw new Error('An own-child spawn function is required.');
  const owned = new Set();
  let stopping = false, stopped;

  function spawn(command, args, { cwd, env, timeoutMs, stream = true, onStdout, onStderr, signal } = {}) {
    if (stopping) throw cancellation();
    if (timeoutMs !== undefined && (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2147483647)) throw new Error('timeoutMs must be a positive bounded number.');
    if (signal !== undefined && (typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw new Error('signal must be an AbortSignal.');
    const grouped = spawnChild === spawnProcess && process.platform !== 'win32';
    const child = spawnChild(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], shell: false,
      ...(grouped ? { detached: true } : {}) });
    if (!child || typeof child.once !== 'function' || typeof child.kill !== 'function') throw new Error('The own-child factory must return a ChildProcess.');
    let done = false, exited = false, signalled = false, error, timer, escalation, treeStopped, capturedOut = Buffer.alloc(0), capturedError = Buffer.alloc(0), finish;
    const terminateGroup = value => {
      if (!grouped || !Number.isSafeInteger(child.pid) || child.pid <= 1) return false;
      try { process.kill(-child.pid, value); return true; }
      catch (failure) { if (failure.code !== 'ESRCH') error ||= failure; return false; }
    };
    const completion = new Promise(resolve => { finish = resolve; });
    const record = {
      child,
      completion,
      kill(value = 'SIGTERM') {
        requireSignal(value);
        if (done || exited && !grouped || signalled) return false;
        signalled = true;
        if (grouped) {
          const sent = terminateGroup(value);
          // An unresponsive compiler must not leave its HTTP listener alive.
          escalation = setTimeout(() => terminateGroup('SIGKILL'), 2000);
          escalation.unref();
          return sent;
        }
        if (spawnChild === spawnProcess && process.platform === 'win32' && Number.isSafeInteger(child.pid)) {
          // Windows has no POSIX process groups. taskkill /T follows only this
          // exact owned child tree; killing the parent first would orphan it.
          treeStopped = new Promise(resolveTree => {
            const killer = spawnProcess('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { shell: false, windowsHide: true, stdio: 'ignore' });
            killer.once('error', failure => { error ||= failure; child.kill(value); });
            killer.once('close', resolveTree);
          });
          return true;
        }
        try { return child.kill(value); }
        catch (failure) { error ||= failure; return false; } // Keep waiting for physical acknowledgement.
      },
    };
    owned.add(record);
    const acknowledge = (code, exitSignal) => {
      if (done) return;
      done = true;
      if (timer !== undefined) clearTimeout(timer);
      if (escalation !== undefined) clearTimeout(escalation);
      // A worker may have detached its stdio but retained its inherited group.
      // Final cleanup is restricted to the group created by this exact spawn.
      if (grouped) terminateGroup('SIGKILL');
      signal?.removeEventListener('abort', abort);
      const settled = () => {
        owned.delete(record);
        finish({ code, signal: exitSignal, ...(error ? { error } : {}), stdout: capturedOut.toString('utf8'), stderr: capturedError.toString('utf8') });
      };
      if (treeStopped) void treeStopped.then(settled); else settled();
    };
    const abort = () => {
      if (done) return;
      error ||= Object.assign(new Error('The owned child operation was cancelled.'), { code: 'MIZAR_PROCESS_CANCELLED' });
      record.kill('SIGTERM');
    };
    const consume = (kind, chunk) => {
      if (done) return;
      if (kind === 'stdout') capturedOut = tail(capturedOut, chunk);
      else capturedError = tail(capturedError, chunk);
      try {
        if (stream) (kind === 'stdout' ? stdout : stderr)?.write(chunk);
        (kind === 'stdout' ? onStdout : onStderr)?.(chunk);
      } catch (failure) {
        error ||= failure;
        record.kill('SIGTERM');
      }
    };
    child.once('error', failure => { error ||= failure; });
    // `exit` confirms that the process has stopped, not that its output pipes
    // have drained. Keep capturing diagnostic tails until `close`, and do not
    // signal an already exited child while waiting for those pipes to close.
    child.once('exit', () => { exited = true; if (grouped) record.kill('SIGTERM'); });
    // Failed spawn has no exit. Its close is still the final acknowledgement.
    child.once('close', acknowledge);
    child.stdout?.on('data', chunk => consume('stdout', chunk));
    child.stderr?.on('data', chunk => consume('stderr', chunk));
    if (timeoutMs !== undefined && !done) timer = setTimeout(() => {
      if (done) return;
      error ||= Object.assign(new Error('The owned child exceeded its operation timeout.'), { code: 'MIZAR_PROCESS_TIMEOUT' });
      record.kill('SIGTERM');
    }, timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    // Include a child returned synchronously by a factory which re-entered stop().
    if (stopping && !done) { error ||= cancellation(); record.kill('SIGTERM'); }
    return record;
  }

  async function run(command, args, options) {
    const result = await spawn(command, args, options).completion;
    if (result.error || result.code !== 0 || result.signal) {
      const failure = result.error || new Error(`The owned child failed (${result.signal || result.code || 'unknown'}).`);
      failure.stdout = result.stdout;
      failure.stderr = result.stderr;
      failure.exitCode = result.code;
      failure.exitSignal = result.signal;
      throw failure;
    }
    return { stdout: result.stdout, stderr: result.stderr, code: result.code };
  }

  function stop(signal = 'SIGTERM') {
    requireSignal(signal);
    if (stopped) return stopped;
    stopping = true;
    stopped = Promise.resolve().then(async () => {
      // Waiting in a loop covers a synchronously returned re-entrant child too.
      // Once stopping is set, no new awaited stage may spawn.
      while (owned.size) await Promise.all([...owned].map(record => record.completion));
    });
    // Publish the same waiter before signalling: a synchronous kill callback
    // may re-enter stop(), and must not create a second shutdown operation.
    for (const record of owned) record.kill(signal);
    return stopped;
  }
  return { spawn, run, stop, get stopping() { return stopping; } };
}
