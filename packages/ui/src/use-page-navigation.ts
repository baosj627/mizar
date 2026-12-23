import { onUnmounted, usePageContext } from '@mizar/vue';
import { mz } from '@mizar/core';
import type { NavigateToOptions, NavigationGuard, NavigationBackHandler, SwitchTabOptions } from '@mizar/core';
import type { OpenPageOptions } from '../../core/src/event-channel.ts';
import { normalizeOpenPageOptions } from '../../core/src/event-channel.ts';
import { useTabVisibility } from './tab-visibility.ts';

/** 绑定页面实例，异步处理后仍使用原来源，不能借用新页面的跳转权限。 */
export function usePageNavigation() {
  const page = usePageContext();
  const tab = useTabVisibility();
  const cleanups = new Set<() => void>();
  const scoped = (dispose: () => void) => {
    cleanups.add(dispose);
    return () => { cleanups.delete(dispose); dispose(); };
  };
  const stop = page.on('unload', () => { for (const cleanup of cleanups) cleanup(); cleanups.clear(); });
  onUnmounted(() => { stop(); for (const cleanup of cleanups) cleanup(); cleanups.clear(); });
  return {
    get key() { return page.key; },
    navigateTo: (options: NavigateToOptions) => mz.navigateTo({ ...options, sourceKey: page.key }),
    openPage: async (options: OpenPageOptions) => mz.openPage({ ...normalizeOpenPageOptions(options), sourceKey: page.key }),
    getOpenerEventChannel: () => mz.getOpenerEventChannel({ pageKey: page.key }),
    redirectTo: (options: NavigateToOptions) => mz.redirectTo({ ...options, sourceKey: page.key }),
    reLaunch: (options: NavigateToOptions) => mz.reLaunch({ ...options, sourceKey: page.key }),
    switchTab: (options: SwitchTabOptions) => mz.switchTab({ ...options, sourceKey: page.key }),
    navigateBack: (delta = 1) => mz.navigateBack({ delta, sourceKey: page.key }),
    beforeLeave: (guard: NavigationGuard) => scoped(mz.addLeaveGuard(tab ? context => tab.value ? guard(context) : undefined : guard, page.key)),
    interceptBack: (handler: NavigationBackHandler) => scoped(mz.addBackHandler(tab ? () => tab.value ? handler() : false : handler, page.key)),
  };
}
