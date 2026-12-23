/** 仅保存手势小状态；网络、存储、业务状态和几何查询始终留在后台。 */
export interface NativeGesturePoint { x: number; y: number; id: number }
export interface NativeGestureConfig {
  kind: 'swipe' | 'slider'; value: number; width: number; left: number; inset: number;
  min: number; max: number; step: number;
}
export interface NativeGestureElement { setStyleProperty(name: string, value: string): void }
export interface NativeGestureState {
  sequence: number; ready: boolean; active: boolean; axis: string;
  start: NativeGesturePoint | null; point: NativeGesturePoint | null; ended: boolean;
  config: NativeGestureConfig | null; base: number; lastSentAt: number; lastSentValue: number;
}
export interface NativeGestureMessage { sequence: number; kind: 'changing' | 'cancel'; value?: number }
interface NativeTouchList { length: number; [key: number]: { pageX: number; pageY: number; identifier: number } }
interface NativeTouchEvent { touches?: NativeTouchList; changedTouches?: NativeTouchList }

export function nativeGesturePoint(event: unknown, ending = false): NativeGesturePoint | null {
  'main thread';
  const points = (event as NativeTouchEvent | null)?.[ending ? 'changedTouches' : 'touches'];
  if (!points || points.length !== 1) return null;
  const point = points[0];
  return point && Number.isFinite(point.pageX) && Number.isFinite(point.pageY) && Number.isFinite(point.identifier) ? { x: point.pageX, y: point.pageY, id: point.identifier } : null;
}

export function nativeGestureValue(config: NativeGestureConfig, x: number): number {
  'main thread';
  const raw = config.min + (x - config.left - config.inset) / (config.width - config.inset * 2) * (config.max - config.min);
  const clamped = Math.min(config.max, Math.max(config.min, raw));
  return Number(Math.min(config.max, Math.max(config.min, config.min + Math.round((clamped - config.min) / config.step) * config.step)).toFixed(10));
}

export function applyNativeGesture(config: NativeGestureConfig, value: number, first: NativeGestureElement | null, second: NativeGestureElement | null, dragging: boolean): boolean {
  'main thread';
  if (typeof first?.setStyleProperty !== 'function' || config.kind === 'slider' && typeof second?.setStyleProperty !== 'function') return false;
  try {
    if (config.kind === 'swipe') {
      first.setStyleProperty('transition-duration', dragging ? '0ms' : '180ms');
      first.setStyleProperty('transform', `translateX(${value}px)`);
    } else {
      const fraction = Math.max(0, Math.min(1, (value - config.min) / (config.max - config.min)));
      first.setStyleProperty('transform', `scaleX(${fraction})`);
      second!.setStyleProperty('transform', `translateX(${fraction * (config.width - config.inset * 2)}px)`);
    }
    return true;
  } catch { return false; }
}

export function startNativeGesture(state: NativeGestureState, event: unknown): void {
  'main thread';
  const point = nativeGesturePoint(event);
  state.start = state.point = point; state.ended = !point; state.axis = 'pending';
  // 每次按下都等待本次后台测量/配置，不拿上次手势的坐标尺寸驱动新手势。
  state.active = false;
  state.base = state.config?.value ?? 0; state.lastSentAt = 0; state.lastSentValue = state.base;
}

/** 回执前只观察触摸，不改变外观；真正的 touchstart 到达是能力握手的一部分。 */
export function prepareNativeGesture(state: NativeGestureState, config: NativeGestureConfig, start: NativeGesturePoint, sequence: number, first: NativeGestureElement | null, second: NativeGestureElement | null, probe: boolean): boolean {
  'main thread';
  if (sequence < state.sequence || state.ended || !state.start || state.start.id !== start.id || state.start.x !== start.x || state.start.y !== start.y) return false;
  if (!Number.isFinite(config.width) || config.width <= 0 || config.kind === 'slider' && (!(config.width > config.inset * 2) || !(config.max > config.min) || !(config.step > 0))) return false;
  if (typeof first?.setStyleProperty !== 'function' || config.kind === 'slider' && typeof second?.setStyleProperty !== 'function') return false;
  state.sequence = sequence;
  // 探测不接管样式，后台会先完成样式所有权交接，再发送正式启用命令。
  if (probe) return true;
  state.config = config; state.base = config.value; state.lastSentValue = config.value; state.ready = true; state.active = true;
  const point = state.point ?? start;
  const value = config.kind === 'swipe' ? Math.min(0, Math.max(-config.width, state.base + point.x - start.x)) : nativeGestureValue(config, point.x);
  if (!applyNativeGesture(config, value, first, second, true)) { state.ready = state.active = false; return false; }
  return true;
}

export function moveNativeGesture(state: NativeGestureState, event: unknown, first: NativeGestureElement | null, second: NativeGestureElement | null, now: number): NativeGestureMessage | null {
  'main thread';
  const point = nativeGesturePoint(event);
  if (!state.start || state.ended) return null;
  state.point = point;
  if (!point || point.id !== state.start.id) {
    const active = state.active; state.active = false; state.ended = true; state.axis = 'cancelled';
    if (state.config) applyNativeGesture(state.config, state.config.kind === 'slider' ? state.lastSentValue : state.config.value, first, second, false);
    if (!active) return null;
    return { sequence: state.sequence, kind: 'cancel' };
  }
  const dx = point.x - state.start.x, dy = point.y - state.start.y;
  if (state.axis === 'pending' && Math.max(Math.abs(dx), Math.abs(dy)) >= 6) state.axis = Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical';
  if (state.axis === 'vertical') {
    const active = state.active; state.active = false; state.ended = true;
    if (state.config) applyNativeGesture(state.config, state.config.kind === 'slider' ? state.lastSentValue : state.config.value, first, second, false);
    if (!active) return null;
    return { sequence: state.sequence, kind: 'cancel' };
  }
  if (!state.active || !state.config) return null;
  const config = state.config;
  if (state.axis !== 'horizontal') return null;
  const value = config.kind === 'swipe' ? Math.min(0, Math.max(-config.width, state.base + dx)) : nativeGestureValue(config, point.x);
  if (!applyNativeGesture(config, value, first, second, true)) {
    state.ready = state.active = false;
    return { sequence: state.sequence, kind: 'cancel' };
  }
  // 连续绘制不跨线程；slider 的业务 changing 最多每 50ms 一次，最终值由原 finish 精确提交。
  if (config.kind === 'slider' && value !== state.lastSentValue && now - state.lastSentAt >= 50) {
    state.lastSentAt = now; state.lastSentValue = value;
    return { sequence: state.sequence, kind: 'changing', value };
  }
  return null;
}

export function endNativeGesture(state: NativeGestureState): void {
  'main thread';
  state.active = false; state.ended = true;
}

/** 结束时只做一次方向确认；屏蔽握手晚回执以及先纵向、最后又横向的误提交。 */
export function completeNativeGesture(state: NativeGestureState, point: NativeGesturePoint | null, sequence: number): string {
  'main thread';
  if (sequence < state.sequence) return 'cancelled';
  state.sequence = sequence; state.active = false; state.ended = true;
  if (!point || !state.start || point.id !== state.start.id) return 'cancelled';
  return state.axis;
}

export function resetNativeGesture(state: NativeGestureState, config: NativeGestureConfig | null, sequence: number, first: NativeGestureElement | null, second: NativeGestureElement | null): boolean {
  'main thread';
  if (sequence < state.sequence) return false;
  state.sequence = sequence; state.active = false; state.ended = true; state.start = state.point = null;
  state.config = config;
  if (!config) {
    state.ready = false;
    // 交还后台前清掉快路径独占的 transform，避免旧位移叠加到回退样式上。
    try { first?.setStyleProperty?.('transform', 'none'); second?.setStyleProperty?.('transform', 'none'); } catch { /* 已卸载的节点无需恢复。 */ }
    return true;
  }
  const applied = applyNativeGesture(config, config.value, first, second, false);
  if (!applied) state.ready = false;
  return applied;
}
