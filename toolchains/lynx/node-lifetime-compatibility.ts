import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RsbuildPlugin } from '@lynx-js/rspeedy';

const runtimeRequire = createRequire(import.meta.url);
const loader = fileURLToPath(new URL('./node-lifetime-compatibility-loader.cjs', import.meta.url));
const target = resolve(dirname(runtimeRequire.resolve('vue-lynx')), 'node-ops.js');
const { validateInstalled } = runtimeRequire(loader) as { validateInstalled(path: string): string };

/** 补齐 Vue-Lynx 的事件解绑及 bind/catch 类型切换；小程序的 Taro 渲染器不进入此规则。 */
export function pluginVueLynxNodeLifetimeCompatibility(platform = typeof process !== 'undefined' ? process.env.MIZAR_APP_PLATFORM : ''): RsbuildPlugin {
  return {
    name: 'mizar:vue-lynx-node-lifetime-compatibility',
    setup(api) {
      validateInstalled(target);
      api.modifyRspackConfig((config, { environment }) => {
        config.module ??= {};
        config.module.rules ??= [];
        const ordered = environment.name === 'lynx';
        const android = platform === 'android' && ordered;
        // IFR compares serialized patches during hydration; keep its wire format.
        if (android && (typeof process === 'undefined' || process.env.MIZAR_APP_RENDER_MODE !== 'ifr')) {
          const transport = fileURLToPath(new URL('./android-patch-transport-loader.cjs', import.meta.url));
          const files = [resolve(dirname(target), 'flush.js'), runtimeRequire.resolve('vue-lynx/main-thread')];
          for (const file of files) runtimeRequire(transport).validateInstalled(file);
          config.module.rules.unshift({ include: files, enforce: 'pre', use: [{ loader: transport }] });
        }
        config.module.rules.unshift({ include: [target], enforce: 'pre', use: [{ loader, options: { android, ordered } }] });
        return config;
      });
    },
  };
}
