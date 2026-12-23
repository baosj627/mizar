import type { Mizar } from '../../packages/core/src/index.ts';
import { createBundleUpdateSession, type BundleUpdateShell } from '../../packages/core/src/bundle-lifecycle.ts';
import type { ShellNavigation } from '../../packages/ui/src/navigation.ts';
import type { OverlayController } from '../../packages/ui/src/overlays.ts';
import { overlayBack } from '../../packages/ui/src/overlay-back.ts';

function defaultShell(navigation: ShellNavigation): BundleUpdateShell {
  return {
    restore: snapshot => navigation.restoreStack(snapshot.stack),
    routes() {
      if (!navigation.canApplyBundle()) return null;
      const { stack, current, renderEntries } = navigation.getSnapshot();
      return {
        // 暂存的 Dock 分支也不能含有不可打断的页面，但只恢复正在展示的栈。
        paths: renderEntries.map(entry => entry.path),
        idle: stack.length === 1 && current.path === navigation.routes[0]?.path,
      };
    },
    capture: () => ({ stack: navigation.getSnapshot().stack.map(({ url, pane }) => ({ url, pane })) }),
  };
}

/** 默认导航与自定义壳共用同一套宿主回执、恢复、前后台及安全切换策略。 */
export function createBundleLifecycle(options: {
  api: Mizar; overlays: OverlayController;
  appId: string; environment: string; deferRoutes: readonly string[];
  keyboardVisible(): boolean; warn(error: unknown): void;
  touching?(): boolean; pendingChanged?(pending: boolean): void; enabledChanged?(enabled: boolean): void;
} & ({ navigation: ShellNavigation } | { shell: BundleUpdateShell })) {
  const session = createBundleUpdateSession({
    ...options, shell: 'shell' in options ? options.shell : defaultShell(options.navigation),
    blocked: () => options.keyboardVisible() || !!options.touching?.() ||
      overlayBack.getSnapshot().active || Object.values(options.overlays.getSnapshot()).some(Boolean),
  });
  // 对话框可能比有限重试窗口停留更久。
  const stopOverlay = overlayBack.subscribe(state => { if (!state.active) session.activity(); });
  return { ...session, dispose() { stopOverlay(); session.dispose(); } };
}
