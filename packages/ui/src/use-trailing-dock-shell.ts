import { computed, provide, shallowRef, watch } from '@mizar/vue';
import { resolveWideBottomTabMetrics, wideBottomTabMetricsKey } from './tab-bar.ts';
import { mz, type WindowInfo } from '@mizar/core';
import { provideTrailingDockActions } from './trailing-dock-actions.ts';
import { provideDockTabs, provideDockTabPresentation, type PersistentDockTabs } from './trailing-dock-tabs.ts';
import { resolveTrailingDockLayout, resolveTrailingDockRegion, type TrailingDockLayout } from './trailing-dock-layout.ts';
import { overlayBack } from './overlay-back.ts';

/** 窗口是唯一的 Dock 所有者。弹窗不允许点穿，输入时把底部空间留给键盘。 */
export function useTrailingDockShell(window: () => WindowInfo | null, currentKey: () => string,
  options: (() => number) | { visiblePageKeys: () => readonly string[]; active?: () => boolean;
    /** 省略/undefined：默认页内迁移；返回模型：常驻主导航；null：专注模式。 */
    persistentTabs?: () => PersistentDockTabs | null | undefined }) {
  const overlay = shallowRef(false), keyboard = shallowRef(0), keyboardVisible = shallowRef(false);
  provide(wideBottomTabMetricsKey, computed(() => resolveWideBottomTabMetrics(window())));
  const capable = computed(() => !!resolveTrailingDockRegion(window()));
  watch(capable, (enabled, _, cleanup) => {
    if (!enabled) return;
    let alive = true, offKeyboard: (() => void) | undefined;
    const offOverlay = overlayBack.subscribe(state => { overlay.value = state.active; });
    void Promise.resolve().then(() => mz.onKeyboardHeightChange(info => {
      if (!alive) return;
      keyboardVisible.value = info.height > 0;
      keyboard.value = info.viewportResized ? 0 : info.height;
    })).then(off => { if (alive) offKeyboard = off; else off(); }).catch(() => {});
    cleanup(() => { alive = false; offKeyboard?.(); offOverlay(); overlay.value = false; keyboardVisible.value = false; keyboard.value = 0; });
  }, { immediate: true });
  const actions = provideTrailingDockActions(currentKey, (): boolean => !!layout.value);
  // The legacy count-only shell owns its own slot; it must not capture page TabBars.
  const tabs = typeof options === 'function' ? computed(() => undefined)
    : provideDockTabs(options.visiblePageKeys, (): boolean => !!layout.value || (keyboardVisible.value && !!resolveTrailingDockLayout(window(), {
      tabCount: tabCount(), actionCount: actions.candidateCount.value,
    })), () => !overlay.value && !keyboardVisible.value && (options.active?.() ?? true), currentKey, options.persistentTabs);
  const tabCount = typeof options === 'function' ? options : () => tabs.value?.state().items.length ?? 0;
  const measure = (info: WindowInfo | null): TrailingDockLayout | null => {
    return resolveTrailingDockLayout(info, { tabCount: keyboardVisible.value ? 0 : tabCount(),
      actionCount: actions.candidateCount.value, keyboardHeight: keyboard.value });
  };
  const layout = computed(() => measure(window()));
  if (typeof options !== 'function') provideDockTabPresentation(tabs, currentKey,
    () => !!layout.value && !overlay.value && !keyboardVisible.value && (options.active?.() ?? true));
  const invoke: typeof actions.invoke = action => {
    if (layout.value && !overlay.value) actions.invoke(action);
  };
  // 仅确定整窗被实色画布覆盖时，舞台才可以省去一次全屏填充。不推断透明色或插槽内容。
  function coversStage(contentRight: number | undefined, color: string | undefined) {
    const rail = layout.value?.railWidth ?? 0;
    return rail > 0 && rail < (window()?.windowWidth ?? 0) &&
      Number.isFinite(contentRight) && (contentRight ?? 0) > 0 && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color ?? '');
  }
  return { layout, measure, tabs, coversStage, candidateCount: actions.candidateCount, actions: actions.actions, invoke, overlay, keyboardVisible };
}
