export interface NativeStartupApplication { mount(): unknown; unmount(): void }
export interface NativeStartupBridge {
  mount(app: NativeStartupApplication): void;
  fail(error: unknown): void;
  attachDestroy(dispose: () => void): () => void;
}

/** 首屏外壳和真实应用共用一个销毁所有者，不在接管时留下监听或异步复活。 */
export function createNativeStartupLifetime(options: {
  unmount(): void;
  error(message: string): void;
  detach(): void;
}) {
  let disposed = false, replaced = false;
  let applicationDestroy: (() => void) | undefined;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    options.detach();
    try { applicationDestroy?.(); }
    finally { if (!replaced) { replaced = true; options.unmount(); } }
  };
  const bridge: NativeStartupBridge = {
    mount(app) {
      if (disposed) return;
      // 先成功挂载新树再同轮移除外壳；挂载抛错时保留可见错误，不能先清成白屏。
      try { app.mount(); }
      catch (error) { try { app.unmount(); } catch { /* 保留原始挂载错误。 */ } throw error; }
      if (!replaced) { replaced = true; options.unmount(); }
      options.detach();
    },
    fail(_error) {
      if (!disposed && !replaced) options.error('应用准备失败，请重新打开');
    },
    attachDestroy(cleanup) {
      if (applicationDestroy && applicationDestroy !== cleanup) throw new Error('启动应用已绑定销毁所有者');
      applicationDestroy = cleanup;
      if (disposed) cleanup();
      return dispose;
    },
  };
  return { bridge, dispose, get disposed() { return disposed; } };
}

/** 等首屏提交并让出一次后台任务，再加载业务；销毁后不执行迟到的启动函数。 */
export async function loadNativeApplication(
  owner: ReturnType<typeof createNativeStartupLifetime>,
  ready: () => Promise<unknown>,
  yieldTask: () => Promise<unknown>,
  load: () => Promise<{ bootstrapApplication(bridge: NativeStartupBridge): void }>,
) {
  try {
    await ready();
    if (owner.disposed) return;
    await yieldTask();
    if (owner.disposed) return;
    const application = await load();
    if (!owner.disposed) application.bootstrapApplication(owner.bridge);
  } catch (error) { owner.bridge.fail(error); }
}
