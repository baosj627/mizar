import { MizarError } from '../../../core/src/errors.ts';

type Coordinates = { top?: number; left?: number; animated?: boolean };
interface Binding {
  applyScroll?(value: Coordinates): Promise<void>;
  applyEnabled?(enabled: boolean): Promise<void>;
}
const cancelled = () => new MizarError('CANCELLED', '原页面滚动命令已取消');

/** 支付宝使用 scroll-view 属性派发，不查询微信专属的 enhanced 节点。
 * resolve 只表示属性已交给渲染器，实际位置仍由 scroll 事件确认。 */
export function createAlipayScroll(binding: Binding) {
  let alive = true, shown = true, ready = false, epoch = 0;
  const pending = new Map<'top' | 'left' | 'enabled', { run(): void; cancel(): void }>();
  function dispatch(key: 'top' | 'left' | 'enabled', run: () => Promise<void>): Promise<void> {
    if (!alive || !shown) return Promise.reject(cancelled());
    pending.get(key)?.cancel();
    const generation = epoch;
    return new Promise((resolve, reject) => {
      let settled = false, started = false;
      const finish = (error?: unknown) => {
        if (settled) return;
        settled = true; clearTimeout(timer); if (pending.get(key) === task) pending.delete(key);
        error ? reject(error) : resolve();
      };
      const task = {
        cancel() { finish(cancelled()); },
        run() {
          if (settled || started) return;
          if (!alive || !shown || generation !== epoch) return task.cancel();
          started = true;
          Promise.resolve().then(() => {
            if (settled || !alive || !shown || generation !== epoch) throw cancelled();
            return run();
          }).then(() => finish(!alive || !shown || generation !== epoch ? cancelled() : undefined), finish);
        },
      };
      const timer = setTimeout(() => finish(new MizarError('TIMEOUT', '滚动属性等待页面就绪超时')), 1500);
      pending.set(key, task);
      if (ready) task.run();
    });
  }
  function cancel() { epoch++; for (const task of [...pending.values()]) task.cancel(); }
  return {
    scrollTo(value: Coordinates) {
      if (!value || !['top', 'left'].some(axis => typeof value[axis as 'top'] === 'number')
          || Object.keys(value).some(key => !['top', 'left', 'animated'].includes(key))
          || [value.top, value.left].some(item => item !== undefined && (typeof item !== 'number' || !Number.isFinite(item) || item < 0))
          || value.animated !== undefined && typeof value.animated !== 'boolean') return Promise.reject(new MizarError('INVALID_ARGUMENT', '请提供有效的滚动坐标'));
      const snapshot = { ...value };
      const axes = (['top', 'left'] as const).filter(axis => snapshot[axis] !== undefined);
      return Promise.all(axes.map(axis => dispatch(axis, () => {
        if (!binding.applyScroll) throw new MizarError('UNSUPPORTED', '当前组件没有绑定支付宝滚动属性');
        return binding.applyScroll({ [axis]: snapshot[axis], ...(snapshot.animated === undefined ? {} : { animated: snapshot.animated }) });
      }))).then(() => undefined);
    },
    syncEnabled(enabled: boolean) {
      if (typeof enabled !== 'boolean') return Promise.reject(new MizarError('INVALID_ARGUMENT', '滚动开关必须是布尔值'));
      return dispatch('enabled', () => {
        if (!binding.applyEnabled) throw new MizarError('UNSUPPORTED', '当前组件没有绑定支付宝滚动开关');
        return binding.applyEnabled(enabled);
      });
    },
    async onNativeReady() {
      if (!alive || !shown) throw cancelled();
      ready = true;
      for (const task of [...pending.values()]) task.run();
    },
    cancelAxes(axes: readonly ('top' | 'left')[]) { for (const axis of axes) if (axis === 'top' || axis === 'left') pending.get(axis)?.cancel(); },
    touchStart: cancel,
    hide() { shown = false; cancel(); },
    show() { if (alive) shown = true; },
    dispose() { alive = false; shown = false; cancel(); },
  };
}
