import { MizarError } from '@mizar/core';
import type { Mizar, SandboxFileInfo, TaskContext, TaskHandle } from '@mizar/core';

type Services = Pick<Mizar, 'getCapabilities' | 'createTaskQueue' | 'getStorage' | 'setStorage' | 'writeFile' | 'readFile' | 'getFileInfo' | 'listFiles' | 'removeFile'>;
export const sandboxDemoStorageKey = 'demo.sandbox-files.v1';
export const sandboxDemoSamples = {
  text: { name: 'text.txt', encoding: 'utf8' as const, data: '今天的开发计划\n1. 完成一个页面\n2. 在手机上看看效果\n' },
  binary: { name: 'bytes.bin', encoding: 'base64' as const, data: 'AAECA/7/' },
};
export type SandboxDemoSample = keyof typeof sandboxDemoSamples;
type FileOperation = 'writeFile' | 'readFile' | 'getFileInfo' | 'listFiles' | 'removeFile';
type Operation = FileOperation | 'prepare' | 'restore';
export interface SandboxDemoReceipt { operation: Operation; data: unknown; roundTripMatches?: boolean }
export interface SandboxDemoSnapshot {
  busy: boolean; hidden: boolean; retired: boolean;
  phase: 'idle' | 'running' | 'success' | 'cancelled' | 'error' | 'retired';
  operation: Operation | null; sample: SandboxDemoSample; path: string | null; paths: string[];
  text: string; files: SandboxFileInfo[];
  result: SandboxDemoReceipt | null; error: unknown;
  capabilities: { target: string; environment: string; storage: string; operations: Record<FileOperation, boolean> };
}
interface Events { change?(value: SandboxDemoSnapshot): void; result?(value: SandboxDemoReceipt): void }
const cancelled = () => new MizarError('CANCELLED', '已取消沙箱示例的界面等待；不代表文件操作已回滚', { operation: 'sandboxFilesDemo' });
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const tokenValid = (value: unknown): value is { version: 1; token: string } => !!value && typeof value === 'object'
  && (value as { version?: unknown }).version === 1 && typeof (value as { token?: unknown }).token === 'string'
  && /^[a-z0-9]{8,16}-[a-z0-9]{16}$/.test((value as { token: string }).token);

/** Only exact paths derived from this Demo's persisted token can be read or removed.
 * listFiles is metadata-only and never grants new paths to this controller.
 * Unlike temporary ManagedFile resources these files must NOT be released on hide.
 */
export function createSandboxFilesDemo(mz: Services, events: Events = {}) {
  const queue = mz.createTaskQueue({ concurrency: 1, maxPending: 0 });
  const initial = mz.getCapabilities();
  const capabilities: SandboxDemoSnapshot['capabilities'] = {
    target: initial.target, environment: initial.environment, storage: initial.storage,
    operations: Object.fromEntries(['writeFile', 'readFile', 'getFileInfo', 'listFiles', 'removeFile'].map(key => [key, initial.operations[key as FileOperation] === true])) as Record<FileOperation, boolean>,
  };
  let token: string | null = null, sample: SandboxDemoSample = 'text', text = sandboxDemoSamples.text.data;
  let files: SandboxFileInfo[] = [];
  let hidden = false, retired = false, revision = 0;
  let phase: SandboxDemoSnapshot['phase'] = 'idle', operation: Operation | null = null;
  let result: SandboxDemoReceipt | null = null, error: unknown = null;
  let active: TaskHandle<SandboxDemoReceipt> | undefined, pending: Promise<void> | undefined;
  const pathOf = (kind: SandboxDemoSample) => token ? `demo-files/${token}/${sandboxDemoSamples[kind].name}` : null;
  function alive() { if (queue.getStats().disposed) { retired = true; phase = 'retired'; } return !retired; }
  function current(version: number) { return alive() && !hidden && version === revision; }
  function assertCurrent(version: number, context: TaskContext) { context.throwIfCancelled(); if (!current(version)) throw cancelled(); }
  function snapshot(): SandboxDemoSnapshot {
    alive(); return { busy: !!pending, hidden, retired, phase, operation, sample, path: pathOf(sample), paths: token ? [pathOf('text')!, pathOf('binary')!] : [], text, files: clone(files), result: result ? clone(result) : null, error, capabilities: clone(capabilities) };
  }
  function notify() { if (!retired) { try { events.change?.(snapshot()); } catch { /* Rendering does not own an operation. */ } } }
  function requireOperation(name: FileOperation) {
    if (!mz.getCapabilities().operations[name]) throw new MizarError('UNSUPPORTED', `当前平台不支持 ${name}`, { operation: name });
  }
  function run(name: Operation, work: (context: TaskContext, version: number) => Promise<SandboxDemoReceipt>): Promise<void> {
    if (!alive() || hidden || pending) return Promise.resolve();
    const version = ++revision; operation = name; phase = 'running'; result = null; error = null;
    // Track actual completion too: queue cancellation ends UI waiting but these
    // APIs have no cancellation signal and may still commit persistent writes.
    const task = (async () => {
      let actual: Promise<SandboxDemoReceipt> | undefined, output: SandboxDemoReceipt | undefined, failure: unknown;
      try {
        active = queue.submit(context => { assertCurrent(version, context); actual = work(context, version); return actual; });
        output = await active.result;
      } catch (cause) { failure = cause; }
      await actual?.catch(() => {});
      if (!current(version)) return;
      if (output) { result = output; phase = 'success'; try { events.result?.(clone(output)); } catch { /* Consumer callback cannot undo the write. */ } }
      else { error = failure; phase = (failure as { code?: string })?.code === 'CANCELLED' ? 'cancelled' : 'error'; }
    })().finally(() => { if (pending === task) { pending = undefined; active = undefined; notify(); } });
    pending = task; notify(); return task;
  }
  async function prepareRecord(context: TaskContext, version: number, create: boolean) {
      if (capabilities.storage !== 'persistent') throw new MizarError('UNSUPPORTED', '本示例需要持久存储测试路径，以免刷新后丢失清理入口', { operation: 'sandboxFilesDemo' });
      const saved = await mz.getStorage<unknown>(sandboxDemoStorageKey); assertCurrent(version, context);
      if (saved !== null && !tokenValid(saved)) throw new MizarError('STORAGE_ERROR', '测试路径记录格式不符，未覆盖记录，也未读写任何文件', { operation: 'sandboxFilesDemo' });
      if (saved === null && !create) return false;
      const record = saved ?? { version: 1, token: `${Date.now().toString(36)}-${Array.from({ length: 16 }, () => Math.floor(Math.random() * 36).toString(36)).join('')}` };
      if (saved === null) { await mz.setStorage(sandboxDemoStorageKey, record); assertCurrent(version, context); }
      token = (record as { token: string }).token;
      return saved !== null;
  }
  function prepare() {
    return run('prepare', async (context, version) => {
      const restored = await prepareRecord(context, version, true);
      return { operation: 'prepare', data: { restored, paths: [pathOf('text'), pathOf('binary')], note: '仅准备路径；尚未读取或写入文件。重复写入复用这两条路径。' } };
    });
  }
  function restore() {
    return run('restore', async (context, version) => {
      const restored = await prepareRecord(context, version, false);
      if (!token) return { operation: 'restore', data: { restored: false, exists: false } };
      requireOperation('listFiles');
      const listing = await mz.listFiles(); assertCurrent(version, context);
      const owned = new Set([pathOf('text'), pathOf('binary')]);
      files = listing.files.filter(file => owned.has(file.path));
      const info = files.find(file => file.path === pathOf('text'));
      if (info && mz.getCapabilities().operations.readFile) {
        const value = await mz.readFile({ path: info.path, encoding: 'utf8' }); assertCurrent(version, context); text = value.data;
      }
      return { operation: 'restore', data: { restored, exists: !!info, files: clone(files) } };
    });
  }
  function setText(value: string) { if (alive() && !pending && !hidden && typeof value === 'string' && value.length <= 2000) { text = value; notify(); } }
  function remember(info: SandboxFileInfo) { files = [...files.filter(file => file.path !== info.path), info]; }
  function saveText() {
    const content = text;
    return run('writeFile', async (context, version) => {
      requireOperation('writeFile');
      if (!token) await prepareRecord(context, version, true);
      assertCurrent(version, context);
      const data = await mz.writeFile({ path: pathOf('text')!, data: content, encoding: 'utf8' }); assertCurrent(version, context);
      remember(data); return { operation: 'writeFile', data };
    });
  }
  function select(value: SandboxDemoSample) { if (alive() && !pending && !hidden && (value === 'text' || value === 'binary')) { sample = value; notify(); } }
  function fileOperation(name: FileOperation) {
    const path = pathOf(sample), selected = sandboxDemoSamples[sample];
    if (!path) return Promise.resolve();
    return run(name, async (context, version) => {
      assertCurrent(version, context); requireOperation(name); let data: unknown;
      if (name === 'writeFile') { data = await mz.writeFile({ path, data: sample === 'text' ? text : selected.data, encoding: selected.encoding }); assertCurrent(version, context); remember(data as SandboxFileInfo); }
      else if (name === 'readFile') {
        const value = await mz.readFile({ path, encoding: selected.encoding }); assertCurrent(version, context);
        const roundTripMatches = value.data === (sample === 'text' ? text : selected.data) && value.encoding === selected.encoding;
        if (sample === 'text') text = value.data;
        remember(value); return { operation: name, data: value, roundTripMatches };
      } else if (name === 'getFileInfo') { data = await mz.getFileInfo({ path }); assertCurrent(version, context); remember(data as SandboxFileInfo); }
      else if (name === 'removeFile') { data = await mz.removeFile({ path }); assertCurrent(version, context); files = files.filter(file => file.path !== path); }
      else {
        const value = await mz.listFiles(); assertCurrent(version, context);
        const paths = new Set([pathOf('text'), pathOf('binary')]);
        files = value.files.filter(file => paths.has(file.path));
        data = { files, otherFileCount: value.files.length - files.length, note: '仅展开本示例元信息；其他文件不读取内容、不加入删除范围。' };
      }
      assertCurrent(version, context); return { operation: name, data };
    });
  }
  function cancel() { if (pending) { revision++; phase = 'cancelled'; result = null; error = null; active?.cancel(); notify(); } }
  function hide() { hidden = true; cancel(); notify(); }
  function show() { if (alive()) { hidden = false; notify(); } }
  function dispose() { if (retired) return; hide(); retired = true; queue.dispose(); }
  return { snapshot, prepare, restore, setText, saveText, select, write: () => fileOperation('writeFile'), read: () => fileOperation('readFile'), stat: () => fileOperation('getFileInfo'), list: () => fileOperation('listFiles'), remove: () => fileOperation('removeFile'), cancel, hide, show, dispose };
}
