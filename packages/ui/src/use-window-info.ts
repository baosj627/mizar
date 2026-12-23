import { computed, nextTick, onUnmounted, shallowRef, usePageContext } from '@mizar/vue';
import type { PageContext } from '@mizar/vue';
import { mz } from '@mizar/core';
import type { WindowInfo } from '@mizar/core';
import { sameWindowInfo, useWindowContext } from './window-context.ts';
import { observePageWindow } from './page-window.ts';
import { usePaneFrame } from './pane-context.ts';
import { projectPaneWindow } from './pane-layout.ts';

/** Actual viewport state with show/resize synchronization for cached pages. */
export function useWindowInfo(pageContext?: PageContext) {
  const pane = usePaneFrame();
  const windows = useWindowContext();
  const info = shallowRef<WindowInfo | null>(windows?.getSnapshot() ?? null);
  let page: PageContext;
  // Vue inject only sees ancestors, so a root-owned overlay passes the context
  // it just provided explicitly rather than silently losing resize observers.
  try { page = pageContext ?? usePageContext(); } catch {
    // A standalone visual component may have a measured provider but no real
    // route lifetime. Do not invent a page or start background subscriptions.
    return computed(() => info.value && pane?.value ? projectPaneWindow(info.value, pane.value) : info.value);
  }
  const observer = observePageWindow({
    windows,
    page,
    measure: () => mz.getWindowInfo(),
    // show 仍实测窗口。相同快照的副本不能再触发导航栏、吸顶区等重新测量。
    publish: value => { if (!sameWindowInfo(info.value, value)) info.value = value; },
    afterRender: () => nextTick(),
  });
  onUnmounted(observer.dispose);
  return computed(() => info.value && pane?.value ? projectPaneWindow(info.value, pane.value) : info.value);
}
