import { MizarError } from '@mizar/core';
import type { InputContext, InputFocusReceipt, InputSelectionReceipt, KeyboardInfo, Mizar, TaskContext, TaskHandle } from '@mizar/core';
type Services = Pick<Mizar, 'createTaskQueue' | 'createInputContext' | 'onKeyboardHeightChange'>;
export interface InputKeyboardSnapshot { busy: boolean; hidden: boolean; retired: boolean; output: unknown; keyboard: { listening: boolean; seq: number | null; events: number; latest: KeyboardInfo | null } }
function selection(value: InputSelectionReceipt) { return { start: value.start, end: value.end, textLength: value.textLength, isComposing: value.isComposing, timestamp: value.timestamp }; }
function focus(value: InputFocusReceipt) { return { focused: value.focused, timestamp: value.timestamp }; }

/** Private demo of one existing input owner; never reads modelValue or auto IO. */
export function createInputKeyboardDemo(mz: Services, inputId: string, changed?: (value: InputKeyboardSnapshot) => void) {
  const queue = mz.createTaskQueue({ concurrency: 1, maxPending: 0 });
  let input: InputContext | undefined, stopKeyboard: (() => void) | undefined;
  let hidden = false, retired = false, revision = 0, sequence = 0, keyboardEpoch = 0, keyboardSequence: number | null = null, events = 0;
  let output: unknown = null, latest: KeyboardInfo | null = null, pending: Promise<void> | undefined, task: TaskHandle<unknown> | undefined;
  const ownerAlive = () => !retired && !queue.getStats().disposed;
  const current = (version: number) => ownerAlive() && !hidden && version === revision;
  const cancelled = () => new MizarError('CANCELLED', '本输入体验的页面或运行实例已结束');
  const snapshot = (): InputKeyboardSnapshot => ({ busy: !!pending, hidden, retired: !ownerAlive(), output, keyboard: { listening: !!stopKeyboard, seq: keyboardSequence, events, latest: latest ? { ...latest } : null } });
  const notify = () => { if (ownerAlive() && !hidden) changed?.(snapshot()); };
  const guard = (version: number, context: TaskContext) => { context.throwIfCancelled(); if (!current(version)) throw cancelled(); };
  function run(operation: string, work: (version: number, context: TaskContext, seq: number) => Promise<unknown> | unknown): Promise<void> {
    if (pending || !current(revision)) return Promise.resolve();
    const version = ++revision, seq = ++sequence; output = null;
    let actual: Promise<unknown> | undefined;
    const job = Promise.resolve().then(async () => {
      let value: unknown, error: unknown;
      try { task = queue.submit(context => { guard(version, context); actual = Promise.resolve(work(version, context, seq)); return actual; }); value = await task.result; }
      catch (cause) { error = cause; }
      await actual?.catch(() => {}); task = undefined;
      if (current(version)) output = error ? { operation, seq, code: (error as { code?: string })?.code ?? 'SYSTEM_ERROR' } : { operation, seq, result: value };
    }).finally(() => { if (pending === job) pending = undefined; notify(); });
    pending = job; notify(); return job;
  }
  const captureInput = (version: number, context: TaskContext) => { guard(version, context); return input ??= mz.createInputContext({ inputId }); };
  function releaseKeyboard() { keyboardEpoch++; const stop = stopKeyboard; stopKeyboard = undefined; stop?.(); }
  function hide() { hidden = true; revision++; output = null; task?.cancel(); releaseKeyboard(); input?.dispose(); input = undefined; }
  return {
    snapshot,
    focus: (focused: boolean) => run(focused ? 'input.focus' : 'input.blur', async (version, context) => { const owner = captureInput(version, context); const value = await (focused ? owner.focus() : owner.blur()); guard(version, context); return focus(value); }),
    getSelection: () => run('input.getSelection', async (version, context) => { const owner = captureInput(version, context); await owner.focus(); guard(version, context); const value = await owner.getSelection(); guard(version, context); return selection(value); }),
    selectFirst: () => run('input.setSelectionRange', async (version, context) => {
      const owner = captureInput(version, context); await owner.focus(); guard(version, context); const before = await owner.getSelection(); guard(version, context);
      if (before.textLength === null) throw new MizarError('UNSUPPORTED', '实际输入没有提供可验证的当前长度，不猜测 modelValue');
      if (before.textLength < 1) throw new MizarError('INVALID_ARGUMENT', '实际输入为空，不能设置 0..1 的 UTF-16 选区');
      const value = await owner.setSelectionRange({ start: 0, end: 1 }); guard(version, context); return selection(value);
    }),
    startKeyboard: () => run('onKeyboardHeightChange', async (version, context, seq) => {
      if (stopKeyboard) return { listening: true, alreadyListening: true };
      const epoch = ++keyboardEpoch; keyboardSequence = seq; events = 0; latest = null;
      const stop = await mz.onKeyboardHeightChange(value => {
        if (!ownerAlive() || hidden || epoch !== keyboardEpoch) return;
        latest = { height: value.height, duration: value.duration, viewportResized: value.viewportResized }; events = Math.min(1000000000, events + 1);
        notify();
      });
      if (!current(version) || epoch !== keyboardEpoch || context.cancelled) { stop(); throw cancelled(); }
      stopKeyboard = stop; const state = snapshot().keyboard; return { listening: true, events: state.events, latest: state.latest };
    }),
    stopKeyboard: () => run('stopKeyboardHeightChange', () => { releaseKeyboard(); return { listening: false, events }; }),
    hide,
    show() { if (!ownerAlive()) return; hidden = false; notify(); },
    dispose() { if (retired) return; hide(); retired = true; queue.dispose(); },
  };
}
