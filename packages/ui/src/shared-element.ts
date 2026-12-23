import { nextTick, onScopeDispose, shallowRef, watch } from '@mizar/vue';
import { queryUiRects } from '@mizar/ui-platform';
import { useLightMotion, useReducedMotion } from './motion-preference.ts';
import { useOptionalWorkBudget } from './optional-work.ts';
import { uiRect, type UiRect } from './use-ui-measurement.ts';

export type SharedElementRect = UiRect;
type Screen = { width: number; height: number };

export function visibleElement(rect: UiRect, screen: Screen) {
  const { left, top, width, height } = rect;
  if (![left, top, width, height].every(Number.isFinite) || width < 1 || height < 1) return false;
  const w = Math.min(left + width, screen.width) - Math.max(left, 0);
  const h = Math.min(top + height, screen.height) - Math.max(top, 0);
  return w > 0 && h > 0 && w * h >= width * height * .25;
}

// Keep layout constant for the whole flight. Only the compositor moves the image.
export function sharedElementTransform(from: UiRect, to: UiRect) {
  const x = from.left - to.left + (from.width - to.width) / 2;
  const y = from.top - to.top + (from.height - to.height) / 2;
  return 'translateX(' + x + 'px) translateY(' + y + 'px) scaleX(' + from.width / to.width + ') scaleY(' + from.height / to.height + ')';
}

/** One transient, noninteractive visual per host. The caller owns routing and content. */
export function useSharedElement<T>(screen: () => Screen) {
  const reduced = useReducedMotion(), light = useLightMotion(), budget = useOptionalWorkBudget();
  let disposed = false;
  const enabled = () => !disposed && !reduced.value && !light.value && !budget?.underMemoryPressure.value;
  const flight = shallowRef<{ key: number; content: T; style: Record<string, string | number> } | null>(null);
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let release: (() => void) | undefined;
  function stop() {
    ++generation;
    release = undefined;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    flight.value = null;
  }
  async function measure(id: string): Promise<UiRect | null> {
    if (!enabled() || !/^[a-zA-Z][\w-]*$/.test(id)) return null;
    const { width, height } = screen();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        queryUiRects([id]), new Promise<null>(resolve => { timeout = setTimeout(() => resolve(null), 100); })
      ]);
      if (!result || !enabled() || width !== screen().width || height !== screen().height) return null;
      const box = uiRect(result[0]);
      return visibleElement(box, { width, height }) ? box : null;
    } catch { return null; }
    finally { if (timeout !== undefined) clearTimeout(timeout); }
  }
  function play(from: UiRect, to: UiRect, content: T, duration = 250,
    back?: { pane: UiRect; offset: number; scale: number }, waitForTarget = false) {
    stop();
    if (!enabled() || !visibleElement(from, screen()) || !visibleElement(to, screen())) return false;
    // 可见性校验用布局帧。深滑时主图可能只剩一条边，仍应从松手位置飞回，而不是重置到页首。
    if (back) {
      const { pane, offset, scale } = back;
      const cx = pane.left + pane.width / 2, cy = pane.top + pane.height / 2;
      from = { left: cx + (from.left - cx) * scale + offset, top: cy + (from.top - cy) * scale,
        width: from.width * scale, height: from.height * scale };
    }
    const key = generation;
    let ready = !waitForTarget;
    let landed = false;
    const ms = Math.min(500, Math.max(100, duration));
    const style = { left: to.left + 'px', top: to.top + 'px', width: to.width + 'px', height: to.height + 'px',
      transformOrigin: 'center center', transform: sharedElementTransform(from, to), opacity: 1, transitionDuration: '0ms' };
    function update(values: Partial<typeof style>) {
      Object.assign(style, values);
      flight.value = { key, content, style: { ...style } };
    }
    function fade() {
      release = undefined;
      update({ opacity: 0, transitionDuration: '80ms' });
      timer = setTimeout(stop, 88);
    }
    if (waitForTarget) release = () => {
      ready = true;
      if (!landed) return;
      clearTimeout(timer);
      fade();
    };
    update({});
    // 首帧回执丢失不能让飞图永久遮住正文；后来到达的回执由 generation 拦截。
    timer = setTimeout(stop, 500);
    void nextTick().then(() => {
      if (key !== generation) return;
      clearTimeout(timer);
      // 手势已呈现松手位姿，首轮提交后即可接续；其余飞图仍给初始位置留一帧。
      timer = setTimeout(() => {
        update({ transform: sharedElementTransform(to, to), transitionDuration: ms + 'ms' });
        timer = setTimeout(() => {
          landed = true;
          // 原图已绘制，直接保留这一层，不再取一次缩略图。操作或首图就绪时立即交接；
          // 无 load 回执时也必须在自动轮播前回收。
          if (ready) fade();
          else timer = setTimeout(fade, 1500);
        }, ms);
      }, back ? 0 : 16);
    });
    return true;
  }
  watch([enabled, () => screen().width, () => screen().height], stop, { flush: 'sync' });
  onScopeDispose(() => { disposed = true; stop(); });
  function targetReady(key: number) { if (key === generation) release?.(); }
  return { enabled, measure, play, stop, flight, targetReady };
}
