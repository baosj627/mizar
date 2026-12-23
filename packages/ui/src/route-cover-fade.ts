import { computed, nextTick, onScopeDispose, ref, watch } from '@mizar/vue';
import { FLUID_MOTION } from './motion-profile.ts';

export const ROUTE_COVER_FADE_MS = FLUID_MOTION.cover;

/** 只接受覆盖节点自己的 opacity 结束事件，忽略导航/子节点冒泡。 */
export function isOwnCoverOpacityEnd(event: unknown): boolean {
  type Target = { id?: unknown; uid?: unknown; uniqueId?: unknown };
  const value = event as { target?: Target; currentTarget?: Target; propertyName?: string;
    detail?: { propertyName?: string; property_name?: string; animation_type?: string; animation_name?: string } } | null;
  if (!value?.target || !value.currentTarget) return false;
  const target = value.target, current = value.currentTarget;
  if (target !== current) {
    if (typeof target.uid === 'number' && typeof current.uid === 'number') {
      if (target.uid !== current.uid) return false;
    } else if (typeof target.uniqueId === 'number' && typeof current.uniqueId === 'number') {
      if (target.uniqueId !== current.uniqueId) return false;
    } else if (!target.id || target.id !== current.id) return false;
  }
  const detail = value.detail, type = detail?.animation_type;
  const property = value.propertyName ?? detail?.propertyName ?? detail?.property_name
    ?? (type === 'transition-animation' ? detail?.animation_name : type?.startsWith('transition-') ? type.slice(11) : undefined);
  return property === 'opacity';
}

/** waiting 由首屏 owner 在正文 native ACK 后撤销；这里只延长装饰层，不延长交互门禁。 */
export function useRouteCoverFade(waiting: () => boolean, active: () => boolean, animate: () => boolean) {
  const phase = ref<'cover' | 'fade' | 'done'>(waiting() ? 'cover' : 'done');
  let disposed = false, generation = 0, timer: ReturnType<typeof setTimeout> | undefined;
  let stop = () => {};
  const clear = () => { generation++; if (timer !== undefined) clearTimeout(timer); timer = undefined; };
  const finish = () => { clear(); phase.value = 'done'; stop(); };
  // 正文尚未提交时，退场也必须保留骨架。此时只订阅 waiting，避免快速折返时
  // 同步遍历路由栈、刷新动画偏好；交接时再读当前值，淡出期间继续响应撤销。
  stop = watch(() => waiting() ? 'cover' : active() && animate() ? 'fade' : 'done', next => {
    if (disposed || phase.value === 'done') return;
    if (next === 'done') { finish(); return; }
    if (next !== 'fade' || phase.value === 'fade') return;
    phase.value = 'fade';
    const token = ++generation;
    // 透明目标 ACK 和 transitionend 可能同时丢失，先给装饰层本身设回收上限。
    const recycle = () => { if (!disposed && token === generation && phase.value === 'fade') finish(); };
    timer = setTimeout(recycle, 1200);
    // 等待/后备都不阻挡正文触摸；正常自身 transitionend 会更早清理。
    // sync watcher 仍可能位于 Vue 外层响应批处理中，先让本轮渲染 job 入队。
    void Promise.resolve().then(() => nextTick()).then(() => {
      if (disposed || token !== generation || phase.value !== 'fade') return;
      clearTimeout(timer);
      timer = setTimeout(recycle, ROUTE_COVER_FADE_MS + 40);
    });
  }, { flush: 'sync' });
  if (phase.value === 'done') stop();
  onScopeDispose(() => { disposed = true; clear(); stop(); });
  return {
    present: computed(() => phase.value !== 'done'),
    fading: computed(() => phase.value === 'fade'),
    style: computed(() => ({ opacity: phase.value === 'fade' ? 0 : 1,
      pointerEvents: phase.value === 'cover' ? 'auto' : 'none', transitionProperty: 'opacity',
      transitionDuration: phase.value === 'fade' ? `${ROUTE_COVER_FADE_MS}ms` : '0ms', transitionTimingFunction: FLUID_MOTION.settle })),
    transitionEnd(event: unknown) { if (!disposed && phase.value === 'fade' && isOwnCoverOpacityEnd(event)) finish(); },
  };
}
