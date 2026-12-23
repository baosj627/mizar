import { createApp, h, nextTick, onMounted, ref } from 'vue-lynx';
import './native-gesture-registrations.ts';
import NativeStartup from './NativeStartup.vue';
import { createNativeStartupLifetime, loadNativeApplication } from './native-startup-lifetime.ts';
import { createNativeStartupPreview } from './native-startup-preview.ts';
import { registerLynxDestroyLifecycle } from './destroy-lifecycle.ts';
import type { LynxCardInjection } from './destroy-lifecycle.ts';

declare const lynx: {
  getJSModule?(name: string): { addListener(name: string, listener: () => void): void; removeListener?(name: string, listener: () => void): void };
  createSelectorQuery?(): { select(selector: string): { invoke(options: { method: string; params: object; success(value: unknown): void; fail(): void }): { exec(): void } } };
} | undefined;
declare const lynxCoreInject: LynxCardInjection | undefined;
declare const NativeModules: { MizarRuntime?: { invoke(action: string, payload: string, reply: (value: unknown) => void): void } } | undefined;

// 此入口只有确定性首屏。业务模块仅在后台 onMounted 中求值，IFR 不重复初始化插件。
const app = createApp({
  setup() {
    const error = ref('');
    onMounted(() => {
      const emitter = typeof lynx === 'undefined' ? undefined : lynx.getJSModule?.('GlobalEventEmitter');
      let timer: ReturnType<typeof setTimeout> | undefined;
      let releaseYield: (() => void) | undefined;
      let preview: ReturnType<typeof createNativeStartupPreview> | undefined;
      const owner = createNativeStartupLifetime({
        unmount: () => app.unmount(),
        error: message => { error.value = message; },
        detach: () => {
          emitter?.removeListener?.('MizarDestroy', owner.dispose);
          if (timer !== undefined) clearTimeout(timer); timer = undefined;
          releaseYield?.(); releaseYield = undefined; preview?.dispose();
        },
      });
      registerLynxDestroyLifecycle(typeof lynxCoreInject === 'undefined' ? undefined : lynxCoreInject, owner.dispose);
      emitter?.addListener('MizarDestroy', owner.dispose);
      preview = createNativeStartupPreview({
        active: () => !owner.disposed,
        query(success, fail) {
          const query = typeof lynx === 'undefined' ? undefined : lynx.createSelectorQuery?.();
          if (!query) { fail(); return; }
          query.select('#mizar-startup-preview').invoke({ method: 'boundingClientRect', params: {}, success, fail }).exec();
        },
        invoke(action, payload, reply) {
          if (typeof NativeModules !== 'undefined') NativeModules.MizarRuntime?.invoke(action, payload, reply);
        },
      });
      void loadNativeApplication(owner, async () => { await nextTick(); preview?.start(); }, () => new Promise<void>(resolve => {
        releaseYield = resolve;
        timer = setTimeout(() => { timer = undefined; releaseYield = undefined; resolve(); }, 0);
      }), () => import('@mizar/application-entry'));
    });
    return () => h(NativeStartup, { error: error.value });
  },
});
app.mount();
