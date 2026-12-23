import { nextTick, onHide, onUnmounted, ref } from '@mizar/vue';
import { runOnBackground, runOnMainThread, useMainThreadRef } from 'vue-lynx';
import { completeNativeGesture, endNativeGesture, moveNativeGesture, nativeGesturePoint, prepareNativeGesture, resetNativeGesture, startNativeGesture } from './native-gesture-worklet.ts';
import type { NativeGestureConfig, NativeGestureElement, NativeGestureMessage, NativeGesturePoint, NativeGestureState } from './native-gesture-worklet.ts';

/** App 的短小交互快路径。H5 不创建主线程引用、不探测、不接管现有事件。 */
export function useNativeGestureVisual(options: { changing?(value: number): void; cancel(): void }) {
  const native = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'lynx' && (typeof __MIZAR_APP_MAIN_THREAD_GESTURES__ === 'undefined' || __MIZAR_APP_MAIN_THREAD_GESTURES__);
  const first = native ? useMainThreadRef<NativeGestureElement | null>(null) : null;
  const second = native ? useMainThreadRef<NativeGestureElement | null>(null) : null;
  const state = native ? useMainThreadRef<NativeGestureState>({ sequence: 0, ready: false, active: false, axis: 'pending', start: null, point: null, ended: true, config: null, base: 0, lastSentAt: 0, lastSentValue: 0 }) : null;
  const owned = ref(false), active = ref(false);
  let alive = true, finishing = false, sequence = 0, current: NativeGestureConfig | null = null;
  function receive(raw: unknown) {
    const message = raw as NativeGestureMessage;
    if (!alive || !owned.value || message.sequence !== sequence) return;
    if (message.kind === 'cancel') options.cancel();
    else if (message.value !== undefined) options.changing?.(message.value);
  }
  function start(event: unknown) { 'main thread'; if (state) startNativeGesture(state.current, event); }
  function move(event: unknown) {
    'main thread';
    if (!state) return;
    const message = moveNativeGesture(state.current, event, first?.current ?? null, second?.current ?? null, Date.now());
    if (message) void runOnBackground(receive)(message);
  }
  function end() {
    'main thread';
    if (state) endNativeGesture(state.current);
  }
  const complete = runOnMainThread((...args: unknown[]) => {
    'main thread';
    const [event, epoch] = args as [unknown, number];
    return state ? completeNativeGesture(state.current, nativeGesturePoint(event, true), epoch) : 'cancelled';
  });
  const prepare = runOnMainThread((...args: unknown[]) => {
    'main thread';
    const [config, point, epoch, probe] = args as [NativeGestureConfig, NativeGesturePoint, number, boolean];
    return !!state && prepareNativeGesture(state.current, config, point, epoch, first?.current ?? null, second?.current ?? null, probe);
  });
  const reset = runOnMainThread((...args: unknown[]) => {
    'main thread';
    const [config, epoch] = args as [NativeGestureConfig | null, number];
    return !!state && resetNativeGesture(state.current, config, epoch, first?.current ?? null, second?.current ?? null);
  });
  async function begin(config: NativeGestureConfig, point: NativeGesturePoint) {
    if (!native || !alive) return;
    const epoch = ++sequence;
    finishing = false;
    current = config;
    try {
      if (!owned.value) {
        if (!await prepare(config, point, epoch, true) || !alive || sequence !== epoch) return;
        // Vue 只控制原布局，快路径独占专用 transform；先刷新布局，避免两端同时写同一属性。
        owned.value = true; active.value = true;
        await nextTick();
      } else active.value = true;
      if (!alive || sequence !== epoch) return;
      const next = config.kind === 'slider' && current ? { ...config, value: current.value } : config;
      const accepted = await prepare(next, point, epoch, false) === true;
      if (!alive || sequence !== epoch) return;
      active.value = accepted;
      if (!accepted) { owned.value = false; void reset(null, ++sequence).catch(() => {}); }
    } catch {
      if (alive && sequence === epoch) { active.value = owned.value = false; void reset(null, ++sequence).catch(() => {}); }
    }
  }
  function stop(config: NativeGestureConfig | null = current) {
    const epoch = ++sequence; active.value = false; finishing = false; current = config;
    if (!config) owned.value = false;
    if (native) void reset(owned.value ? config : null, epoch).then(ok => { if (alive && sequence === epoch && !ok) owned.value = false; }).catch(() => { if (alive && sequence === epoch) owned.value = false; });
  }
  function sync(config: NativeGestureConfig) { current = config; if (owned.value && !active.value && !finishing) stop(config); }
  function finish(event: unknown, done: (axis?: string) => void) {
    if (!owned.value) { done(); return; }
    const epoch = ++sequence; active.value = false; finishing = true;
    // 不把原生事件对象跨线程复制，只传最后一根触点的数值。
    const raw = event as { changedTouches?: ArrayLike<{ pageX: number; pageY: number; identifier: number }> };
    const point = raw?.changedTouches?.length === 1 ? raw.changedTouches[0] : undefined;
    const snapshot = { changedTouches: point ? [{ pageX: point.pageX, pageY: point.pageY, identifier: point.identifier }] : [] };
    void complete(snapshot, epoch).then(axis => {
      if (!alive || sequence !== epoch) return;
      if (axis === 'cancelled' || axis === 'vertical') options.cancel(); else done(typeof axis === 'string' ? axis : undefined);
    }).catch(() => { if (alive && sequence === epoch) options.cancel(); });
  }
  onHide(() => stop(null));
  onUnmounted(() => { alive = false; stop(null); });
  return { native, first, second, owned, active, start, move, end, begin, stop, sync, finish };
}
