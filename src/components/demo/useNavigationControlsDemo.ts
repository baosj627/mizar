import type { TabBarState } from '@mizar/core';

// Retain one owner/queue session in the compatibility wrapper without importing
// either surface's SDK operations into the other surface.
export function useNavigationControlsDemo() {
  const page = usePageContext(), busy = ref(false), output = ref('');
  const detailsOpen = ref(false), tabState = ref<TabBarState | null>(null), notice = ref('');
  let alive = true, sequence = 0;
  const queue = mz.createTaskQueue({ concurrency: 1, maxPending: 0 });
  let task: ReturnType<typeof queue.submit> | undefined;
  let outcome: ((error: unknown, failed: boolean) => void) | undefined;
  const active = () => alive && page.visible && !queue.getStats().disposed;
  const current = (seq: number) => active() && seq === sequence;
  function dispose() { alive = false; sequence++; task?.cancel(); queue.dispose(); }
  onHide(() => { sequence++; output.value = ''; task?.cancel(); });
  onUnload(dispose); onUnmounted(dispose);
  function observeOutcome(handler: (error: unknown, failed: boolean) => void) {
    outcome = handler;
    return () => { if (outcome === handler) outcome = undefined; };
  }
  async function run(work: () => unknown | Promise<unknown>, operation = 'control') {
    if (busy.value || !active()) return;
    busy.value = true; output.value = ''; notice.value = '';
    const seq = ++sequence;
    let actual: Promise<unknown> | undefined;
    try {
      task = queue.submit(context => {
        context.throwIfCancelled();
        if (!current(seq)) throw new MizarError('CANCELLED', '导航示例页面已结束');
        actual = Promise.resolve(work());
        return actual;
      });
      const result = await task.result;
      if (current(seq)) {
        output.value = JSON.stringify({ ...(result && typeof result === 'object' ? result : { rendered: true }), operation, seq }, null, 2);
        outcome?.(undefined, false);
      }
    } catch (error) {
      if (current(seq)) {
        output.value = JSON.stringify({ code: (error as { code?: string })?.code ?? 'NAVIGATION_ERROR', message: error instanceof Error ? error.message : '操作未完成', operation, seq }, null, 2);
        outcome?.(error, true);
      }
    } finally {
      await actual?.catch(() => {});
      task = undefined;
      if (alive) busy.value = false;
    }
  }
  const owner = () => ({ pageKey: page.key }), root = { url: '/pages/index' }, target = { ...root, tabId: 'components' };
  return { busy, output, detailsOpen, tabState, notice, owner, root, target, run, active, observeOutcome };
}

export type NavigationControlsDemo = ReturnType<typeof useNavigationControlsDemo>;
