import { fileURLToPath } from 'node:url';
import type { RsbuildPlugin } from '@lynx-js/rspeedy';

const registration = fileURLToPath(new URL('./native-gesture-registrations.ts', import.meta.url));
const loader = fileURLToPath(new URL('./native-gesture-registration-loader.cjs', import.meta.url));

/** IFR 业务入口延后加载时，独立注册 App 交互 worklet，不执行任何业务模块。 */
export function pluginNativeGestureRegistration(enabled: boolean): RsbuildPlugin {
  return {
    name: 'mizar:native-gesture-registration',
    setup(api) {
      if (!enabled) return;
      api.modifyBundlerChain((chain, { environment }) => {
        if (environment.name !== 'lynx' && !environment.name.startsWith('lynx-')) return;
        // post 在 VueLynx 的 IFR/普通处理之后执行，确保纯注册语句不被再次当作无 worklet 模块清空。
        chain.module.rule('mizar:native-gesture-registration').include.add(registration).end()
          .issuerLayer('vue:main-thread').enforce('post').use('mizar-native-gesture-registration').loader(loader);
      });
    },
  };
}
