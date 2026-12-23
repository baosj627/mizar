import { computed, nextTick, onUnmounted, readonly, ref, watch } from '@mizar/vue';
import type { Ref } from '@mizar/vue';

/**
 * With an opaque route placeholder, build the visual subtree only for the
 * first live result (including empty/error). The page and its request stay
 * mounted. Never wait for the cover itself to leave: it needs this paint's ACK.
 */
export function useCoveredRouteBody(covered: Readonly<Ref<boolean>>, pending: () => boolean, active: () => boolean) {
  return computed<boolean>(painted => painted === true || !covered.value || (active() && !pending()));
}

/** 首次内容挂载避开转场；已经挂载的页面始终保留自己的组件和状态。 */
export function useDeferredRouteContent(options: {
  blocked(): boolean;
  visible(): boolean;
  valid?(): boolean;
}): Readonly<Ref<boolean>> {
  const eligible = () => options.valid?.() !== false && options.visible() && !options.blocked();
  const mounted = ref(eligible());
  let alive = true, revision = 0, timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => { revision++; if (timer !== undefined) clearTimeout(timer); timer = undefined; };
  watch(() => [options.blocked(), options.visible(), options.valid?.() !== false] as const, () => {
    cancel();
    if (mounted.value || !eligible()) return;
    const current = revision;
    void nextTick().then(() => {
      if (!alive || current !== revision || !eligible()) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (alive && current === revision && eligible()) mounted.value = true;
      }, 16);
    });
  }, { immediate: true, flush: 'sync' });
  onUnmounted(() => { alive = false; cancel(); });
  return readonly(mounted);
}
