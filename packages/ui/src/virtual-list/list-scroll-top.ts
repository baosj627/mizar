export interface CompatListTopOptions {
  animated?: boolean;
  success?(value: unknown): void;
  fail?(error: unknown): void;
}

export interface CompatListTopCommand {
  method: string;
  params?: Record<string, unknown>;
  success?(value: any): void;
  fail?(error: unknown): void;
}

/** iOS 旧 collection 的首项布局不可达；取消、节点销毁和无效参数不能当作此错误重试。 */
function isNativeListBorderError(error: unknown): boolean {
  const value = error as { code?: unknown; message?: unknown; msg?: unknown; errMsg?: unknown; data?: unknown } | null;
  if (value && typeof value === 'object' && value.code !== undefined && value.code !== 4) return false;
  const messages = typeof error === 'string' ? [error] : [value?.message, value?.msg, value?.errMsg, value?.data];
  return messages.some(message => typeof message === 'string' && message.trim() === 'can not scroll when come to border');
}

/** 原生列表的首项对齐不等于偏移归零；动画完成后用真实偏移补齐顶部留白。 */
export function createCompatListTopController(
  owner: () => unknown,
  invoke: (command: CompatListTopCommand) => { exec(): void },
  native: () => boolean,
  clampsAtTop = false,
) {
  let alive = true, shown = true, revision = 0;
  let pending: CompatListTopOptions | undefined;
  let moving = false, onIdle: (() => void) | undefined;
  function nativeState(state: number) {
    if (state === 2 || state === 3) moving = true;
    if (state !== 1) return;
    moving = false;
    const finish = onIdle; onIdle = undefined; finish?.();
  }
  function cancel() {
    revision++;
    // 用户新手势或离开页面只是终止旧命令，不作为操作失败弹提示。
    pending = undefined;
    onIdle = undefined;
  }
  function scrollToTop(options: CompatListTopOptions = {}) {
    cancel();
    const target = owner(), token = revision;
    if (!alive || !shown || !target) {
      options.fail?.({ code: !alive || !shown ? 'CANCELLED' : 'UNSUPPORTED', message: '列表尚未处于可滚动状态' });
      return;
    }
    pending = options;
    const current = () => alive && shown && revision === token && owner() === target && pending === options;
    function complete(error?: unknown, value?: unknown, failed = error !== undefined) {
      if (!current()) return;
      pending = undefined;
      if (failed) options.fail?.(error); else options.success?.(value);
    }
    function run(method: string, params: Record<string, unknown> | undefined, success: (value: any) => void, recover?: (error: unknown) => boolean) {
      if (!current()) return;
      let settled = false;
      const fail = (error: unknown) => { if (!settled && current()) { settled = true; if (!recover?.(error)) complete(error, undefined, true); } };
      try { invoke({ method, params, success(value) { if (!settled && current()) { settled = true; success(value); } }, fail }).exec(); }
      catch (error) { fail(error); }
    }
    if (!native()) {
      run('scrollTo', { offset: 0, smooth: options.animated !== false }, value => complete(undefined, value));
      return;
    }
    const verifyCoast = options.animated === false && moving;
    const finishAtTop = (afterIdle = false) => {
      run('getScrollInfo', undefined, value => {
        const top = value?.scrollY;
        if (typeof top !== 'number' || !Number.isFinite(top)) {
          complete({ code: 'INVALID_STATE', message: '原生列表未返回有效滚动偏移' }); return;
        }
        if (afterIdle && (top === 0 || (clampsAtTop && top < 0))) { complete(undefined, value); return; }
        // UIKit 会钳制到 0，可覆盖读取与执行间的惯性及取整误差。
        // Android 同样报告 maxScrollOffset，但不会钳制：只能移动真实位移，否则整屏没有可见行。
        const max = value?.maxScrollOffset;
        const distance = clampsAtTop
          ? 1 + Math.max(0, top, options.animated === false && typeof max === 'number' && Number.isFinite(max) ? max : 0)
          : top;
        const settled = (result: unknown) => {
          // scrollBy 已执行并不等于 UIKit 的上一段惯性已停止。先立即回顶，
          // 同一段惯性结束后只校正一次；新手势、切锚点和销毁都取消这个收尾。
          if (!afterIdle && options.animated === false && moving) onIdle = () => finishAtTop(true);
          else if (!afterIdle && verifyCoast) finishAtTop(true); // idle 与异步回执交错也要验证。
          else complete(undefined, result);
        };
        if (distance === 0) settled(value);
        else run('scrollBy', { offset: -distance }, settled);
      });
    };
    // iOS 非动画首项定位的回执早于布局；直接按当前真实偏移归零，避免迟到布局再次吃掉 padding。
    if (options.animated === false) finishAtTop();
    else run('scrollToPosition', { position: 0, offset: 0, alignTo: 'top', smooth: true }, () => finishAtTop(), error => {
      if (!isNativeListBorderError(error)) return false;
      // 不重复索引动画；仅用原生真实偏移回顶一次，查询或滚动仍失败则照常上报。
      finishAtTop(); return true;
    });
  }
  return { scrollToTop, nativeState, cancel, hide() { shown = false; moving = false; cancel(); }, show() { shown = true; }, dispose() { alive = false; cancel(); } };
}
