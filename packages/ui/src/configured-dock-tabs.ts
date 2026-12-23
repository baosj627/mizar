import { inject, onScopeDispose, provide, shallowRef, type InjectionKey } from '@mizar/vue';
import type { TabBarState } from '../../core/src/tab-host.ts';
import type { ShellEntry } from './navigation.ts';

/** 标准 App 壳：只在有右侧栏的窗口启用；专注页按逻辑路由精确匹配。 */
export interface DockNavigationConfig {
  persistentTabs?: boolean; focusRoutes?: readonly string[];
  /** 允许为宽横向内屏、已合盖的 Android 竖向外屏或鸿蒙竖向阔外屏补充应用右栏；优先宿主实测值。 */
  expandedFoldRail?: boolean;
  /** 无折叠姿态的阔直板竖屏可复用合盖外屏的右侧 Dock。 */
  widePhoneRail?: boolean;
  /** 仅改变已有右侧 Dock 的外观。开启后 iOS 在连续安全区合并，Android、鸿蒙上下分离，均保留选中高亮。 */
  integrated?: boolean;
}
interface DockTabHost {
  readonly key: string;
  state(): TabBarState;
  commit(value: string): void;
  unavailable(error: unknown): void;
}
const hostsKey: InjectionKey<(host: DockTabHost) => () => void> = Symbol('mizar.configured-dock-tabs');

/** 只从当前主栈寻找第一个真实 TabHost；隐藏分支、已卸载宿主及演示用受控 TabBar 都不能抢占。 */
export function provideConfiguredDockTabs(retire: (key: string) => void) {
  const hosts = shallowRef<readonly DockTabHost[]>([]);
  provide(hostsKey, host => {
    hosts.value = [...hosts.value, host];
    return () => { hosts.value = hosts.value.filter(item => item !== host); retire(host.key); };
  });
  return (stack: readonly ShellEntry[]) => {
    for (const page of stack) {
      const host = hosts.value.find(item => item.key === page.id && !page.context.unloaded);
      if (host) return host;
    }
  };
}
export function useConfiguredDockTabHost(host: DockTabHost) {
  const add = inject(hostsKey, undefined);
  if (add) onScopeDispose(add(host));
}
