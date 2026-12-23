import { nextTick, onHide, onShow, onReady, onMounted, onUnmounted, shallowRef, watch, useOptionalPageContext, type ShallowRef } from '@mizar/vue';
import { bindTaroScrollSnapshot } from '../primitives/taro-scroll-snapshot.ts';
import { createTaroNativeScroll } from '../primitives/taro-native-scroll.ts';
import { MizarError } from '@mizar/core';

type Attributes = Record<string, any>;
type Axis = 'top' | 'left';
type Destination = { target: number; animated: boolean; dispatched: boolean; external: boolean };
type CommandCallbacks = { success?(): void; fail?(error: unknown): void };
const axes: Axis[] = ['top', 'left'];
function offset(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, number) : undefined;
}
function attribute(attrs: Attributes, axis: Axis) {
  const key = 'scroll-' + axis;
  return Object.prototype.hasOwnProperty.call(attrs, key) ? attrs[key] : attrs[axis === 'top' ? 'scrollTop' : 'scrollLeft'];
}
function sameOffset(a: number | undefined, b: number) {
  // Native scroll receipts can differ by subpixel rounding after an echo.
  return a !== undefined && Math.abs(a - b) < 0.5;
}
function call(listener: unknown, event: unknown): void {
  if (Array.isArray(listener)) for (const item of listener) call(item, event);
  else if (typeof listener === 'function') listener(event);
}

/** 微信专用的兼容滚动桥。原生移动只作非响应式观察，不重绘滚动内容。
 * 仅在祖先重新序列化或显式清除位置时保位，普通后代更新不回写位置。
 * 程序滚动目标保持所有权，直到到达目标、收到结束回执或被真实触摸中断。 */
export function useTaroCompatScroll(element: ShallowRef<any>, read: () => Attributes) {
  const patch = shallowRef<Attributes>({});
  const observed: Partial<Record<Axis, number>> = {};
  const destinations: Partial<Record<Axis, Destination>> = {};
  const external: Partial<Record<Axis, unknown>> = {};
  const rendered: Partial<Record<Axis, unknown>> = {};
  let initialized = false, alive = true;
  let mounted = false, pageReady = useOptionalPageContext()?.ready ?? true;
  let bound: unknown, stopSnapshot: (() => void) | undefined;
  let enabledOverride: boolean | undefined, syncedEnabled: boolean | undefined;
  const enabled = () => enabledOverride ?? ![false, 'false', 0].includes(read()['enable-scroll']);
  const native = createTaroNativeScroll(() => String(read().id ?? element.value?.id ?? ''), {
    enabled,
    applyScroll: value => {
      const next: Attributes = { ...patch.value, 'scroll-with-animation': value.animated === true };
      if (value.top !== undefined) next['scroll-top'] = value.top;
      if (value.left !== undefined) next['scroll-left'] = value.left;
      patch.value = next;
      return nextTick();
    },
    applyEnabled: value => {
      const attrs = read();
      const horizontal = attrs['scroll-orientation'] === 'horizontal' || attrs['scroll-x'] === true && attrs['scroll-y'] !== true;
      patch.value = { ...patch.value, [horizontal ? 'scroll-x' : 'scroll-y']: value };
      return nextTick();
    },
  });
  function unavailable(error: unknown) {
    if (alive && (error as { code?: unknown })?.code !== 'CANCELLED') call(read().onUnavailable, error);
  }
  function syncEnabled() {
    const value = enabled();
    if (value === syncedEnabled) return;
    syncedEnabled = value;
    void native.syncEnabled(value).catch(unavailable);
  }
  function setEnabled(value: boolean) { enabledOverride = value; syncEnabled(); }
  function dispatch(queued: Partial<Record<Axis, Destination>>, callbacks?: CommandCallbacks) {
    const deliveries: Promise<void>[] = [];
    for (const axis of axes) if (queued[axis] && destinations[axis] === queued[axis]) {
      const destination = queued[axis]!;
      // 每轴保留独立回执；底层合批派发。替换纵轴不能清除仍有效的横轴目标。
      deliveries.push(native.scrollTo({ [axis]: destination.target, animated: destination.animated }).then(() => {
        if (destinations[axis] === destination) destination.dispatched = true;
      }, error => {
        if (destinations[axis] === destination) delete destinations[axis];
        throw error;
      }));
    }
    if (!deliveries.length) {
      callbacks?.fail?.(new MizarError('CANCELLED', '滚动命令已被更新的命令或手势取消'));
      return;
    }
    void Promise.all(deliveries).then(() => {
      callbacks?.success?.();
    }, error => {
      if (callbacks?.fail) callbacks.fail(error); else unavailable(error);
    });
  }
  function syncExternal() {
    const attrs = read();
    const changed = axes.filter(axis => !initialized || !Object.is(external[axis], attribute(attrs, axis)));
    initialized = true;
    if (!changed.length) return;
    const next = { ...patch.value };
    for (const axis of changed) {
      external[axis] = attribute(attrs, axis);
      delete next['scroll-' + axis];
      delete destinations[axis];
      const target = offset(external[axis]);
      if (target !== undefined) {
        const destination = { target, animated: !!(attrs['scroll-with-animation'] ?? attrs.scrollWithAnimation), dispatched: false, external: true };
        destinations[axis] = destination;
        // Compare the last rendered prop, not a pending observation. A
        // same-tick controlled command equal to the old DOM prop must still
        // dispatch after the native position has moved elsewhere.
        const rearm = offset(rendered[axis]) === target && observed[axis] !== undefined && observed[axis] !== target;
        if (rearm) next['scroll-' + axis] = observed[axis];
        void nextTick(() => {
          if (!alive || destinations[axis] !== destination) return;
          dispatch({ [axis]: destination });
          if (rearm) { const released = { ...patch.value }; delete released['scroll-' + axis]; patch.value = released; }
        });
      } else if (observed[axis] !== undefined) {
        native.cancelAxes([axis]);
        // Releasing controlled ownership is not a request to reset to zero.
        // Preserve the observed native cache instead of removing this prop.
        next['scroll-' + axis] = observed[axis];
      } else {
        native.cancelAxes([axis]);
      }
    }
    // A new controlled offset must not inherit a previous imperative animation.
    if (!axes.some(axis => destinations[axis] && !destinations[axis]!.external)) delete next['scroll-with-animation'];
    if (Object.keys(next).length !== Object.keys(patch.value).length || Object.keys(next).some(key => !Object.is(next[key], patch.value[key]))) patch.value = next;
  }
  function snapshot(axis: Axis) {
    syncExternal();
    const destination = destinations[axis];
    return destination && (destination.external || destination.dispatched) ? destination.target : observed[axis];
  }
  function bind() {
    if (bound === element.value) return;
    stopSnapshot?.(); bound = element.value;
    stopSnapshot = bindTaroScrollSnapshot(bound, () => snapshot('top'), () => snapshot('left'), { syncNativeCache: true });
  }
  const stopRef = watch(element, bind, { flush: 'post' });
  function readyNative() { if (alive && mounted && pageReady) void native.onNativeReady().catch(unavailable); }
  onReady(() => { pageReady = true; readyNative(); });
  onMounted(() => { mounted = true; bind(); readyNative(); });
  onHide(() => { native.hide(); for (const axis of axes) delete destinations[axis]; });
  onShow(() => native.show());
  onUnmounted(() => { alive = false; native.dispose(); stopRef(); stopSnapshot?.(); });

  function finishAnimation() {
    if (!axes.some(axis => destinations[axis]?.animated)
        && patch.value['scroll-with-animation'] === true) patch.value = { ...patch.value, 'scroll-with-animation': false };
  }
  function observe(event: unknown, ended = false) {
    const detail = (event as { detail?: Attributes } | null)?.detail;
    for (const axis of axes) {
      const current = offset(detail?.[axis === 'top' ? 'scrollTop' : 'scrollLeft']);
      if (current === undefined) continue;
      observed[axis] = current;
      const destination = destinations[axis];
      // nextTick dispatch is not native completion. Even a nonanimated target
      // must survive delayed receipts until it arrives or a final event/touch.
      if (destination?.dispatched && (ended || sameOffset(current, destination.target))) delete destinations[axis];
    }
  }
  function scroll(event: unknown) {
    if (!alive) return;
    syncExternal();
    observe(event);
    finishAnimation();
    call(read().onScroll ?? read().bindscroll, event);
  }
  function touchStart(event: unknown) {
    if (!alive) return;
    syncExternal();
    native.touchStart();
    if (axes.some(axis => destinations[axis])) {
      const next: Attributes = { ...patch.value, 'scroll-with-animation': false };
      for (const axis of axes) {
        if (destinations[axis] && observed[axis] !== undefined) next['scroll-' + axis] = observed[axis];
        delete destinations[axis];
      }
      patch.value = next;
    }
    call(read().onTouchstart ?? read().onTouchStart ?? read().bindtouchstart, event);
  }
  function scrollEnd(event: unknown) {
    if (!alive) return;
    syncExternal();
    // scrollend can carry a newer final position than the throttled scroll
    // event. Missing/invalid axes do not fabricate zero or retire their owner.
    observe(event, true);
    finishAnimation();
    call(read().onScrollend ?? read().onScrollEnd ?? read().bindscrollend, event);
  }
  function scrollTo(params: Attributes, callbacks?: CommandCallbacks) {
    if (!alive) return false;
    syncExternal();
    const attrs = read(), horizontal = attrs['scroll-orientation'] === 'horizontal' || attrs['scroll-x'] === true && attrs['scroll-y'] !== true;
    const values: Partial<Record<Axis, unknown>> = { top: params.y ?? params.top, left: params.x ?? params.left };
    const primary = horizontal ? 'left' : 'top';
    if (params.offset !== undefined) values[primary] ??= params.offset;
    else if (values.top === undefined && values.left === undefined) values[primary] = 0;
    const next: Attributes = { ...patch.value };
    const queued: Partial<Record<Axis, Destination>> = {};
    for (const axis of axes) {
      const target = offset(values[axis]);
      if (target === undefined) continue;
      queued[axis] = { target, animated: !!(params.smooth ?? params.animated), dispatched: false, external: false };
      destinations[axis] = queued[axis];
      next['scroll-' + axis] = observed[axis] ?? offset(external[axis]) ?? offset(patch.value['scroll-' + axis]) ?? 0;
    }
    // Native exposes one animation flag for both axes. An existing animation
    // on the untouched axis takes precedence over this command's preference;
    // replacing that same animated axis is still allowed to stop/rearm it.
    next['scroll-with-animation'] = axes.some(axis => destinations[axis]?.animated && destinations[axis] !== queued[axis]);
    patch.value = next;
    void nextTick(() => {
      if (!alive) return;
      const request: Attributes = { ...patch.value };
      let dispatched = false;
      for (const axis of axes) {
        const destination = queued[axis];
        if (!destination || destinations[axis] !== destination) continue;
        request['scroll-' + axis] = destination.target; dispatched = true;
      }
      if (dispatched) {
        request['scroll-with-animation'] = axes.some(axis => destinations[axis]?.animated);
        patch.value = request;
        dispatch(queued, callbacks);
      } else {
        callbacks?.fail?.(new MizarError('CANCELLED', '滚动命令已被更新的命令或手势取消'));
      }
    });
    return true;
  }
  function attrs(input: Attributes) {
    syncExternal();
    syncEnabled();
    const output: Attributes = { ...input };
    // Use one native prop spelling, including when a render function supplies
    // camelCase attrs and an imperative request supplied kebab-case earlier.
    for (const [camel, native] of [['scrollTop', 'scroll-top'], ['scrollLeft', 'scroll-left'], ['scrollWithAnimation', 'scroll-with-animation']]) {
      if (!(native in output) && camel in output) output[native] = output[camel];
      delete output[camel];
    }
    // 标记在宿主生命周期内保持不变；模板不再把缺省位置反复传成原生归零命令。
    Object.assign(output, patch.value, { 'mizar-native-scroll': true, onScroll: scroll, onTouchstart: touchStart, onScrollend: scrollEnd });
    for (const axis of axes) rendered[axis] = output['scroll-' + axis];
    for (const key of ['bindscroll', 'bindtouchstart', 'bindscrollend', 'onTouchStart', 'onScrollEnd']) delete output[key];
    return output;
  }
  return { attrs, scrollTo, setEnabled };
}
