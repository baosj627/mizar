import { ref, watch } from '@mizar/vue';

/** 下载可能在长按期间完成；启用即记录手势，不等到收到就绪事件才监听。 */
export function createBundleInput(activity: () => void) {
  const enabled = ref(false);
  let touching = false;
  function touchEnded(event?: { touches?: ArrayLike<unknown> }) {
    touching = (event?.touches?.length ?? 0) > 0;
    activity();
  }
  const handlers = {
    onTouchstart() { touching = true; activity(); },
    onTouchend: touchEnded,
    onTouchcancel: touchEnded,
  };
  return {
    enabledChanged(value: boolean) { enabled.value = value; if (!value) touching = false; },
    touching: () => touching,
    getTouchProps: () => enabled.value ? handlers : {},
    // 退后台时系统不一定补发 touchcancel。
    reset() { touching = false; },
  };
}

/** 自定义路由壳在导航动画结束或 Tab 稳定后通知调度器，不在过渡帧中切换。 */
export function watchBundleNavigation(
  snapshot: () => readonly [page: number | string, tab: number | string, transitioning: boolean],
  changed: () => void,
) {
  // 比较两次已落定的页面，取消返回手势、同页动画结束都不是新导航。
  let [lastPage, lastTab] = snapshot();
  return watch(snapshot, ([page, tab, moving]) => {
    if (moving || (page === lastPage && tab === lastTab)) return;
    lastPage = page;
    lastTab = tab;
    changed();
  }, { flush: 'post' });
}
