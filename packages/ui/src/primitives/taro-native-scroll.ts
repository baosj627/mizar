import Taro from '@tarojs/taro';
import { MizarError } from '../../../core/src/errors.ts';
import { captureTaroPageQueryOwner, type TaroPageQueryCapture } from './taro-scroll-query.ts';
// #ifdef MP-ALIPAY
import { createAlipayScroll } from './alipay-scroll.ts';
// #endif

type Axis = 'top' | 'left';
export interface TaroNativeScrollOptions { top?: number; left?: number; animated?: boolean }
export interface TaroNativeScrollConfiguration {
  enabled?(): boolean; onError?(error: MizarError): void;
  applyScroll?(options: TaroNativeScrollOptions): Promise<void>;
  applyEnabled?(enabled: boolean): Promise<void>;
}
type NativeScrollPacket = TaroNativeScrollOptions & { duration?: number };
type NativeScroll = { scrollEnabled: boolean; scrollTo(options: NativeScrollPacket): void };
type EnabledRequest = { target: boolean; timer?: ReturnType<typeof setTimeout>; resolve(): void; reject(error: MizarError): void };
type Request = {
  settled: boolean; axes: Set<Axis>; timer?: ReturnType<typeof setTimeout>;
  resolve(): void; reject(error: MizarError): void;
};
type Slot = { target: number; animated: boolean; request: Request };
const axes: readonly Axis[] = ['top', 'left'];
const cancelled = () => new MizarError('CANCELLED', '原页面滚动命令已取消');
const safeError = (error: unknown) => error instanceof MizarError ? error : new MizarError('SYSTEM_ERROR', '原生滚动命令执行失败', { cause: error });

/** 仅供开启 enhanced 的框架滚动节点使用；派发不代表已到达目标，不生成滚动回执。 */
export function createTaroNativeScroll(id: string | (() => string), configuration: TaroNativeScrollConfiguration = {}) {
  // #ifdef MP-ALIPAY
  if (Taro.getEnv?.() === 'ALIPAY') return createAlipayScroll(configuration);
  // #endif
  let capture: TaroPageQueryCapture | undefined, captureError: MizarError | undefined;
  try { capture = captureTaroPageQueryOwner(); } catch (error) { captureError = safeError(error); }
  let alive = true, shown = true, ready = false, generation = 0, scheduled = false;
  let native: NativeScroll | undefined, nativeId: string | undefined, ownedId: string | undefined;
  let querying: Promise<NativeScroll> | undefined, cancelQuery: (() => void) | undefined;
  let syncedEnabled: boolean | undefined, enabledPending: EnabledRequest | undefined;
  const pending: Partial<Record<Axis, Slot>> = {}, requests = new Set<Request>();
  const readId = () => typeof id === 'function' ? id() : id;
  function report(error: MizarError) {
    if (error.code !== 'CANCELLED') { try { configuration.onError?.(error); } catch { /* 诊断回调不能改变命令归属。 */ } }
  }
  function check() {
    if (!alive || !shown) throw cancelled();
    if (!capture) throw captureError ?? new MizarError('UNSUPPORTED', '当前页面没有可用的原生滚动上下文');
    capture.assertActive();
  }
  function cleanup(request: Request) {
    if (request.axes.size) return;
    if (request.timer !== undefined) clearTimeout(request.timer);
    request.timer = undefined; requests.delete(request);
  }
  function reject(request: Request, error: MizarError) {
    if (!request.settled) { request.settled = true; request.reject(error); }
    cleanup(request);
  }
  function remove(request: Request) {
    for (const axis of axes) if (pending[axis]?.request === request) delete pending[axis];
    request.axes.clear(); cleanup(request);
  }
  function finishEnabled(error?: MizarError) {
    const request = enabledPending; if (!request) return;
    enabledPending = undefined;
    if (request.timer !== undefined) clearTimeout(request.timer);
    error ? request.reject(error) : request.resolve();
  }
  function applyEnabled(node: NativeScroll) {
    check(); const version = generation, currentId = readId();
    const read = syncedEnabled === undefined ? configuration.enabled : undefined;
    if (read !== undefined && typeof read !== 'function') throw new MizarError('INVALID_ARGUMENT', '滚动开关配置必须返回布尔值');
    const value = syncedEnabled ?? (read ? read() : true);
    if (typeof value !== 'boolean') throw new MizarError('INVALID_ARGUMENT', '滚动开关必须是布尔值');
    // 属性配置回调也可能同步卸载/换页；写原生属性前再次核对原 owner。
    check(); if (version !== generation || readId() !== currentId || native !== node || nativeId !== currentId) throw cancelled();
    node.scrollEnabled = value;
    check(); if (version !== generation || readId() !== currentId || native !== node) throw cancelled();
    if (enabledPending?.target === value) finishEnabled();
  }
  function cancelPending() {
    generation++;
    cancelQuery?.(); cancelQuery = undefined; querying = undefined;
    for (const request of [...requests]) { remove(request); reject(request, cancelled()); }
    finishEnabled(cancelled());
  }
  function alignId(currentId: string) {
    if (ownedId !== undefined && ownedId !== currentId) { cancelPending(); native = undefined; }
    ownedId = currentId;
  }
  function acquire(): Promise<NativeScroll> {
    let currentId: string;
    try {
      check(); currentId = readId();
      if (typeof currentId !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,95}$/.test(currentId)) throw new MizarError('INVALID_ARGUMENT', '必须指定当前页面的有效滚动节点 ID');
    } catch (error) { const failure = safeError(error); finishEnabled(failure); report(failure); return Promise.reject(failure); }
    alignId(currentId);
    if (native && nativeId === currentId) {
      try { applyEnabled(native); return Promise.resolve(native); }
      catch (error) { const failure = safeError(error); finishEnabled(failure); report(failure); return Promise.reject(failure); }
    }
    if (querying && nativeId === currentId) return querying;
    cancelQuery?.(); native = undefined; nativeId = currentId;
    const version = generation;
    const work = new Promise<NativeScroll>((resolve, rejectQuery) => {
      let settled = false;
      const finish = (error?: unknown, value?: NativeScroll) => {
        if (settled) return; settled = true; clearTimeout(timer);
        if (cancelQuery === cancel) cancelQuery = undefined;
        error ? rejectQuery(safeError(error)) : resolve(value!);
      };
      const cancel = () => finish(cancelled());
      const timer = setTimeout(() => finish(new MizarError('TIMEOUT', '查询原生滚动上下文超时')), 1500);
      cancelQuery = cancel;
      try {
        if (typeof Taro.createSelectorQuery !== 'function' || typeof Taro.nextTick !== 'function') throw new MizarError('UNSUPPORTED', '当前环境不支持原生滚动上下文');
        void Promise.resolve(Taro.nextTick(() => {
          if (settled) return;
          try {
            check(); if (version !== generation || readId() !== currentId) throw cancelled();
            const query = Taro.createSelectorQuery().in(capture!.page);
            const ref = query.select(capture!.selector(currentId));
            if (typeof ref.node !== 'function') throw new MizarError('UNSUPPORTED', '当前环境不支持增强滚动节点');
            ref.node().exec(values => {
              if (settled) return;
              try {
                check(); if (version !== generation || readId() !== currentId) throw cancelled();
                const node = values?.[0]?.node as NativeScroll | undefined;
                if (!node || typeof node.scrollTo !== 'function') throw new MizarError('UNSUPPORTED', '增强滚动上下文暂不可用');
                native = node;
                try { applyEnabled(node); } catch (error) { native = undefined; throw error; }
                finish(undefined, node);
              } catch (error) { finish(error); }
            });
          } catch (error) { finish(error); }
        })).catch(error => finish(error));
      } catch (error) { finish(error); }
    });
    querying = work;
    void work.then(() => { if (querying === work) querying = undefined; }, error => {
      if (querying === work) querying = undefined;
      const failure = safeError(error); if (version === generation) finishEnabled(failure); report(failure);
    });
    return work;
  }
  function failPending(error: unknown) {
    const failure = safeError(error);
    for (const request of [...requests]) { remove(request); reject(request, failure); }
  }
  function schedule() {
    if (scheduled || !ready || !axes.some(axis => pending[axis])) return;
    scheduled = true; const version = generation, dispatchId = ownedId;
    void Promise.resolve().then(async () => {
      try {
        const node = await acquire(); check();
        if (version !== generation || readId() !== dispatchId || nativeId !== dispatchId || native !== node) throw cancelled();
        const packet: NativeScrollPacket = {}, dispatched = new Set<Request>();
        for (const axis of axes) {
          const slot = pending[axis]; if (!slot) continue;
          packet[axis] = slot.target; packet.animated ||= slot.animated;
          dispatched.add(slot.request); delete pending[axis]; slot.request.axes.delete(axis);
        }
        if (!dispatched.size) return;
        packet.animated ??= false;
        // 微信增强滚动需明确动画时长；只补私有派发参数，不扩展公共输入契约。
        if (packet.animated) packet.duration = 300;
        try {
          // ScrollViewContext 返回 void；这里只确认方法已派发，不读取或伪造目标坐标。
          applyEnabled(node);
          node.scrollTo(packet);
          for (const request of dispatched) {
            if (!request.settled) { request.settled = true; request.resolve(); }
            cleanup(request);
          }
        } catch (error) {
          const failure = safeError(error); report(failure);
          for (const request of dispatched) reject(request, failure);
        }
      } catch (error) { if (version === generation) failPending(error); }
      finally { scheduled = false; schedule(); }
    });
  }
  function scrollTo(input: TaroNativeScrollOptions): Promise<void> {
    try {
      if (!alive || !shown) throw cancelled();
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new MizarError('INVALID_ARGUMENT', '请提供有效的滚动坐标');
      const fields = Object.getOwnPropertyDescriptors(input);
      if (Reflect.ownKeys(fields).some(key => typeof key !== 'string' || !['top', 'left', 'animated'].includes(key) || !Object.prototype.hasOwnProperty.call(fields[key], 'value'))) throw new MizarError('INVALID_ARGUMENT', '滚动参数只允许坐标和动画开关');
      const values: Partial<Record<Axis, number>> = {};
      for (const axis of axes) {
        const value = fields[axis]?.value;
        if (value === undefined) continue;
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new MizarError('INVALID_ARGUMENT', '滚动坐标必须是有限的非负数');
        values[axis] = value;
      }
      const animated = fields.animated?.value;
      if (!axes.some(axis => values[axis] !== undefined) || animated !== undefined && typeof animated !== 'boolean') throw new MizarError('INVALID_ARGUMENT', '请提供有效坐标，动画开关必须是布尔值');
      // ready 前可排队，但已离开的原 page 不能把队列借给当前目的页。
      if (ready) check();
      const commandId = readId();
      if (typeof commandId !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,95}$/.test(commandId)) throw new MizarError('INVALID_ARGUMENT', '必须指定当前页面的有效滚动节点 ID');
      alignId(commandId);
      return new Promise<void>((resolve, rejectPromise) => {
        const request: Request = { settled: false, axes: new Set(), resolve, reject: rejectPromise };
        requests.add(request);
        for (const axis of axes) {
          const target = values[axis]; if (target === undefined) continue;
          const previous = pending[axis];
          if (previous) { previous.request.axes.delete(axis); reject(previous.request, cancelled()); }
          request.axes.add(axis); pending[axis] = { target, animated: animated === true, request };
        }
        request.timer = setTimeout(() => {
          const error = new MizarError('TIMEOUT', '滚动命令等待原生上下文超时');
          remove(request); if (!request.settled) report(error); reject(request, error);
        }, 1500);
        schedule();
      });
    } catch (error) { const failure = safeError(error); report(failure); return Promise.reject(failure); }
  }
  function syncEnabled(enabled: boolean): Promise<void> {
    try {
      if (typeof enabled !== 'boolean') throw new MizarError('INVALID_ARGUMENT', '滚动开关必须是布尔值');
      if (!alive || !shown) throw cancelled();
      if (ready) check();
      const commandId = readId();
      if (typeof commandId !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,95}$/.test(commandId)) throw new MizarError('INVALID_ARGUMENT', '必须指定当前页面的有效滚动节点 ID');
      alignId(commandId);
      finishEnabled(cancelled()); syncedEnabled = enabled;
      return new Promise<void>((resolve, rejectEnabled) => {
        const request: EnabledRequest = { target: enabled, resolve, reject: rejectEnabled };
        enabledPending = request;
        request.timer = setTimeout(() => {
          if (enabledPending !== request) return;
          const error = new MizarError('TIMEOUT', '滚动开关等待原生上下文超时');
          finishEnabled(error); report(error);
        }, 1500);
        if (ready) void acquire().catch(error => {
          if (enabledPending === request) finishEnabled(safeError(error));
        });
      });
    } catch (error) { const failure = safeError(error); report(failure); return Promise.reject(failure); }
  }
  return {
    scrollTo,
    syncEnabled,
    async onNativeReady() {
      ready = true; const version = generation;
      try {
        const node = await acquire(); check();
        if (version !== generation || readId() !== nativeId || native !== node) throw cancelled();
        schedule();
      }
      catch (error) { if (version === generation) failPending(error); throw error; }
    },
    // 释放受控属性不是滚到零；只撤销尚未派发的对应轴，保留另一轴及其查询。
    cancelAxes(values: readonly Axis[]) {
      for (const axis of values) {
        if (axis !== 'top' && axis !== 'left') continue;
        const slot = pending[axis]; if (!slot) continue;
        delete pending[axis]; slot.request.axes.delete(axis); reject(slot.request, cancelled());
      }
    },
    touchStart() { cancelPending(); },
    hide() { shown = false; cancelPending(); native = undefined; },
    show() { if (alive) shown = true; },
    dispose() { if (!alive) return; alive = false; shown = false; cancelPending(); native = undefined; },
  };
}
