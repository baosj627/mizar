import { createPinia } from 'pinia';
import type { Pinia } from 'pinia';

// 公开官方 Pinia API，不另造响应式实现，也不默认将整个状态树写入持久化存储。
export * from 'pinia';

/** 每个应用 JavaScript 运行域共享一份实例；服务可在组件挂载前显式传入。 */
export const applicationPinia = createPinia();

/** App/H5/微信入口共用；页面重建或切换不会销毁应用级状态。 */
export function installApplicationPinia(app: { use(plugin: Pinia): unknown }): void {
  app.use(applicationPinia);
}
