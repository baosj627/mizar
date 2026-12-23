import type { NavigationAction } from '../../core/src/types.ts';
import type { PaneFrame, PaneLayout } from './pane-layout.ts';
import { FLUID_MOTION } from './motion-profile.ts';

interface MotionSurfaceStyle { transform: string; opacity: number; borderRadius: string; transitionDuration: string; transitionTimingFunction: string; zIndex?: number }

/** Mizar's fluid-page tuning, not an undocumented vendor parameter set.
 * Leave enough visible travel before the settling tail; a very steep ease-out
 * makes a long nominal duration still look like an almost instant jump. */
export const ROUTE_MOTION = Object.freeze({
  push: FLUID_MOTION.push, pop: FLUID_MOTION.pop, fade: FLUID_MOTION.fade, cancel: FLUID_MOTION.cancel,
  easing: FLUID_MOTION.settle,
  parallax: .1, backScale: .965, frontScale: .985, radius: 18, shade: .09,
  // Seek most of the real pop while tracking; reserve its final edge for release.
  backPreviewTravel: .85, backSettleMin: 160,
});

/** 接收时间与原生发生时间分开：JS 忙时 start/end 可能在同一轮补送。 */
export interface RouteMotionClock {
  sequence: number;
  dispatchedAt: number;
  startedAt: number;
  nativeStarted: boolean;
  nativeStartedAt?: number;
}

export function createRouteMotionClock(sequence: number, now = Date.now()): RouteMotionClock {
  return { sequence, dispatchedAt: now, startedAt: now, nativeStarted: false };
}

function nativeTransitionTimestamp(event: unknown, receivedAt: number): number | undefined {
  const value = event as { timestamp?: unknown; detail?: { timestamp?: unknown } } | null;
  // Android Lynx 在 detail.timestamp 提供 System.currentTimeMillis()；标准事件也可放在顶层。
  // 缺失/异常/未来值不缩短保护期，退回原来的 JS 接收时钟。
  const timestamp = value?.detail?.timestamp ?? value?.timestamp;
  return typeof timestamp === 'number' && Number.isFinite(timestamp) && timestamp >= 0 && timestamp <= receivedAt
    ? timestamp : undefined;
}

/** 不接纳复用 listener 上上一轮的原生 start；调用方仍须校验序列、页所有者与属性。 */
export function acceptRouteMotionStart(clock: RouteMotionClock, event: unknown, now = Date.now()): RouteMotionClock | undefined {
  if (clock.nativeStarted) return undefined;
  const timestamp = nativeTransitionTimestamp(event, now);
  if (timestamp !== undefined && timestamp < clock.dispatchedAt) return undefined;
  return { ...clock, startedAt: now, nativeStarted: true, nativeStartedAt: timestamp };
}

export function hasRouteMotionElapsed(clock: RouteMotionClock, event: unknown, duration: number, android: boolean, now = Date.now()): boolean {
  if (android) {
    if (!clock.nativeStarted) return false;
    const timestamp = nativeTransitionTimestamp(event, now);
    if (timestamp !== undefined) {
      if (timestamp < clock.dispatchedAt) return false;
      if (clock.nativeStartedAt !== undefined) return timestamp - clock.nativeStartedAt >= duration - 24;
    }
  }
  // 旧基座无可信时间戳及其它平台保持既有保护，不因一个晚到 end 提前结束新动画。
  return now - clock.startedAt >= duration - 24;
}

export interface RouteBackPreview {
  gestureId: number;
  fromKey: string;
  toKey: string;
  progress: number;
  edge: 'left' | 'right';
  phase: 'tracking' | 'cancel';
  /** 触点位移除以窗口宽度，而非系统提供的预测百分比。 */
  direct?: boolean;
  navbar?: boolean;
  releaseSpeed?: number;
  frames: Record<string, PaneFrame>;
}

/** 每个手势独立采样。不把桥接补发的一批事件当作高速甩动，停住后速度自然清零。 */
export function createBackVelocity(progress: number, now = Date.now()) {
  let speed = 0;
  return {
    track(next: number, time = Date.now()) {
      const elapsed = time - now;
      if (elapsed >= 0 && elapsed < 8) return;
      // 只平滑松手速度，不平滑手指位置。停住或反向立即丢弃之前的惯性。
      const sample = elapsed >= 8 && elapsed <= 100 ? (next - progress) * 1000 / elapsed : 0;
      speed = sample * speed > 0 && elapsed <= 48 ? speed * .35 + sample * .65 : sample;
      now = time;
      progress = next;
    },
    read(time = Date.now()) {
      return time >= now && time - now <= 100 ? speed : 0;
    },
  };
}

function previewTravel(preview: RouteBackPreview) {
  if (preview.phase === 'cancel') return 0;
  const progress = Math.max(0, Math.min(1, Number.isFinite(preview.progress) ? preview.progress : 0));
  // 真实横移跟手，不对手指再打折；只保留最后一点页边，松手后才出栈。
  return preview.direct ? Math.min(.985, progress) : progress * ROUTE_MOTION.backPreviewTravel;
}

function frontPose(preview: RouteBackPreview) {
  const travel = previewTravel(preview);
  return { offset: (preview.frames[preview.fromKey]?.width ?? 0) * travel,
    scale: 1 - (1 - ROUTE_MOTION.frontScale) * travel };
}

export function backCancelDuration(preview: RouteBackPreview) {
  const progress = Number.isFinite(preview.progress) ? Math.min(1, Math.max(0, preview.progress)) : 0;
  return Math.round(120 + (ROUTE_MOTION.cancel - 120) * progress);
}

function surface(offset = 0, scale = 1, radius = 0, duration = 0, opacity = 1, zIndex?: number): MotionSurfaceStyle {
  return { transform: `translateX(${offset}px) scale(${scale})`, opacity, borderRadius: `${radius}px`, transitionDuration: `${duration}ms`, transitionTimingFunction: ROUTE_MOTION.easing, ...(zIndex === undefined ? {} : { zIndex }) };
}

/** Lynx 整体提交行内样式。与父壳完全相同的单位直接继承，避免每次改位移时
 * 重新下发整套 CSS 变量。分栏/宽屏单位有任一差异时保留完整的局部作用域。 */
export function inheritRouteUnits(style: Record<string, string | number>, parent?: Record<string, string>) {
  if (!parent || !style['--mz-r'] || style['--mz-r'] !== parent['--mz-r']
    || style['--mz-rf'] !== parent['--mz-rf'] || style['--mz-rpx-unit'] !== parent['--mz-rpx-unit']
    || style['--mz-rpx-full-unit'] !== parent['--mz-rpx-full-unit']) return style;
  const { '--mz-r': r, '--mz-rf': rf, '--mz-rpx-unit': unit, '--mz-rpx-full-unit': full, ...rest } = style;
  return rest;
}

/** Android 保留位移/缩放/曲线，避免每帧更新整个页面的圆角裁剪路径。 */
export function routeSurfaceCompositorStyle(style: MotionSurfaceStyle, android: boolean): MotionSurfaceStyle & { transitionProperty?: string } {
  return android ? { ...style, borderRadius: '0px', transitionProperty: 'transform, opacity' } : style;
}

/** 仅当壳保证从骨架到正文都完全不透明时，才省掉背后整页底色。
 * 手势、分栏、共享元素及多页打断仍走保守路径；不能仅凭页面可见就假设不透明。 */
export function canDropRouteUnderlay(android: boolean, opaqueContent: boolean, motion: RouteMotion | null | undefined) {
  return android && opaqueContent && !!motion?.translationOnly && !motion.sharedElement && !motion.pane
    && !motion.carryKeys.length && (motion.kind === 'push' || motion.kind === 'pop');
}

/** 只缓存明确允许的普通 View 页面，动画退场后立即释放纹理；不是独立 UI 线程。 */
export function routeSurfaceHardwareLayer(android: boolean, participating: boolean, allowed: boolean): boolean {
  return android && participating && allowed;
}

const blockingShield = { style: { visibility: 'visible', pointerEvents: 'auto' }, 'user-interaction-enabled': true } as const;
const idleShield = { style: { visibility: 'hidden', pointerEvents: 'none' }, 'user-interaction-enabled': false } as const;
/** Android 折返只交换拦截权，不在同一帧拆建两页的全屏触摸层。动画结束即释放。 */
export function routeInputShield(android: boolean, moving: boolean, preview: boolean, visible: boolean) {
  if (preview || (moving && !visible)) return blockingShield;
  return android && moving ? idleShield : undefined;
}

/** Presentation only: route/lifecycle commits never wait for a CSS event. */
export interface RouteMotion {
  /** Android、鸿蒙普通翻页只平移页面，避免逐帧缩放文字和整页圆角裁剪。 */
  translationOnly?: boolean;
  /** 两面都已在场的原路折返，不重新挂载或等待新的首帧。 */
  reversing?: boolean;
  releaseEasing?: string;
  /** Shared flights keep pages still unless a back gesture has already moved them. */
  sharedElement?: boolean;
  /** 前页松手时的实际平移和中心缩放，供共享元素接续同一帧。 */
  backPose?: { offset: number; scale: number };
  /** 系统没有返回手势编号时，仅在这次按钮拖动的退场内合并重复请求。 */
  fromNavbarDrag?: boolean;
  sequence: number;
  kind: 'push' | 'pop' | 'fade';
  phase: 'prepare' | 'run';
  duration: number;
  fromKey: string;
  toKey: string;
  pane: boolean;
  frames: Record<string, PaneFrame>;
  effectKeys: string[];
  /** Interrupted surfaces still visible beneath/above the latest pair. */
  carryKeys: string[];
  layers: Record<string, number>;
  /** Keep native transitions alive while preparing a replacement navigation. */
  continuingStyles?: Record<string, MotionSurfaceStyle>;
  continuingShades?: Record<string, number>;
}

/** 已提交的导航不等待测量；未接管或装饰层异常时沿用普通页面动效。 */
export function applySharedPresentation<T>(motion: RouteMotion, from: T, to: T,
  present?: (motion: RouteMotion, from: T, to: T) => boolean, preview?: RouteBackPreview | null): RouteMotion {
  if (preview) {
    const continued = continueRouteMotionFromBackPreview(motion, preview);
    if (continued === motion) return motion; // 非当前手势对应的退栈，不接管。
    motion = continued;
  }
  if (!present || motion.kind === 'fade') return motion;
  try {
    if (present(motion, from, to) === true)
      return { ...motion, sharedElement: true, duration: motion.kind === 'pop' ? Math.min(motion.duration, FLUID_MOTION.sharedOut) : FLUID_MOTION.sharedIn };
  } catch { /* A visual effect cannot roll back an already committed route. */ }
  return motion;
}

export function planRouteMotion(action: NavigationAction, fromKey: string, toKey: string, before: PaneLayout, after: PaneLayout, sequence: number, previous?: RouteMotion | null, platform?: string): RouteMotion | null {
  // Tab panels are cached children, not new pages. A tab-host return is also
  // deliberately immediate rather than sliding the whole main panel sideways.
  if (action === 'switchTab' || fromKey === toKey || !before.window || !after.window) return null;
  const from = before.frames[fromKey], to = after.frames[toKey];
  if (!from || !to || !(from.width > 0 && from.height > 0 && to.width > 0 && to.height > 0)) return null;
  const kind = action === 'navigateTo' ? 'push' : action === 'navigateBack' ? 'pop' : 'fade';
  const pane = before.dual || after.dual;
  // An unstarted, ordinary Android push still has the previous page at rest
  // and the new page completely off screen. Popping to those same poses would
  // retain both surfaces waiting for a transitionend that will never fire.
  if (platform === 'android' && !pane && kind === 'pop' && previous?.kind === 'push'
    && previous.phase === 'prepare' && !previous.pane && !previous.sharedElement
    && previous.fromKey === toKey && previous.toKey === fromKey
    && !previous.carryKeys.length && !previous.continuingStyles?.[fromKey] && !previous.continuingStyles?.[toKey]) return null;
  // A visible master never moves with its detail. Only the incoming/right
  // surface (or the retiring detail on pop) participates in a split layout.
  const effectKeys = pane ? [kind === 'pop' ? fromKey : toKey] : [fromKey, toKey];
  const frames = { ...after.frames };
  if (!after.visibleKeys.includes(fromKey)) frames[fromKey] = from;
  const continuingStyles: Record<string, MotionSurfaceStyle> = {}, continuingShades: Record<string, number> = {};
  const layers: Record<string, number> = {}, previousStyles: Record<string, MotionSurfaceStyle> = {};
  let carryKeys: string[] = [];
  if (previous && previous.pane === pane) {
    const previousKeys = [...new Set([...previous.effectKeys, ...(previous.carryKeys ?? [])])];
    for (const key of previousKeys) previousStyles[key] = routeMotionStyle(previous, key);
    const candidates = previousKeys.filter(key => !effectKeys.includes(key) && !after.visibleKeys.includes(key) && previous.frames[key])
      .sort((first, second) => (previousStyles[first].zIndex ?? 0) - (previousStyles[second].zIndex ?? 0));
    // Keep the bottom covering surface and the three nearest foreground layers.
    // An arbitrarily fast navigation chain must not retain an unbounded scene.
    carryKeys = candidates.length > 4 ? [candidates[0], ...candidates.slice(-3)] : candidates;
    for (const key of carryKeys) {
      frames[key] = previous.frames[key];
      continuingStyles[key] = previousStyles[key];
      continuingShades[key] = routeMotionShade(previous, key);
      layers[key] = previousStyles[key].zIndex ?? 0;
    }
    for (const key of effectKeys) {
      const old = previous.frames[key], next = frames[key];
      if (previousStyles[key] && old && next && old.left === next.left && old.top === next.top && old.width === next.width && old.height === next.height) {
        // Do not snap an in-flight surface back to a synthetic starting point.
        // Holding the last CSS target leaves its native animation running; the
        // run phase retargets from the actual presentation value, including back.
        continuingStyles[key] = previousStyles[key];
        continuingShades[key] = routeMotionShade(previous, key);
      }
    }
  }
  const previousLayers = Object.values(previousStyles).map(style => style.zIndex ?? 0);
  const maximum = Math.max(0, ...previousLayers), minimum = Math.min(0, ...previousLayers);
  layers[fromKey] = previousStyles[fromKey]?.zIndex ?? (kind === 'pop' ? maximum + 1 : maximum);
  layers[toKey] = kind === 'pop' ? previousStyles[toKey]?.zIndex ?? (previousLayers.length ? minimum - 1 : 0) : maximum + 1;
  const translationOnly = (platform === 'harmony' || platform === 'android') && !pane && kind !== 'fade';
  const reversing = !pane && kind === 'pop' && previous?.kind === 'push' && previous.phase === 'run'
    && !previous.sharedElement && previous.fromKey === toKey && previous.toKey === fromKey
    && !!continuingStyles[fromKey] && !!continuingStyles[toKey];
  return { sequence, kind, phase: 'prepare', duration: reversing ? FLUID_MOTION.reverse : ROUTE_MOTION[kind],
    ...(reversing ? { reversing: true } : {}),
    fromKey, toKey, pane, frames, effectKeys, carryKeys, layers, continuingStyles, continuingShades,
    ...(translationOnly ? { translationOnly: true } : {}) };
}

export function routeMotionStyle(motion: RouteMotion | null | undefined, key: string): MotionSurfaceStyle {
  if (motion?.carryKeys?.includes(key)) return { ...motion.continuingStyles![key], zIndex: motion.layers[key] };
  if (!motion || !motion.effectKeys.includes(key)) return surface();
  const entering = key === motion.toKey, running = motion.phase === 'run', width = motion.frames[key]?.width ?? 0;
  const zIndex = motion.layers[key];
  const continuing = !running && motion.continuingStyles?.[key];
  if (continuing) return { ...continuing, zIndex };
  let offset = 0, opacity = 1, scale = 1, radius = 0;
  if (motion.sharedElement && !motion.backPose) {
    const front = motion.kind === 'pop' ? !entering : entering;
    const hidden = front && (motion.kind === 'pop' ? running : !running);
    return surface(0, hidden ? .99 : 1, 0, running && front ? motion.duration : 0, hidden ? 0 : 1, zIndex);
  }
  if (motion.pane) {
    // Small local entrance instead of sweeping content across the other pane.
    offset = motion.kind === 'pop' ? running ? Math.min(48, width * .12) : 0 : running ? 0 : Math.min(32, width * .08);
    opacity = motion.kind === 'pop' ? running ? 0 : 1 : running ? 1 : 0;
  } else if (motion.kind === 'push') {
    offset = entering ? running ? 0 : width : running ? -width * ROUTE_MOTION.parallax : 0;
    scale = entering ? running ? 1 : ROUTE_MOTION.frontScale : running ? ROUTE_MOTION.backScale : 1;
    radius = (entering ? !running : running) ? ROUTE_MOTION.radius : 0;
  } else if (motion.kind === 'pop') {
    // 跟手返回不能先把页面拉回原点。主图交给飞图，剩余内容继续向右淡出。
    if (motion.sharedElement && !entering && running) opacity = 0;
    offset = entering ? running ? 0 : -width * ROUTE_MOTION.parallax : running ? width : 0;
    scale = entering ? running ? 1 : ROUTE_MOTION.backScale : running ? ROUTE_MOTION.frontScale : 1;
    radius = (entering ? !running : running) ? ROUTE_MOTION.radius : 0;
  } else opacity = entering ? running ? 1 : 0 : running ? 0 : 1;
  if (motion.translationOnly) return surface(offset, 1, 0, running ? motion.duration : 0, opacity, zIndex);
  const style = surface(offset, scale, radius, running ? motion.duration : 0, opacity, zIndex);
  if (running && motion.releaseEasing) style.transitionTimingFunction = motion.releaseEasing;
  return style;
}

export function routeMotionShade(motion: RouteMotion | null | undefined, key: string) {
  if (motion?.sharedElement && !motion.backPose) return 0;
  if (motion?.carryKeys?.includes(key)) return motion.continuingShades?.[key] ?? 0;
  if (!motion || motion.pane || motion.kind === 'fade') return 0;
  if (motion.phase === 'prepare' && motion.continuingShades?.[key] !== undefined) return motion.continuingShades[key];
  if (motion.kind === 'push' && key === motion.fromKey) return motion.phase === 'run' ? ROUTE_MOTION.shade : 0;
  if (motion.kind === 'pop' && key === motion.toKey) return motion.phase === 'run' ? 0 : ROUTE_MOTION.shade;
  return 0;
}

/** A preview never pretends that the previous page has become the live route.
 * Only its retained surface is revealed while the system owns the gesture. */
export function routeBackPreviewStyle(preview: RouteBackPreview, key: string): MotionSurfaceStyle {
  if (key !== preview.fromKey && key !== preview.toKey) return surface();
  const width = preview.frames[key]?.width ?? 0;
  const duration = preview.phase === 'cancel' ? backCancelDuration(preview) : 0;
  const travel = previewTravel(preview);
  if (key === preview.fromKey) {
    // Route direction comes from the stack, not the finger's starting edge:
    // pages enter from the right and return to the right for either system edge.
    const { offset, scale } = frontPose(preview);
    return surface(offset, scale, ROUTE_MOTION.radius * travel, duration, 1, 1);
  }
  return surface(-width * ROUTE_MOTION.parallax * (1 - travel), ROUTE_MOTION.backScale + (1 - ROUTE_MOTION.backScale) * travel, ROUTE_MOTION.radius * (1 - travel), duration, 1, 0);
}

export function routeBackPreviewShade(preview: RouteBackPreview, key: string): number {
  if (key !== preview.toKey) return 0;
  return ROUTE_MOTION.shade * (1 - previewTravel(preview));
}

/** Carry the actual gesture pose into the committed pop instead of restarting
 * a full entrance. The logical navigation still follows its ordinary guards. */
export function continueRouteMotionFromBackPreview(motion: RouteMotion, preview: RouteBackPreview): RouteMotion {
  if (motion.kind !== 'pop' || motion.pane || preview.phase !== 'tracking' || motion.fromKey !== preview.fromKey || motion.toKey !== preview.toKey) return motion;
  const remaining = 1 - previewTravel(preview);
  const speed = preview.releaseSpeed ?? 0;
  const fullTravelMs = speed > 0 && Number.isFinite(speed) ? Math.min(ROUTE_MOTION.pop, 1200 / speed) : ROUTE_MOTION.pop;
  const duration = Math.max(ROUTE_MOTION.backSettleMin, Math.round(fullTravelMs * remaining));
  const next: RouteMotion = { ...motion, duration, ...(remaining < 1 ? { backPose: frontPose(preview) } : {}),
    continuingStyles: { ...motion.continuingStyles }, continuingShades: { ...motion.continuingShades } };
  // 已开始的手势必须从当前比例和圆角连续收尾，不能在抬手时切换合成策略。
  if (next.translationOnly) delete next.translationOnly;
  // 首段斜率按松手速度和余程归一化；末端水平切线，单调收尾不越界。
  if (Number.isFinite(preview.releaseSpeed) && remaining > 0) {
    const slope = Math.max(0, speed) * (preview.direct ? 1 : ROUTE_MOTION.backPreviewTravel) * duration / (1000 * remaining);
    next.releaseEasing = `cubic-bezier(.26,${Math.min(.86, slope * .26).toFixed(3)},.38,1)`;
  }
  if (preview.navbar) next.fromNavbarDrag = true;
  for (const key of [preview.fromKey, preview.toKey]) {
    next.continuingStyles![key] = { ...routeBackPreviewStyle(preview, key), zIndex: motion.layers[key] };
    next.continuingShades![key] = routeBackPreviewShade(preview, key);
  }
  return next;
}

export function isOwnRouteTransition(event: unknown, kind: RouteMotion['kind']) {
  type Target = { id?: unknown; uid?: unknown; uniqueId?: unknown };
  const value = event as { target?: Target; currentTarget?: Target; propertyName?: string; detail?: { propertyName?: string; property_name?: string; animation_type?: string; animation_name?: string } } | null;
  if (!value) return false;
  if (value.target && value.currentTarget && value.target !== value.currentTarget) {
    // 与 vue-lynx 的 self 修饰符一致；原生序列化后同一节点可有两个对象。
    if (typeof value.target.uid === 'number' && typeof value.currentTarget.uid === 'number') {
      if (value.target.uid !== value.currentTarget.uid) return false;
    } else if (typeof value.target.uniqueId === 'number' && typeof value.currentTarget.uniqueId === 'number') {
      if (value.target.uniqueId !== value.currentTarget.uniqueId) return false;
    } else if (!value.target.id || value.target.id !== value.currentTarget.id) return false;
  }
  const nativeType = value.detail?.animation_type;
  const property = value.propertyName ?? value.detail?.propertyName ?? value.detail?.property_name
    // Lynx 4.2 新 animator 把属性放到 animation_name，不是后缀 "animation"。
    ?? (nativeType === 'transition-animation' ? value.detail?.animation_name ?? ''
      : nativeType?.startsWith('transition-') ? nativeType.slice('transition-'.length) : undefined);
  return property === undefined || property === (kind === 'fade' ? 'opacity' : 'transform');
}

/** 原生读系统设置；旧 Web 宿主仍使用原私有字段。不要执行外部 getter。 */
export function readRouteReducedMotion(info: unknown): boolean {
  if (!info || typeof info !== 'object') return false;
  const descriptor = Object.getOwnPropertyDescriptor(info, __MIZAR_TARGET__ === 'web' ? '__mizarRouteReducedMotion' : 'reducedMotion');
  return !!descriptor && 'value' in descriptor && descriptor.value === true;
}
