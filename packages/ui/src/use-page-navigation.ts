import { onScopeDispose, usePageContext } from '@mizar/vue';
import { mz, MizarError } from '@mizar/core';
import type { NavigateToOptions, NavigationGuard, NavigationBackHandler, SwitchTabOptions } from '@mizar/core';
import type { OpenPageOptions } from '../../core/src/event-channel.ts';
import { normalizeOpenPageOptions } from '../../core/src/event-channel.ts';
import { useTabVisibility } from './tab-visibility.ts';

/** 绑定页面实例，异步处理后仍使用原来源，不能借用新页面的跳转权限。 */
export function usePageNavigation() {
  const page = usePageContext();
  const tab = useTabVisibility();
  // 保留标签和父页面共享 key，单凭宿主的 sourceKey 无法区分已隐藏的标签或已销毁的子组件。
  let disposed = false, hidden = false;
  const stopHide = page.on('hide', () => { hidden = true; });
  function sourceKey() {
    if (disposed || page.unloaded || (hidden && !page.visible) || (tab && !tab.value)) {
      throw new MizarError('CANCELLED', '发起跳转的页面已离开');
    }
    return page.key;
  }
  const cleanups = new Set<() => void>();
  const scoped = (dispose: () => void) => {
    cleanups.add(dispose);
    return () => { cleanups.delete(dispose); dispose(); };
  };
  const stop = page.on('unload', () => { for (const cleanup of cleanups) cleanup(); cleanups.clear(); });
  onScopeDispose(() => { disposed = true; stopHide(); stop(); for (const cleanup of cleanups) cleanup(); cleanups.clear(); });
  return {
    get key() { return page.key; },
    navigateTo: async (options: NavigateToOptions) => mz.navigateTo({ ...options, sourceKey: sourceKey() }),
    openPage: async (options: OpenPageOptions) => mz.openPage({ ...normalizeOpenPageOptions(options), sourceKey: sourceKey() }),
    getOpenerEventChannel: () => mz.getOpenerEventChannel({ pageKey: page.key }),
    redirectTo: async (options: NavigateToOptions) => mz.redirectTo({ ...options, sourceKey: sourceKey() }),
    reLaunch: async (options: NavigateToOptions) => mz.reLaunch({ ...options, sourceKey: sourceKey() }),
    switchTab: async (options: SwitchTabOptions) => mz.switchTab({ ...options, sourceKey: sourceKey() }),
    navigateBack: async (delta = 1) => mz.navigateBack({ delta, sourceKey: sourceKey() }),
    beforeLeave: (guard: NavigationGuard) => scoped(mz.addLeaveGuard(tab ? context => tab.value ? guard(context) : undefined : guard, page.key)),
    interceptBack: (handler: NavigationBackHandler) => scoped(mz.addBackHandler(tab ? () => tab.value ? handler() : false : handler, page.key)),
  };
}
