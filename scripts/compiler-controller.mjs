/** Own-child lifecycle for the mini-program development compiler. A configuration
 * check is read-only; generation/prepare never runs beside the retired watcher.
 * No PID search, process-group signal, hard timeout or foreign child is used.
 */
export function createCompilerController({ spawnCompiler, spawnPreflight, spawnPrepare,
  onCompilerStarted = () => {}, onStdout = () => {}, onStderr = () => {},
  onReady = () => {}, onRestarting = () => {}, onRestarted = () => {},
  onRejected = () => {}, onFatal = () => {}, onCompilerExit = () => {},
} = {}) {
  if ([spawnCompiler, spawnPreflight, spawnPrepare].some(value => typeof value !== 'function')) throw new Error('Compiler controller requires own-child factories');
  let generation = 0, compiler, restarting, stopping = false, stopped, opened = false;
  const owned = new Set();
  const cancelled = () => new Error('The development compiler controller is stopping');
  const successful = result => !result.error && result.code === 0 && !result.signal;
  const failure = (phase, result) => new Error(`${phase}进程未完成：${result.error ? '启动或子进程错误' : (result.signal || result.code) ?? '未知退出状态'}`);
  const signalOwned = (record, signal) => {
    if (record.done || record.signalled) return;
    record.signalled = true;
    try { record.child.kill(signal); } catch { /* An error is not an exit acknowledgement. Keep the real waiter. */ }
  };
  function ownChild(kind, factory) {
    if (stopping) throw cancelled();
    const child = factory();
    if (!child || typeof child.once !== 'function' || typeof child.kill !== 'function') throw new Error('Own-child factory must return a ChildProcess');
    const record = { child, kind, generation, retired: false, done: false, signalled: false, tail: '', error: undefined, result: undefined, settled: undefined };
    let settle;
    record.settled = new Promise(resolve => { settle = resolve; });
    owned.add(record);
    const finish = (code, signal) => {
      if (record.done) return;
      record.done = true; record.result = { code, signal, error: record.error };
      owned.delete(record); settle(record.result);
    };
    // A failed spawn has no exit, but its close is the physical acknowledgement.
    // A runtime error/failed kill on a live process must not end the waiter early.
    child.once('error', error => { record.error = error; });
    child.once('exit', finish);
    child.once('close', finish);
    if (stopping) signalOwned(record, 'SIGTERM');
    return record;
  }
  const fatal = async (error, phase) => { await stop('SIGTERM'); onFatal(error, { phase }); };
  function start() {
    if (stopping) return false;
    if (compiler && !compiler.done) throw new Error('A compiler is already owned');
    generation++;
    let record;
    try { record = ownChild('compiler', spawnCompiler); }
    catch (error) { void fatal(error, 'compiler'); return false; }
    compiler = record;
    record.child.stdout?.on('data', chunk => {
      onStdout(chunk);
      if (stopping || record.retired || compiler !== record) return;
      record.tail = (record.tail + chunk.toString()).slice(-4096);
      if (!opened && record.tail.includes('[mizar:taro:ready]')) { opened = true; onReady(); }
    });
    record.child.stderr?.on('data', chunk => onStderr(chunk));
    try { onCompilerStarted(record.child, { generation: record.generation }); }
    catch (error) { record.retired = true; void fatal(error, 'compiler'); }
    void record.settled.then(async result => {
      if (stopping || record.retired || compiler !== record) return;
      await stop('SIGTERM'); onCompilerExit(result);
    });
    return !stopping;
  }
  async function reconfigure() {
    if (stopping) return false;
    let check;
    try { check = ownChild('preflight', spawnPreflight); }
    catch (error) { if (!stopping) onRejected(error, { phase: 'preflight' }); return false; }
    const checked = await check.settled;
    if (stopping) return false;
    if (!successful(checked)) { onRejected(failure('配置检查', checked), { phase: 'preflight' }); return false; }
    const previous = compiler;
    if (!previous || previous.done) { await fatal(new Error('The original compiler is no longer running'), 'compiler'); return false; }
    previous.retired = true;
    onRestarting(); signalOwned(previous, 'SIGTERM');
    await previous.settled;
    if (stopping) return false;
    let preparation;
    try { preparation = ownChild('prepare', spawnPrepare); }
    catch (error) { if (!stopping) await fatal(error, 'prepare'); return false; }
    const prepared = await preparation.settled;
    if (stopping) return false;
    if (!successful(prepared)) { await fatal(failure('配置生成', prepared), 'prepare'); return false; }
    if (!start()) return false;
    if (!stopping) onRestarted();
    return !stopping;
  }
  function restart() {
    if (stopping) return Promise.resolve(false);
    if (restarting) return restarting;
    const actual = reconfigure(); restarting = actual;
    void actual.finally(() => { if (restarting === actual) restarting = undefined; }).catch(() => {});
    return actual;
  }
  function stop(signal = 'SIGTERM') {
    if (stopped) return stopped;
    stopping = true;
    if (compiler) compiler.retired = true;
    for (const record of owned) signalOwned(record, signal);
    stopped = Promise.resolve().then(async () => {
      // Include a synchronously returned child even if its factory triggered a
      // re-entrant stop. Once stopping is set, no later awaited stage can spawn.
      while (owned.size) await Promise.all([...owned].map(record => record.settled));
    });
    return stopped;
  }
  return { start, restart, stop, get stopping() { return stopping; }, get generation() { return generation; } };
}
