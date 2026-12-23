import { inject, onMounted, onHide, onUnmounted, provide, usePageContext, watch } from '@mizar/vue';
import type { ComputedRef, InjectionKey } from '@mizar/vue';
import { bindUiGeometryPage } from '../../core/src/ui-geometry-binding.ts';
import { bindWindowControlPage } from '../../core/src/window-control-binding.ts';
import type { NodeRect, UiGeometryPagePort } from '../../core/src/ui-geometry.ts';
import type { WindowInfo } from '@mizar/core';
import { usePaneFrame } from './pane-context.ts';
const key: InjectionKey<UiGeometryPagePort> = Symbol('mizar.ui.geometry-page');

/** Every query belongs to the real cached-page lifetime, not to a global selector. */
export function provideNodePage(info: ComputedRef<WindowInfo | null>, unavailable: (error: unknown) => void) {
  let page: ReturnType<typeof usePageContext>;
  try { page = usePageContext(); } catch { return undefined; }
  const pane = usePaneFrame(), listeners = new Set<() => void>(), retires = new Set<() => void>();
  let alive = true, mounted = false;
  const port: UiGeometryPagePort = {
    key: page.key, active: () => alive && mounted && page.visible && !page.unloaded,
    viewport(): NodeRect | null {
      const value = info.value; if (!value) return null;
      return { left: pane?.value?.left ?? 0, top: pane?.value?.top ?? 0, width: value.windowWidth, height: value.windowHeight };
    },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    onRetire(listener) { retires.add(listener); return () => retires.delete(listener); },
  };
  function retire() { for (const listener of [...retires]) listener(); }
  const publish = () => { if (port.active()) for (const listener of [...listeners]) listener(); };
  provide(key, port);
  let unbind: (() => void) | undefined;
  let unbindWindow: (() => void) | undefined;
  // Descendant onMounted runs before its parent. Bind the page shell now, but
  // do not permit measurements until the real parent mount is complete.
  try { unbind = bindUiGeometryPage(port); } catch (error) { unavailable(error); }
  try { unbindWindow = bindWindowControlPage(port); } catch (error) { unavailable(error); }
  watch([info, () => pane?.value], publish, { deep: true, flush: 'post' });
  onMounted(() => { mounted = true; publish(); });
  onHide(retire);
  onUnmounted(() => { alive = false; mounted = false; retire(); unbind?.(); unbindWindow?.(); listeners.clear(); retires.clear(); });
  return port;
}
export function useNodePage() { return inject(key, undefined); }
