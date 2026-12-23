import { nextTick, onMounted, onHide, onUnmounted, shallowRef, usePageContext } from '@mizar/vue';
import { queryUiRects } from '@mizar/ui-platform';
import { MizarError } from '../../core/src/errors.ts';
import { bindNavigationBar, bindPageBackground } from '../../core/src/navigation-bar-binding.ts';
import type { NavigationRenderPatch, NavigationRenderPort } from '../../core/src/navigation-bar.ts';
import { uiMeasureId, uiRect } from './use-ui-measurement.ts';

/** A patch is acknowledged by the same renderer node that displays it. */
export function useNavigationRenderer(kind: 'navbar' | 'background', enabled: boolean, explicitId?: string) {
  const state = shallowRef<NavigationRenderPatch>({}), id = explicitId ?? uiMeasureId(kind);
  if (!enabled) return { id, state };
  const retires = new Set<() => void>();
  let page: ReturnType<typeof usePageContext> | undefined; try { page = usePageContext(); } catch {}
  let alive = true, mounted = false, revision = 0, unbind: (() => void) | undefined;
  const active = () => alive && mounted && !!page?.visible && !page.unloaded;
  const retire = () => {
    revision++;
    if (state.value.loading) state.value = { ...state.value, loading: false };
    for (const listener of [...retires]) listener();
  };
  const port: NavigationRenderPort = {
    key: page?.key ?? '', active,
    onRetire(listener) { retires.add(listener); return () => retires.delete(listener); },
    async apply(patch, signal) {
      if (!active() || signal.cancelled) throw new MizarError('CANCELLED', 'Navigation surface is hidden or disposed');
      const version = ++revision, previous = state.value; state.value = { ...state.value, ...patch };
      try {
        await nextTick(); if (!active() || signal.cancelled || version !== revision) throw new MizarError('CANCELLED', 'Navigation surface is hidden or disposed');
        const boxes = await queryUiRects([id], signal, id); if (!active() || signal.cancelled || version !== revision) throw new MizarError('CANCELLED', 'Navigation surface is hidden or disposed');
        const rect = boxes.length === 1 ? uiRect(boxes[0]) : undefined;
        if (!rect || !(rect.width > 0 && rect.height > 0)) throw new MizarError('UNSUPPORTED', 'Navigation surface is not currently rendered');
      } catch (error) { if (alive && version === revision) state.value = previous; throw error; }
    },
  };
  function bind() {
    if (!page || !mounted || !alive) return;
    if (unbind && port.key === page.key) return;
    unbind?.(); unbind = undefined; port.key = page.key;
    try { unbind = kind === 'navbar' ? bindNavigationBar(port) : bindPageBackground(port); } catch { /* Unbound/ambiguous surfaces cannot claim SDK support. */ }
  }
  const stopLoad = page?.on('load', bind);
  onMounted(() => { mounted = true; bind(); });
  if (page) onHide(retire);
  onUnmounted(() => { alive = false; mounted = false; retire(); stopLoad?.(); unbind?.(); retires.clear(); });
  return { id, state };
}
