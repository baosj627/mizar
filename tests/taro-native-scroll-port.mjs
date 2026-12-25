/**
 * 旧组件/DOM 测试的显式原生命令派发端口，不代替原生 helper 专项。
 * Promise 完成只代表命令交给本地端口；绝不生成 scroll 坐标、抵达或动画结束回执。
 */
export function createTaroNativeScrollTestModule(record = () => {}) {
  return { createTaroNativeScroll(readId, configuration = {}) {
    let alive = true, shown = true;
    const id = () => typeof readId === 'function' ? readId() : readId;
    const cancelled = () => Object.assign(new Error('测试原生滚动端口已隐藏或卸载'), { code: 'CANCELLED' });
    const dispatch = (operation, options) => {
      if (!alive || !shown) return Promise.reject(cancelled());
      record({ operation, id: id(), options });
      return Promise.resolve();
    };
    return {
      onNativeReady: () => dispatch('ready', { enabled: configuration.enabled?.() ?? true }),
      scrollTo: options => dispatch('scrollTo', { ...options }),
      syncEnabled: enabled => dispatch('syncEnabled', { enabled }),
      cancelAxes: axes => { if (alive) record({ operation: 'cancelAxes', id: id(), axes: [...axes] }); },
      touchStart() { if (alive) record({ operation: 'touchStart', id: id() }); },
      hide() { shown = false; },
      show() { if (alive) shown = true; },
      dispose() { alive = false; shown = false; },
    };
  } };
}
