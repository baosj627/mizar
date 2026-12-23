import type { ManagedImage, Mizar, RenderSignatureOptions, TaskHandle } from '@mizar/core';
import type { MzSignatureError, MzSignatureReceipt, MzSignatureSnapshot } from './signature.ts';
type Services = Pick<Mizar, 'createTaskQueue' | 'renderSignature' | 'releaseFiles'>;
/** Owns every unclaimed PNG, including late results. Never owns the caller's stroke arrays. */
export function createSignatureController(api: Services, events: { change?(value: MzSignatureSnapshot): void; confirm?(value: MzSignatureReceipt): void; error?(value: MzSignatureError): void } = {}) {
  const queue = api.createTaskQueue({ concurrency: 1, maxPending: 0 }), owned = new Set<string>(), releases = new Map<string, Promise<void>>();
  let result: ManagedImage | null = null, hidden = false, disposed = false, version = 0;
  let pending: Promise<boolean> | undefined, active: TaskHandle<ManagedImage> | undefined, closing: Promise<void> | undefined;
  const safely = (fn: () => void) => { try { fn(); } catch { /* Consumer callbacks cannot interrupt resource cleanup. */ } };
  function alive() { if (!queue.getStats().disposed) return true; owned.clear(); result = null; disposed = true; return false; }
  function snapshot(): MzSignatureSnapshot { alive(); return { busy: !!pending, result: result ? { ...result } : null, cleanupPending: [...owned].filter(id => id !== result?.id).length, hidden, disposed }; }
  const notify = () => safely(() => events.change?.(snapshot()));
  const current = (revision: number) => alive() && !hidden && !disposed && version === revision;
  async function releaseOne(id: string) {
    if (!alive() || !owned.has(id)) return;
    const previous = releases.get(id); if (previous) return previous;
    const task = Promise.resolve().then(async () => { if (!alive()) return; await api.releaseFiles({ ids: [id] }); owned.delete(id); }).catch(error => { if (alive()) safely(() => events.error?.({ operation: 'release', error })); }).finally(() => { releases.delete(id); notify(); });
    releases.set(id, task); return task;
  }
  async function cleanup() { if (alive()) await Promise.all([...owned].filter(id => id !== result?.id).map(releaseOne)); }
  function invalidate() { version++; active?.cancel(); result = null; void cleanup(); notify(); }
  function take(expected = result): ManagedImage | null {
    if (!alive() || disposed || !expected || result !== expected || !owned.has(expected.id)) return null;
    const image = { ...expected }; owned.delete(image.id); result = null; notify(); return image;
  }
  function render(options: Omit<RenderSignatureOptions, 'signal'>): Promise<boolean> {
    if (!alive() || disposed || hidden || pending) return Promise.resolve(false);
    invalidate(); const revision = version;
    const snapshotOptions = { ...options, strokes: options.strokes.map(stroke => ({ ...stroke, points: stroke.points.map(point => ({ ...point })) })) };
    const work = Promise.resolve().then(async () => {
      let actual: Promise<ManagedImage> | undefined, produced: ManagedImage | undefined, failure: unknown;
      try {
        await cleanup(); if (!current(revision)) return false;
        if (owned.size) throw new Error('Previous signature output could not be released');
        active = queue.submit(context => {
          context.throwIfCancelled(); if (!current(revision)) throw new Error('Signature export was invalidated');
          actual = api.renderSignature({ ...snapshotOptions, signal: context.signal }).then(image => { if (alive()) { owned.add(image.id); produced = image; } return image; });
          return actual;
        });
        await active.result;
      } catch (error) { failure = error; }
      // Cancellation may precede an uncancellable renderer callback. Drain that
      // promise before allowing another export or disposing the owner fence.
      await actual?.catch(() => {}); active = undefined;
      if (!current(revision)) { await cleanup(); return false; }
      if (failure || !produced) { await cleanup(); safely(() => events.error?.({ operation: 'export', error: failure ?? new Error('Signature export returned no image') })); return false; }
      const output = { ...produced }; result = output; notify();
      if (current(revision) && result === output) safely(() => events.confirm?.({ image: { ...output }, take: () => take(output) }));
      return true;
    }).finally(() => { if (pending === work) pending = undefined; notify(); });
    pending = work; notify(); return work;
  }
  async function release() { invalidate(); await pending; await cleanup(); }
  function hide() { hidden = true; return release(); }
  function show() { if (alive() && !disposed) { hidden = false; notify(); } }
  function dispose() { if (closing) return closing; disposed = true; closing = hide().finally(() => { if (!owned.size) queue.dispose(); notify(); }); return closing; }
  async function retryCleanup() { await cleanup(); if (disposed && !pending && !owned.size) queue.dispose(); notify(); }
  return { snapshot, render, invalidate, release, retryCleanup, takeResult: () => take(), hide, show, dispose };
}
