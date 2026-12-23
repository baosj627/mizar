import { MizarError } from '@mizar/core';
import type { ChooseFileResult, Mizar, TaskContext, TaskHandle } from '@mizar/core';

type Services = Pick<Mizar, 'createTaskQueue' | 'chooseFile' | 'releaseFiles'>;
export type DocumentDemoPhase = 'idle' | 'choosing' | 'success' | 'cancelling' | 'cancelled' | 'releasing' | 'released' | 'error';
export interface DocumentDemoSnapshot { busy: boolean; phase: DocumentDemoPhase; result: ChooseFileResult | null; error: unknown; ownedCount: number; retired: boolean }
interface Events { change?(value: DocumentDemoSnapshot): void; result?(value: ChooseFileResult): void; failure?(error: unknown): void }
const copy = (value: ChooseFileResult): ChooseFileResult => ({ source: value.source, files: value.files.map(file => ({ ...file })) });
const cancelled = () => new MizarError('CANCELLED', '文档选择已取消', { operation: 'documentPickerDemo' });

/** Demo-private owner. Metadata only: no reading, preview, opening or uploading. */
export function createDocumentPickerDemo(mz: Services, events: Events = {}) {
  // Runtime replacement disposes this queue synchronously. Retain that owner
  // fence until late picker results have drained; mz itself is a stable facade.
  const queue = mz.createTaskQueue({ concurrency: 1, maxPending: 0 });
  const owned = new Set<string>();
  let hidden = false, retired = false, revision = 0;
  let phase: DocumentDemoPhase = 'idle', result: ChooseFileResult | null = null, error: unknown = null;
  let active: TaskHandle<ChooseFileResult> | undefined;
  let pending: Promise<void> | undefined, closing: Promise<void> | undefined;
  const safely = (callback: () => void) => { try { callback(); } catch { /* A consumer cannot interrupt resource cleanup. */ } };
  function runtimeAlive() {
    if (!queue.getStats().disposed) return true;
    owned.clear(); result = null; retired = true; phase = 'cancelled';
    return false; // The old core/adapter owns disposal and its late-result release.
  }
  const current = (version: number) => runtimeAlive() && !retired && !hidden && revision === version;
  function snapshot(): DocumentDemoSnapshot { runtimeAlive(); return { busy: !!pending, phase, result: result ? copy(result) : null, error, ownedCount: owned.size, retired }; }
  function notify() { safely(() => events.change?.(snapshot())); }
  function assertCurrent(version: number, context?: TaskContext) { context?.throwIfCancelled(); if (!current(version)) throw cancelled(); }
  async function releaseOwned() {
    if (!runtimeAlive()) return;
    const ids = [...owned]; if (!ids.length) return;
    await mz.releaseFiles({ ids });
    for (const id of ids) owned.delete(id);
  }
  function begin(work: () => Promise<void>) {
    const operation = Promise.resolve().then(work).finally(() => { if (pending === operation) pending = undefined; notify(); });
    pending = operation; notify(); return operation;
  }
  function report(cause: unknown) { error = cause; phase = 'error'; safely(() => events.failure?.(cause)); }
  async function select(version: number, count: number, context: TaskContext) {
    try {
      await releaseOwned(); assertCurrent(version, context);
      const value = await mz.chooseFile({ count, maxBytes: 50 * 1024 * 1024, timeout: 120000, signal: context.signal });
      if (runtimeAlive()) for (const file of value.files) owned.add(file.id);
      assertCurrent(version, context);
      return copy(value);
    } catch (cause) {
      await releaseOwned().catch(() => {}); // Failed releases remain tracked for retry.
      throw cause;
    }
  }
  function run(count = 1): Promise<void> {
    if (!runtimeAlive()) { notify(); return Promise.resolve(); }
    if (retired || hidden || pending) return Promise.resolve();
    const version = ++revision; result = null; error = null; phase = 'choosing';
    return begin(async () => {
      let actual: Promise<ChooseFileResult> | undefined, output: ChooseFileResult | undefined, failure: unknown;
      try {
        assertCurrent(version);
        active = queue.submit(context => { actual = select(version, count, context); return actual; });
        output = await active.result;
      } catch (cause) { failure = cause; }
      // TaskHandle cancellation settles early; retain busy and the queue fence
      // until the actual picker callback has completed its late-output cleanup.
      await actual?.catch(() => {}); active = undefined;
      if (!current(version)) { await releaseOwned().catch(() => {}); result = null; phase = 'cancelled'; }
      else if (output) {
        result = output; phase = 'success'; notify();
        if (current(version)) safely(() => events.result?.(copy(output!)));
        if (!current(version)) { result = null; await releaseOwned().catch(() => {}); phase = 'cancelled'; }
      } else if ((failure as { code?: string })?.code === 'CANCELLED') { phase = 'cancelled'; }
      else report(failure);
    });
  }
  function cancel() { if (pending && phase === 'choosing') { revision++; result = null; error = null; phase = 'cancelling'; active?.cancel(); notify(); } }
  function release(): Promise<void> {
    if (pending) return pending;
    if (retired) return closing ?? Promise.resolve();
    const version = ++revision; result = null; error = null; phase = 'releasing';
    return begin(async () => {
      try { await releaseOwned(); phase = 'released'; }
      catch (cause) { if (current(version)) report(cause); else if (runtimeAlive() && !retired) { error = cause; phase = 'error'; } }
    });
  }
  function hide(): Promise<void> {
    hidden = true; revision++; result = null; error = null;
    if (pending) { phase = 'cancelling'; active?.cancel(); notify(); return pending; }
    return release();
  }
  function show() { if (!retired) { hidden = false; notify(); } }
  function dispose(): Promise<void> {
    if (closing) return closing;
    const drain = hide(); retired = true;
    closing = drain.then(() => releaseOwned().catch(() => {})).finally(() => { queue.dispose(); result = null; notify(); });
    return closing;
  }
  return { snapshot, run, cancel, release, hide, show, dispose };
}
