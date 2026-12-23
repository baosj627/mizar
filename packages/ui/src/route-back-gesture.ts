import type { PaneLayout } from './pane-layout.ts';
import { backCancelDuration, createBackVelocity, type RouteBackPreview } from './route-motion.ts';

export interface RouteBackGestureEvent {
  gestureId: number; phase: 'start' | 'progress' | 'cancel' | 'commit'; progress: number; edge: 'left' | 'right'; pageKey?: string;
  /** 系统边缘和导航栏拖动独立编号。iOS 原生事件使用真实手指位移。 */
  navbar?: boolean;
  direct?: boolean;
}

/** 默认路由与自定义宿主只提供页面所有权、可见策略和布局，不另建手势状态。 */
export interface RouteBackGestureHost {
  currentKey(): string;
  canStart(): boolean;
  canPreview(): boolean;
  /** 页面转场过程中可先跟踪位移，转场结束后调用 refresh() 接续预览。 */
  ready(): boolean;
  layout(): { before: PaneLayout; after: PaneLayout; toKey: string } | null;
  /** 响应式预览引用跟随更新。非响应式 Shell 只需 changed()，提交/清理时随路由原子发布。 */
  publish?(preview: RouteBackPreview | null): void;
  changed?(): void;
  direct?(): boolean;
  disposed?(): boolean;
}

interface Tracking {
  id: number; fromKey: string; progress: number; edge: 'left' | 'right';
  committing: boolean; navbar: boolean; direct: boolean; blocked: boolean;
  velocity: ReturnType<typeof createBackVelocity>;
}

const clamp = (n: number) => Math.max(0, Math.min(1, n));

/** 每个路由宿主一个控制器。预览只复用已测量单栏，不执行返回守卫或改变页面生命周期。 */
export function createRouteBackGesture(host: RouteBackGestureHost) {
  let tracking: Tracking | null = null, preview: RouteBackPreview | null = null;
  let lastNative = 0, lastNavbar = 0, revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function publish(next: RouteBackPreview | null) {
    if (preview === next) return;
    preview = next;
    host.publish?.(next);
  }
  function stopTimer() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }
  /** 弹层或减少动画可以撤走视觉，但系统返回仍要交给原有管线；同一拖动不可复活。 */
  function suppress() {
    if (tracking) tracking.blocked = true;
    stopTimer();
    publish(null);
  }
  function reset() {
    revision++;
    tracking = null;
    suppress();
  }
  function settle() {
    tracking = null;
    stopTimer();
    if (!preview) { host.changed?.(); return; }
    const resting: RouteBackPreview = { ...preview, phase: 'cancel' };
    timer = setTimeout(() => {
      if (preview !== resting) return;
      // 只收尾视觉。异步离开守卫仍可能在等待，不能修改它捕获的手势代次。
      timer = undefined;
      publish(null);
      host.changed?.();
    }, backCancelDuration(resting) + 40);
    publish(resting);
    host.changed?.();
  }
  function cancel() {
    revision++;
    settle();
  }
  function refresh() {
    const drag = tracking;
    if (!drag || preview || drag.blocked || drag.committing || drag.fromKey !== host.currentKey()
        || !host.canPreview() || !host.ready()) return;
    const next = host.layout();
    if (!next || next.before.dual || next.after.dual) return;
    const from = next.before.frames[drag.fromKey], to = next.after.frames[next.toKey];
    if (!(from?.width > 0 && from.height > 0 && to?.width > 0 && to.height > 0)) return;
    publish({
      gestureId: drag.id, fromKey: drag.fromKey, toKey: next.toKey, progress: drag.progress,
      edge: drag.edge, direct: drag.direct, navbar: drag.navbar, phase: 'tracking',
      frames: { ...next.after.frames, [drag.fromKey]: from }
    });
  }
  async function handle(event: RouteBackGestureEvent, performBack: () => void | Promise<void>, options: { canPreview?: boolean } = {}) {
    if (host.disposed?.() || !Number.isSafeInteger(event.gestureId) || event.gestureId < 1 || !Number.isFinite(event.progress)
        || !['start', 'progress', 'cancel', 'commit'].includes(event.phase) || !['left', 'right'].includes(event.edge)
        || (event.pageKey !== undefined && event.pageKey !== host.currentKey())) return;
    if (event.phase === 'start') {
      if (event.navbar) {
        if (tracking || preview || !host.ready() || !host.canPreview() || event.gestureId <= lastNavbar) return;
        lastNavbar = event.gestureId;
      } else {
        if (event.gestureId <= lastNative) return;
        lastNative = event.gestureId;
      }
      reset();
      if (!host.canStart()) { host.changed?.(); return; }
      const progress = clamp(event.progress);
      tracking = { id: event.gestureId, fromKey: host.currentKey(), progress, edge: event.edge, committing: false,
        blocked: options.canPreview === false || !host.canPreview(), navbar: !!event.navbar,
        direct: !!event.navbar || !!event.direct || !!host.direct?.(), velocity: createBackVelocity(progress) };
      refresh();
      if (event.navbar && !preview) reset();
      else host.changed?.();
      return;
    }
    const drag = tracking;
    if (!drag || drag.id !== event.gestureId || drag.navbar !== !!event.navbar || drag.fromKey !== host.currentKey()) return;
    if (options.canPreview === false && !drag.blocked) { suppress(); host.changed?.(); }
    if (event.phase === 'cancel' || (drag.navbar && (!preview || !host.canPreview()))) { cancel(); return; }
    if (drag.committing) return;
    if (event.phase === 'progress') {
      drag.progress = clamp(event.progress);
      drag.velocity.track(drag.progress);
      const last = preview;
      if (!preview) refresh();
      else if (preview.progress !== drag.progress) publish({ ...preview, progress: drag.progress });
      if (last !== preview) host.changed?.();
      return;
    }
    drag.committing = true;
    if (preview) publish({ ...preview, releaseSpeed: drag.velocity.read() });
    // 异步守卫可能稍后才放行。没有真实出栈则回弹，且不得干扰已接手的新手势。
    try { await performBack(); }
    finally { if (tracking === drag) settle(); }
  }
  return {
    handle, reset, cancel, refresh, suppress,
    get preview() { return preview; },
    get active() { return !!tracking || !!preview; },
    get fromKey() { return tracking?.fromKey; },
    get committing() { return !!tracking?.committing; },
    get committedPreview() { return tracking?.committing ? preview : null; },
    get revision() { return revision; }
  };
}
