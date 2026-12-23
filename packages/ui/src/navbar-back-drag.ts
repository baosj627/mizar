import { inject, onScopeDispose, provide, useOptionalPageContext, type InjectionKey } from '@mizar/vue';
import { withNavigationSource } from '@mizar/core';
import { gesturePoint, type GesturePoint } from './gesture.ts';
import type { RouteBackGestureEvent } from './navigation.ts';
import { createBackVelocity } from './route-motion.ts';

interface NavbarBackHost {
  platform(): string;
  width(pageKey: string): number;
  handle(event: RouteBackGestureEvent, commit: () => void): Promise<void>;
}
const hostKey: InjectionKey<NavbarBackHost> = Symbol('mizar.navbar-back');
let sequence = 0;
export function provideNavbarBackDrag(host: NavbarBackHost) { provide(hostKey, host); }

/** 只允许在返回按钮上起拖。系统边缘、正文横向滑动、抽屉和轮播不注册监听。 */
export function useNavbarBackDrag(enabled: () => boolean, back: () => void) {
  const provider = inject(hostKey, undefined);
  const context = provider && useOptionalPageContext();
  if (!provider || !context) return { touch: {}, tap: back };
  const host = provider, page = context;
  type Drag = { start: GesturePoint; width: number; id: number; progress: number; velocity: ReturnType<typeof createBackVelocity> };
  let drag: Drag | undefined, ignoreTapUntil = 0;
  const active = () => enabled() && page.visible && !page.unloaded;
  function send(current: Drag, phase: RouteBackGestureEvent['phase']) {
    const event: RouteBackGestureEvent = { gestureId: current.id, edge: 'left', pageKey: page.key,
      progress: current.progress, phase, navbar: true, direct: true };
    void host.handle(event, () => {
      if (active()) withNavigationSource(page.key, back);
    }).catch(() => { /* 路由守卫或所有权变化不重试。 */ });
  }
  function cancel() {
    const current = drag;
    drag = undefined;
    if (!current) return;
    ignoreTapUntil = Date.now() + 350;
    if (current.id) send(current, 'cancel');
  }
  function begin(event: unknown) {
    if (drag) { cancel(); return; }
    ignoreTapUntil = 0;
    if (!active() || !['android', 'harmony'].includes(host.platform())) return;
    const point = gesturePoint(event);
    if (!point || point.kind !== 'touch' || point.x < 18) return;
    const width = host.width(page.key);
    if (!Number.isFinite(width) || width <= 0) return;
    drag = { start: point, width, id: 0, progress: 0, velocity: createBackVelocity(0) };
  }
  function update(event: unknown, ending = false) {
    const current = drag;
    if (!current) return;
    const point = gesturePoint(event, current.start.id, ending);
    // 部分旧宿主没有 changedTouches，未起拖的点击仍由原生 tap 决定。
    if (ending && !current.id && !point) { drag = undefined; return; }
    if (!point || point.kind !== 'touch' || !active()) { cancel(); return; }
    const dx = point.x - current.start.x, dy = point.y - current.start.y;
    if (!current.id) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) {
        if (ending) drag = undefined;
        return;
      }
      if (ending || dx <= Math.abs(dy) * 1.25) { cancel(); return; }
      current.id = ++sequence;
      send(current, 'start');
    }
    const progress = Math.min(1, Math.max(0, dx / current.width));
    if (current.progress !== progress) {
      current.progress = progress;
      current.velocity.track(progress);
      send(current, 'progress');
    }
    if (!ending) return;
    drag = undefined;
    ignoreTapUntil = Date.now() + 350;
    // 与 iOS 一样，短快滑可以提交，最后反向收回或只轻移几像素则取消。
    const speed = current.velocity.read() * current.width;
    send(current, dx >= 16 && speed >= -120 && dx + Math.max(0, speed) * .2 >= current.width * .25 ? 'commit' : 'cancel');
  }
  const hide = page.on('hide', cancel);
  onScopeDispose(() => { cancel(); hide(); });
  return {
    touch: { onTouchstart: begin, onTouchmove: (event: unknown) => update(event),
      onTouchend: (event: unknown) => update(event, true), onTouchcancel: cancel },
    tap() { if (!drag && Date.now() >= ignoreTapUntil) back(); },
  };
}
