import type { Mizar } from '@mizar/core';
type Services = Pick<Mizar, 'createTaskQueue' | 'captureViewport' | 'releaseFiles'>;
export interface ViewportCaptureDemoSnapshot { busy: boolean; hidden: boolean; retired: boolean; pendingRelease: number; output: unknown }
export function createViewportCaptureDemo(mz: Services, change: (state: ViewportCaptureDemoSnapshot) => void = () => {}) {
  // The original runtime owns this queue. Replacement disposes it, so a late
  // result must never release an old file through a new mz namespace.
  const lifetime = mz.createTaskQueue({ concurrency: 1, maxPending: 0 }), owned = new Set<string>();
  let hidden = false, retired = false, revision = 0, output: unknown = null, pending: Promise<void> | undefined;
  const alive = () => !lifetime.getStats().disposed;
  const current = (version: number) => alive() && !retired && !hidden && revision === version;
  const snapshot = (): ViewportCaptureDemoSnapshot => ({ busy: !!pending, hidden, retired: retired || !alive(), pendingRelease: owned.size, output });
  const notify = () => { if (alive() && !retired && !hidden) change(snapshot()); };
  async function release() {
    const ids = [...owned]; if (!alive() || !ids.length) return;
    await mz.releaseFiles({ ids });
    if (alive()) for (const id of ids) owned.delete(id);
  }
  function run(capture: boolean) {
    if (pending || !current(revision)) return Promise.resolve();
    const version = ++revision; output = null;
    const job = Promise.resolve().then(async () => {
      if (!current(version)) return; // No dispatch after disposal before this microtask.
      try {
        if (!capture) { await release(); if (current(version)) output = { released: true, pendingRelease: owned.size }; return; }
        // Retry release obligations before admitting another screenshot.
        await release(); if (!current(version)) return;
        const frame = await mz.captureViewport({ timeout: 10000 });
        if (!alive()) return; // Original native runtime remains responsible for late cleanup.
        owned.add(frame.image.id);
        await release();
        if (current(version)) output = {
          image: { width: frame.image.width, height: frame.image.height, size: frame.image.size, mimeType: frame.image.mimeType },
          viewport: { ...frame.viewport }, scaleX: frame.scaleX, scaleY: frame.scaleY,
          source: frame.source, scope: frame.scope, nativeSurfaces: frame.nativeSurfaces, managedReleased: true,
        };
      } catch (error) {
        if (current(version)) output = { code: (error as { code?: string })?.code ?? 'MEDIA_ERROR', message: '操作未完成；未释放的自有临时文件保留重试记录' };
      }
    }).finally(() => { if (pending === job) pending = undefined; notify(); });
    pending = job; notify(); return job;
  }
  return {
    snapshot, capture: () => run(true), release: () => run(false),
    hide() { hidden = true; revision++; output = null; },
    show() { if (!retired) { hidden = false; notify(); } },
    dispose() {
      if (retired) return; retired = true; hidden = true; revision++; output = null;
      // Logical disappearance does not free a physical request slot early.
      void (pending ?? Promise.resolve()).then(() => release().catch(() => {})).finally(() => lifetime.dispose());
    },
  };
}
