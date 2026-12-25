import { nativeRenderOptions } from './toolchains/lynx/native-render-options.mjs';
import { pluginNativeGestureRegistration } from './toolchains/lynx/native-gesture-registration-plugin.ts';
import { defineConfig } from '@lynx-js/rspeedy';
import { pluginVueLynx } from 'vue-lynx/plugin';
import { pluginVueLynxListCompatibility } from './toolchains/lynx/list-compatibility.ts';
import { pluginVueLynxNodeLifetimeCompatibility } from './toolchains/lynx/node-lifetime-compatibility.ts';
import { pluginSass } from '@rsbuild/plugin-sass';
import { resolve } from 'node:path';
import { pluginNativeTouchConfig } from './toolchains/lynx/native-touch-config.ts';
import { pluginMizarAutoImport } from './toolchains/lynx/auto-import.ts';
import { applyMizarWebThemeDefaults } from './toolchains/lynx/web-theme-defaults.ts';
import { pluginAndroidRunNotify } from './toolchains/lynx/android-run-notify.ts';
import { applyLynxAppOutput, nativeMinimizerOptions } from './toolchains/lynx/native-output.ts';
import { pluginH5Development, injectH5DevelopmentPreview } from './toolchains/lynx/h5-development.ts';
import { pluginMizarRpx } from './toolchains/lynx/rpx.ts';
import { pluginMizarConditional } from './toolchains/lynx/conditional.ts';
import { conditionalBuildContext } from './toolchains/conditional/build-context.mjs';
import { nativeAssetPolicy } from './toolchains/lynx/native-assets.mjs';
import { setH5AssetURLs } from './toolchains/lynx/h5-asset-urls.mjs';
import { rpxIncludeWidth } from './packages/ui/src/rpx-value.mjs';
import application from './mizar.config.ts';
import { frontendModuleConfiguration } from './toolchains/modules/frontend.mjs';
import { leafletWebCopies } from './toolchains/modules/leaflet-assets.mjs';
import { projectWebMediaSource, shouldCopyWebMediaSource } from './toolchains/modules/web-media-projection.mjs';
import { publishH5Copy } from './toolchains/lynx/h5-public-assets.mjs';

const root = process.cwd();
const includeWidth = rpxIncludeWidth(application.responsive?.rpxCalcIncludeWidth);
const target = process.env.MIZAR_BUILD_TARGET === 'app' ? 'lynx' : 'web';
const modules = frontendModuleConfiguration(root, { target: target === 'web' ? 'h5' : 'app' });
const nativeRender = nativeRenderOptions(target);
const environment = process.env.MIZAR_ENVIRONMENT || (process.env.NODE_ENV === 'development' ? 'development' : 'production');
const transformIndex = (content: Buffer) => injectH5DevelopmentPreview(applyMizarWebThemeDefaults(content), target);
const conditionalContext = conditionalBuildContext(target === 'lynx' ? 'app' : 'h5', application);
const nativeAssets = nativeAssetPolicy({ target, mode: process.env.NODE_ENV, environment, baseURL: application.bundleUpdate.baseURL, platform: conditionalContext.platform, delivery: process.env.MIZAR_NATIVE_ASSET_DELIVERY });
const androidRunSession = process.env.MIZAR_ANDROID_RUN_SESSION;
const nativeRunSession = process.env.MIZAR_NATIVE_RUN_SESSION || androidRunSession;
const nativeRunPort = Number(process.env.MIZAR_NATIVE_RUN_PORT || process.env.MIZAR_ANDROID_RUN_PORT);
const nativeRunHost = process.env.MIZAR_NATIVE_RUN_HOST || '127.0.0.1';
const appDevelopmentPort = Number(process.env.MIZAR_APP_DEV_PORT || 4311);
if (target === 'lynx' && process.env.NODE_ENV === 'development' && !nativeRunSession && (!Number.isInteger(appDevelopmentPort) || appDevelopmentPort < 1 || appDevelopmentPort > 65535)) throw new Error('Invalid App development server port');
const androidSnapshotPort = Number(process.env.MIZAR_ANDROID_SNAPSHOT_PORT);
if (nativeRunSession && (target !== 'lynx' || process.env.NODE_ENV !== 'development' || !Number.isInteger(nativeRunPort) || nativeRunPort < 1 || nativeRunPort > 65535 || nativeRunHost !== '127.0.0.1')) throw new Error(androidRunSession ? 'Invalid Android development server configuration' : 'Invalid native development server configuration');
if (process.env.MIZAR_ANDROID_SNAPSHOT_PORT && (!androidRunSession || !nativeRunSession || !Number.isInteger(androidSnapshotPort) || androidSnapshotPort < 1 || androidSnapshotPort > 65535)) throw new Error('Invalid Android snapshot server configuration');
export default defineConfig({
  source: {
    tsconfigPath: './tsconfig.lynx.json',
    entry: { main: nativeRender.startup ? './toolchains/lynx/native-entry.ts' : './toolchains/lynx/entry.ts' },
    define: {
      __MIZAR_TARGET__: JSON.stringify(target),
      __MIZAR_NATIVE_STARTUP__: JSON.stringify(nativeRender.startup),
      __MIZAR_APP_MAIN_THREAD_GESTURES__: JSON.stringify(target === 'lynx' && process.env.MIZAR_APP_MAIN_THREAD_GESTURES !== '0'),
      __MIZAR_MODULES__: JSON.stringify(modules.plan.enabled),
      __MIZAR_RPX_INCLUDE_WIDTH__: JSON.stringify(includeWidth),
      __MIZAR_ENVIRONMENT__: JSON.stringify(environment),
      __MIZAR_DEMO_API__: JSON.stringify(process.env.MIZAR_DEMO_API || 'http://127.0.0.1:4310/api/capability')
    }
  },
  resolve: { aliasStrategy: 'prefer-alias', alias: {
    ...modules.aliases,
    '@mizar/application-entry$': resolve(root, 'toolchains/lynx/entry.ts'),
    '@mizar/core/internal/cancellation$': resolve(root, 'packages/core/src/cancellation.ts'),
    '@mizar/core$': resolve(root, 'packages/core/src/index.ts'),
    '@mizar/adapters': resolve(root, 'packages/adapters/src/index.ts'),
    '@mizar/plugin-sdk': resolve(root, 'packages/plugin-sdk/src/index.ts'),
    '@mizar/vue': resolve(root, 'packages/vue/src/lynx.ts'),
    '@mizar/ui/navbar-layout': resolve(root, 'packages/ui/src/navbar-capsule-layout.ts'),
    '@mizar/ui/pane-layout': resolve(root, 'packages/ui/src/pane-layout.ts'),
    '@mizar/ui/internal/pane-layout': resolve(root, 'packages/ui/src/pane-layout.ts'),
    '@mizar/ui/theme': resolve(root, 'packages/ui/src/theme.scss'),
    '@mizar/ui/internal/dock-tab-history': resolve(root, 'packages/ui/src/dock-tab-history.ts'),
    '@mizar/ui/internal/render-task-queue': resolve(root, 'packages/ui/src/render-task-queue.ts'),
    '@mizar/ui/internal/presentation-buffer': resolve(root, 'packages/ui/src/presentation-buffer.ts'),
    '@mizar/ui/internal/route-motion': resolve(root, 'packages/ui/src/route-motion.ts'),
    '@mizar/ui/route-back-gesture': resolve(root, 'packages/ui/src/route-back-gesture.ts'),
    '@mizar/ui/floating-route': resolve(root, 'packages/ui/src/floating-route.ts'),
    '@mizar/ui/internal/route-paint-gate': resolve(root, 'packages/ui/src/route-paint-gate.ts'),
    '@mizar/ui/internal/tab-motion': resolve(root, 'packages/ui/src/tab-motion.ts'),
    '@mizar/ui/internal/motion-profile': resolve(root, 'packages/ui/src/motion-profile.ts'),
    '@mizar/ui/internal/route-cover-fade': resolve(root, 'packages/ui/src/route-cover-fade.ts'),
    '@mizar/ui/internal/route-content': resolve(root, 'packages/ui/src/route-content.ts'),
    '@mizar/ui/internal/navigation-types': resolve(root, 'packages/ui/src/internal-navigation-types.ts'),
    '@mizar/ui': resolve(root, 'packages/ui/src/index.ts'),
    '@mizar/ui-platform': resolve(root, 'packages/ui/src/lynx.ts')
  } },
  // 内置 App 与调试模板离线可用；只有生产 OTA 引用随清单发行的外部资源。
  output: { dataUriLimit: target === 'lynx' && nativeAssets.inlineLimit === Number.MAX_SAFE_INTEGER ? nativeAssets.inlineLimit : { image: nativeAssets.inlineLimit }, ...(nativeAssets.assetPrefix ? { assetPrefix: nativeAssets.assetPrefix } : {}), distPath: { root: process.env.MIZAR_DIST_ROOT || `dist/${target === 'web' ? 'h5' : 'app'}` },
    // Emscripten's loader exports the public global ModuleFactory. Re-minifying
    // these copied SDK scripts renames that ABI and breaks actual H5 detection.
    minify: { jsOptions: { exclude: /mizar-face\/wasm\/[^/]+\.js$/, ...(target === 'lynx' ? { minimizerOptions: nativeMinimizerOptions } : {}) } } },
  server: { host: nativeRunSession ? nativeRunHost : '0.0.0.0', port: nativeRunSession ? nativeRunPort : target === 'lynx' && process.env.NODE_ENV === 'development' ? appDevelopmentPort : 4311, strictPort: true },
  // Rspeedy's dev plugin normalizes dev.assetPrefix back to server.port.
  // This final bundler hook runs after it, preserving exact immutable asset URLs.
  tools: { rspack(config) {
    // Pinia 与页面共享当前渲染器的响应式内核，原生包不引入 Vue DOM 渲染器。
    config.module ??= {};
    if (target === 'web' && process.env.NODE_ENV === 'production') setH5AssetURLs(config.module);
    config.module.rules ??= [];
    if (target === 'web') config.module.rules.push({
      enforce: 'pre', include: resolve(root, 'packages/adapters/src'),
      test: /(?:^|[\\/])(?:web-[\w-]+|image-task|image-codec)\.mjs$/,
      use: [{ loader: resolve(root, 'toolchains/modules/web-media-loader.mjs'), options: { enabled: modules.plan.enabled } }]
    });
    config.module.rules.push({ test: /[\\/]pinia[\\/]dist[\\/]pinia\.js$/, use: [{ loader: resolve(root, 'toolchains/lynx/pinia-runtime.cjs') }] });
    applyLynxAppOutput(config, target);
    // 三端内置包与 OTA 内联 PNG 统一无损重压缩，动画、外置资源和开发监听不变。
    if (target === 'lynx' && process.env.NODE_ENV === 'production') {
      // OTA 强制内联图片与 APK 采用相同无损编码，外置图片保持原始内容地址。
      const png = { enforce: 'pre' as const, use: [{ loader: resolve(root, 'toolchains/lynx/inline-png-loader.cjs') }] };
      config.module.rules.unshift({ test: /\.png$/i, include: [resolve(root, 'src'), resolve(root, 'packages')],
        ...(nativeAssets.inlineLimit === Number.MAX_SAFE_INTEGER ? png : { oneOf: [
          { resourceQuery: /[?&]inline(?:&|$)/, ...png },
        ] }) });
    }
    if (androidRunSession && androidSnapshotPort) {
      config.output ??= {};
      config.output.publicPath = `http://127.0.0.1:${androidSnapshotPort}/`;
    }
  } },
  // Native runners already reload only after confirmed compiler completion.
  // Do not inject a second WebSocket/HMR client into these owned sessions:
  // the standalone host need not provide Lynx DevTool WebSocket, and two
  // reload mechanisms can race the native first-screen acknowledgement.
  ...(nativeRunSession ? { dev: { hmr: false, liveReload: false } } : {}),
  environments: {
    [target]: {
      ...(target === 'web' ? {
        output: { copy: [
          { from: './toolchains/lynx/web-runtime.mjs', to: 'web-runtime.mjs' },
          { from: './toolchains/lynx/web-viewport.mjs', to: 'web-viewport.mjs' },
          { from: './packages/adapters/src/web-system.mjs', to: 'web-system.mjs' },
          { from: './packages/adapters/src/web-commerce.mjs', to: 'web-commerce.mjs' },
          { from: './packages/adapters/src/web-image-preview.mjs', to: 'web-image-preview.mjs' },
          { from: './packages/adapters/src/web-crypto.mjs', to: 'web-crypto.mjs' },
          { from: './packages/adapters/src/web-crypto-tasks.mjs', to: 'web-crypto-tasks.mjs' },
          { from: './packages/core/src/crypto-task-contract.mjs', to: 'crypto-task-contract.mjs' },
          { from: './packages/adapters/src/web-socket.mjs', to: 'web-socket.mjs' },
          { from: './packages/adapters/src/web-app-state.mjs', to: 'web-app-state.mjs' },
          { from: './packages/adapters/src/web-system-preferences.mjs', to: 'web-system-preferences.mjs' },
          { from: './packages/adapters/src/web-app-enter.mjs', to: 'web-app-enter.mjs' },
          { from: './packages/core/src/app-enter-validation.mjs', to: 'app-enter-validation.mjs' },
          { from: './packages/core/src/system-preferences-validation.mjs', to: 'system-preferences-validation.mjs' },
          { from: './packages/core/src/socket-validation.mjs', to: 'socket-validation.mjs' },
          { from: './packages/core/src/storage-inspection.mjs', to: 'storage-inspection.mjs' },
          { from: './packages/adapters/src/web-storage-inspection.mjs', to: 'web-storage-inspection.mjs' },
          { from: './packages/core/src/storage-maintenance.mjs', to: 'storage-maintenance.mjs' },
          { from: './packages/adapters/src/web-encrypted-storage.mjs', to: 'web-encrypted-storage.mjs' },
          { from: './packages/adapters/src/encrypted-storage-gcm.mjs', to: 'encrypted-storage-gcm.mjs' },
          { from: './packages/adapters/src/sandbox-hash.mjs', to: 'sandbox-hash.mjs' },
          { from: './packages/core/src/opaque-hash.mjs', to: 'opaque-hash.mjs' },
          { from: './packages/adapters/src/web-window-grey.mjs', to: 'web-window-grey.mjs' },
          { from: './packages/adapters/src/web-svga.mjs', to: 'web-svga.mjs' },
          { from: './packages/adapters/src/svga-matte.mjs', to: 'svga-matte.mjs' },
          { from: './packages/adapters/src/svga-render-limits.mjs', to: 'svga-render-limits.mjs' },
          { from: './packages/adapters/src/svga-audio-timeline.mjs', to: 'svga-audio-timeline.mjs' },
          { from: './node_modules/svga/dist/index.min.js', to: 'vendor/svga.min.js' },
          { from: './node_modules/svga/LICENSE', to: 'vendor/svga-LICENSE.txt' },
          { from: './node_modules/@noble/ciphers/LICENSE', to: 'vendor/noble-ciphers-LICENSE.txt' },
          { from: './node_modules/pako/LICENSE', to: 'vendor/pako-LICENSE.txt' },
          { from: './packages/core/src/sandbox-directories.mjs', to: 'sandbox-directories.mjs' },
          { from: './packages/adapters/src/web-system-actions.mjs', to: 'web-system-actions.mjs' },
          { from: './packages/core/src/system-validation.mjs', to: 'system-validation.mjs' },
          { from: './packages/core/src/haptic-validation.mjs', to: 'haptic-validation.mjs' },
          { from: './packages/adapters/src/web-location.mjs', to: 'web-location.mjs' },
          { from: './packages/adapters/src/web-transfer.mjs', to: 'web-transfer.mjs' },
          { from: './packages/adapters/src/web-capture.mjs', to: 'web-capture.mjs' },
          { from: './packages/adapters/src/web-camera.mjs', to: 'web-camera.mjs' },
          { from: './packages/adapters/src/web-face.mjs', to: 'web-face.mjs' },
          { from: './packages/adapters/src/web-map.mjs', to: 'web-map.mjs' },
          { from: './packages/adapters/src/map-navigation-url.mjs', to: 'map-navigation-url.mjs' },
          { from: './packages/core/src/geo-conversion.mjs', to: 'geo-conversion.mjs' },
          { from: './packages/adapters/src/map-validation.mjs', to: 'map-validation.mjs' },
          { from: './node_modules/@mediapipe/tasks-vision/vision_bundle.mjs', to: 'mizar-face/vision_bundle.mjs' },
          // forVisionTasks(url) 使用经典脚本；保留非 SIMD 回退，不打包额外的 ESM 运行时。
          { from: './node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js', to: 'mizar-face/wasm/vision_wasm_internal.js' },
          { from: './node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm', to: 'mizar-face/wasm/vision_wasm_internal.wasm' },
          { from: './node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.js', to: 'mizar-face/wasm/vision_wasm_nosimd_internal.js' },
          { from: './node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.wasm', to: 'mizar-face/wasm/vision_wasm_nosimd_internal.wasm' },
          { from: './assets/mizar-face', to: 'mizar-face' },
          { from: './toolchains/map', to: 'local-map' },
          ...leafletWebCopies,
          { from: './packages/adapters/src/web-video.mjs', to: 'web-video.mjs' },
          { from: './packages/adapters/src/web-file-picker.mjs', to: 'web-file-picker.mjs' },
          { from: './packages/adapters/src/web-document-share.mjs', to: 'web-document-share.mjs' },
          { from: './packages/adapters/src/web-audio.mjs', to: 'web-audio.mjs' },
          { from: './packages/adapters/src/web-video-player.mjs', to: 'web-video-player.mjs' },
          { from: './packages/adapters/src/web-local-notifications.mjs', to: 'web-local-notifications.mjs' },
          { from: './packages/core/src/file-picker-validation.mjs', to: 'file-picker-validation.mjs' },
          { from: './packages/core/src/sandbox-files.mjs', to: 'sandbox-files.mjs' },
          { from: './packages/adapters/src/web-sandbox-files.mjs', to: 'web-sandbox-files.mjs' },
          { from: './packages/adapters/src/web-image.mjs', to: 'web-image.mjs' },
          { from: './packages/adapters/src/web-image-source-cache.mjs', to: 'web-image-source-cache.mjs' },
          { from: './node_modules/jsqr/dist/jsQR.js', to: 'jsqr.js' },
          { from: './node_modules/jsqr/LICENSE', to: 'jsqr-LICENSE.txt' },
          { from: './packages/adapters/NOTICE.md', to: 'mizar-adapters-NOTICE.md' },
          { from: './packages/core/THIRD_PARTY.md', to: 'mizar-core-NOTICE.md' },
          { from: './packages/ui/THIRD_PARTY.md', to: 'mizar-ui-NOTICE.md' },
          { from: './node_modules/lunar-javascript/LICENSE', to: 'lunar-javascript-LICENSE.txt' },
          { from: './packages/adapters/src/image-codec.mjs', to: 'image-codec.mjs' },
          { from: './packages/core/src/image-composition.mjs', to: 'image-composition.mjs' },
          { from: './packages/core/src/composition-stroke-style.mjs', to: 'composition-stroke-style.mjs' },
          { from: './packages/adapters/src/image-composition-canvas.mjs', to: 'image-composition-canvas.mjs' },
          { from: './packages/adapters/src/image-scan.mjs', to: 'image-scan.mjs' },
          { from: './packages/adapters/src/image-task.mjs', to: 'image-task.mjs' },
          { from: './packages/ui/src/web-ui-styles.mjs', to: 'web-ui-styles.mjs' },
          { from: './packages/ui/src/web-ui-accessibility.mjs', to: 'web-ui-accessibility.mjs' },
          { from: './packages/ui/src/web-gesture-capture.mjs', to: 'web-gesture-capture.mjs' },
          { from: './packages/ui/src/web-range-input.mjs', to: 'web-range-input.mjs' },
          { from: './toolchains/lynx/index.html', to: 'index.html', transform: transformIndex },
          { from: './toolchains/lynx/favicon.png', to: 'favicon.png' },
          { from: './packages/ui/src/vendor/fonts/h5-iconfont.css', to: 'mizar-iconfont.css' },
          { from: './packages/ui/src/vendor/fonts/mizar-uview-icons.woff', to: 'static/site/mizar-uview-icons.woff' },
          { from: './packages/ui/src/LICENSE-ICONS-MIT.txt', to: 'licenses/uview-icons-LICENSE.txt' },
          { from: './toolchains/lynx/apple-touch-icon.png', to: 'apple-touch-icon.png' },
          { from: './node_modules/@lynx-js/web-core/dist/client_prod', to: 'web-core' }
        ].filter(resource => {
          const source = resource.from;
          if (!modules.plan.enabled.faceDetection && (source.startsWith('./assets/mizar-face') || source.startsWith('./node_modules/@mediapipe/tasks-vision/'))) return false;
          if (!modules.plan.enabled.map && (source.startsWith('./toolchains/map') || source.startsWith('./node_modules/leaflet/'))) return false;
          if (!modules.plan.enabled.svga && source.startsWith('./node_modules/svga/')) return false;
          if (!modules.plan.enabled.scan && source.startsWith('./node_modules/jsqr/')) return false;
          if (!shouldCopyWebMediaSource(resource.to, modules.plan.enabled)) return false;
          return true;
        }).map(resource => {
          const disabledMedia = !modules.plan.enabled.audio && resource.to === 'web-audio.mjs'
            || !modules.plan.enabled.videoPlayer && resource.to === 'web-video-player.mjs'
            || !modules.plan.enabled.camera && resource.to === 'web-camera.mjs';
          if (disabledMedia) return { ...resource, from: './toolchains/modules/disabled-web-media.mjs' };
          if (!modules.plan.enabled.scan && resource.to === 'index.html') return { ...resource, transform: (content: Buffer) => transformIndex(content).replace(/\s*<script defer src="\.\/vendor\/jsqr\.js"><\/script>/, '') };
          return { ...resource, transform: (content: Buffer) => projectWebMediaSource(resource.to, resource.transform ? resource.transform(content) : content, modules.plan.enabled) };
        // CopyRspackPlugin otherwise registers paths containing /./, which
        // Watchpack retires as removed after the initial compilation.
        }).map(resource => publishH5Copy({ ...resource, from: resolve(root, resource.from) })) }
      } : {})
    }
  },
  plugins: [pluginH5Development(target), pluginSass(), pluginVueLynxListCompatibility(), pluginVueLynxNodeLifetimeCompatibility(), pluginVueLynx({ includeWorkletPackages: target === 'lynx' ? ['@mizar/ui', '@mizar/ui-platform'] : [], enableIFR: nativeRender.enableIFR, enableElementTemplates: nativeRender.enableElementTemplates, optionsApi: false, enableCSSInheritance: true, enableCSSInlineVariables: true }), pluginNativeGestureRegistration(nativeRender.startup && process.env.MIZAR_APP_MAIN_THREAD_GESTURES !== "0"), pluginNativeTouchConfig(), pluginMizarAutoImport(root), pluginMizarRpx(root, includeWidth), pluginMizarConditional(root, conditionalContext), pluginAndroidRunNotify(nativeRunSession, Boolean(androidRunSession))]
});
