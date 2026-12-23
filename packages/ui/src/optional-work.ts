import { computed, inject, onMounted, onScopeDispose, provide, ref } from '@mizar/vue';

const key = 'mizar.ui.private.optional-work';
type Release = () => Promise<void>;
type Subscribe = (notify: () => void) => Promise<Release>;
export function createOptionalWorkBudget(transitioning?: () => boolean) {
  const moving = new Map<object, string | undefined>(), scrolling = ref(false), pressure = ref(false);
  let disposed = false, recovery: ReturnType<typeof setTimeout> | undefined;
  const blocked = computed(() => scrolling.value || pressure.value);
  const movingPage = ref<string>();
  function scroll(owner: object, active: boolean, pageKey?: string) {
    if (disposed) return;
    if (active) moving.set(owner, pageKey); else moving.delete(owner);
    movingPage.value = moving.size === 1 ? moving.values().next().value : undefined;
    scrolling.value = moving.size !== 0;
  }
  function memoryWarning() {
    if (disposed) return;
    pressure.value = true;
    if (recovery !== undefined) clearTimeout(recovery);
    // 系统通常不发压力解除事件。只延后可丢弃的预建；绝不阻塞真实输入、请求或首屏。
    recovery = setTimeout(() => { recovery = undefined; pressure.value = false; }, 8000);
  }
  function dispose() {
    disposed = true;
    if (recovery !== undefined) clearTimeout(recovery);
    moving.clear(); movingPage.value = undefined; scrolling.value = false; pressure.value = false;
  }
  // 复用已有系统订阅。滚动也会阻止预建，但不能用滚动信号逐出已经挂载的内容。
  const underMemoryPressure = computed(() => pressure.value);
  const scrollBusy = computed(() => scrolling.value);
  // 保活页在返回动画开始时就收到 show。装饰动画避让滚动与转场，但不因内存告警连停八秒。
  const decorationBusy = computed(() => scrolling.value || transitioning?.() === true);
  // 只有另一页单独滚动时才允许静止栏临时合成；多指、未知来源、压力和卸载都不缓存。
  function canCacheCompanion(pageKey: string) {
    return !!pageKey && !!movingPage.value && movingPage.value !== pageKey && !pressure.value;
  }
  return { blocked, canCacheCompanion, scrollBusy, decorationBusy, underMemoryPressure, scroll, memoryWarning, dispose };
}
export function provideOptionalWorkBudget(subscribe: Subscribe, transitioning?: () => boolean) {
  const budget = createOptionalWorkBudget(transitioning);
  provide(key, budget);
  let disposed = false, release: Release | undefined;
  onMounted(() => {
    void subscribe(budget.memoryWarning).then(stop => {
      if (disposed) return stop();
      release = stop;
    }).catch(() => { /* 旧宿主不支持时滚动门禁仍有效。 */ });
  });
  onScopeDispose(() => { disposed = true; budget.dispose(); void release?.().catch(() => {}); });
  return budget;
}
export function useOptionalWorkBudget() { return inject<ReturnType<typeof createOptionalWorkBudget> | undefined>(key, undefined); }
