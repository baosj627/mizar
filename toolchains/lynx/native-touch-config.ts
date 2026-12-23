import type { RsbuildPlugin, Rspack } from '@lynx-js/rspeedy';
import type { TemplateHooks } from '@lynx-js/template-webpack-plugin';

interface ExposedTemplatePlugin {
  LynxTemplatePlugin: {
    getLynxTemplatePluginHooks(compilation: unknown): Pick<TemplateHooks, 'beforeEncode'>;
  };
}

const PLUGIN_NAME = 'mizar:native-view-touch-config';

class NativeViewTouchEncodePlugin {
  private readonly exposed: ExposedTemplatePlugin;
  private readonly android: boolean;
  constructor(exposed: ExposedTemplatePlugin, android = false) { this.exposed = exposed; this.android = android; }

  apply(compiler: Rspack.Compiler) {
    compiler.hooks.thisCompilation.tap(PLUGIN_NAME, compilation => {
      const hooks = this.exposed.LynxTemplatePlugin.getLynxTemplatePluginHooks(compilation);
      hooks.beforeEncode.tap(PLUGIN_NAME, args => {
        const config = args.encodeData.sourceContent.config;
        if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Lynx native page config is unavailable before encoding');
        config.enableViewReceiveTouch = true;
        // Real pointer IDs and DOM-compatible remaining touches are required by
        // drawing, drag tracking and pinch zoom. The legacy single-touch path
        // synthesizes IDs and retains the lifted finger in `touches`.
        config.enableMultiTouch = true;
        config.enableMultiTouchParamsCompatible = false;
        if (this.android) {
          // Images still need layout checks without a JS scroll listener.
          config.enableNewIntersectionObserver = true;
          // 4.3 Android 的 LepusNG 跟踪堆在滚动场景显著增加常驻内存。
          // 只让页面主线程沿用引用计数模式，不改变后台 JS 引擎或其他端。
          config.disableQuickTracingGC = true;
          // Lynx Android 4.2.0: repeated page teardown can abort while destroying
          // CSSValue in Element::animation_previous_styles_. Use the platform
          // animator until an SDK upgrade passes the same navigation stress test.
          config.enableNewAnimator = false;
        }
        return args;
      });
    });
  }
}

/**
 * Write the official native page flag through the actual template plugin's
 * exposed hook (the pinned VueLynx plugin exposes its own instance). Importing
 * another template plugin at runtime could attach hooks to a different copy.
 *
 * Lynx 4.1 defaults this flag to false. Its iOS page-config update enables
 * native view touches by setting recognizer.cancelsTouchesInView = NO, so
 * UITextField and other UIKit controls can receive their ordinary touches.
 * This changes neither nativeInteraction props nor the SDK's internal setter.
 * H5's environment is deliberately untouched.
 */
export function pluginNativeTouchConfig(platform = process.env.MIZAR_APP_PLATFORM): RsbuildPlugin {
  return {
    name: PLUGIN_NAME,
    pre: ['lynx:vue'],
    setup(api) {
      api.modifyBundlerChain((chain, { environment }) => {
        if (environment.name !== 'lynx' && !environment.name.startsWith('lynx-')) return;
        const exposed = api.useExposed<ExposedTemplatePlugin>(Symbol.for('LynxTemplatePlugin'));
        if (typeof exposed?.LynxTemplatePlugin?.getLynxTemplatePluginHooks !== 'function') throw new Error('The official Lynx template encoding hook is unavailable');
        chain.plugin(PLUGIN_NAME).use(NativeViewTouchEncodePlugin, [exposed, platform === 'android']);
      });
    },
  };
}
