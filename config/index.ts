import { defineConfig } from '@tarojs/cli';
import webpack from 'webpack';
import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { WechatPackageBudgetPlugin } from '../toolchains/taro/package-budget.mjs';
import { taroProductionMinifyOptions } from '../toolchains/taro/production-minify.mjs';
import { WechatPackageAnalysisPlugin } from '../toolchains/taro/package-analysis.mjs';
import { WechatProductionStringPoolPlugin } from '../toolchains/taro/production-string-pool.mjs';
import application from '../mizar.config';
import { normalizeWechatPackaging } from '../toolchains/taro/packaging.mjs';
import { normalizeAlipayPackaging } from '../toolchains/taro/alipay-packaging.mjs';
import { WechatWatchContextPlugin } from '../toolchains/taro/watch-context.mjs';
import { WechatAssetPackagesPlugin } from '../toolchains/taro/asset-packages.mjs';
import { WechatImageNamingPlugin } from '../toolchains/taro/image-naming.mjs';
import { WechatModuleReceiptPlugin } from '../toolchains/taro/module-receipt.mjs';
import { mizarRpxPostcss } from '../toolchains/styles/rpx-postcss.mjs';
import { rpxIncludeWidth } from '../packages/ui/src/rpx-value.mjs';
import { wechatIconFontEncoding } from '../toolchains/taro/icon-font-encoding.mjs';
import { frontendModuleConfiguration } from '../toolchains/modules/frontend.mjs';
import { conditionalBuildContext } from '../toolchains/conditional/build-context.mjs';
import { taroTypeScriptExtensionAliases } from '../toolchains/taro/extension-alias.mjs';
import { taroOutputOptions } from '../toolchains/taro/output-policy.mjs';
import { taroMiniCompilationOptions } from '../toolchains/taro/compilation-profile.mjs';
import { MiniCompactOutputPlugin } from '../toolchains/taro/compact-output.mjs';
const root = process.cwd();
const alipay = process.env.MIZAR_BUILD_TARGET === 'mp-alipay' || process.env.TARO_ENV === 'alipay';
const target = alipay ? 'mp-alipay' : 'mp-weixin';
const generatedRoot = alipay ? '.generated/taro-alipay' : '.generated/taro';
const outputRoot = `dist/${target}`;
const miniCompilation = taroMiniCompilationOptions(process.env);
const conditionalContext = conditionalBuildContext(target, application);
const modules = frontendModuleConfiguration(root, { configurationFile: alipay ? process.env.MIZAR_ALIPAY_MODULES_FILE : process.env.MIZAR_WECHAT_MODULES_FILE });
const includeWidth = rpxIncludeWidth(application.responsive?.rpxCalcIncludeWidth);
const { pagePlan, resources, assetPackages, budgetOptions } = alipay ? normalizeAlipayPackaging(application) : normalizeWechatPackaging(application);
export default defineConfig({
  projectName: 'mizar-app',
  date: '2026-10-04',
  designWidth: 750,
  deviceRatio: { 750: 1 },
  sourceRoot: `${generatedRoot}/src`,
  outputRoot,
  framework: 'vue3',
  compiler: { type: 'webpack5', prebundle: { enable: false } },
  plugins: [alipay ? '@tarojs/plugin-platform-alipay' : '@tarojs/plugin-platform-weapp', resolve(root, 'toolchains/taro/a11y-plugin.mjs'), resolve(root, 'toolchains/taro/swiper-children-plugin.mjs'), resolve(root, 'toolchains/taro/native-scroll-plugin.mjs'), resolve(root, 'toolchains/taro/compilation-profile.mjs')],
  copy: {
    patterns: [
      ...(modules.plan.enabled.scan ? [
        { from: resolve(root, 'node_modules/jsqr/LICENSE'), to: resolve(root, outputRoot, resources.licenseOutputPath) },
        ...(!alipay ? [{ from: resolve(root, 'node_modules/jsqr/dist/jsQR.js'), to: resolve(root, outputRoot, resources.qrOutputPath) }] : []),
      ] : []),
      { from: resolve(root, 'node_modules/@noble/ciphers/LICENSE'), to: resolve(root, outputRoot, 'noble-ciphers-LICENSE.txt') },
      { from: resolve(root, 'node_modules/pako/LICENSE'), to: resolve(root, outputRoot, 'pako-LICENSE.txt') },
      { from: resolve(root, 'packages/ui/src/vendor/svga-weapp/NOTICE.md'), to: resolve(root, outputRoot, 'svga-weapp-NOTICE.md') },
      { from: resolve(root, 'packages/adapters/NOTICE.md'), to: resolve(root, outputRoot, 'mizar-adapters-NOTICE.md') },
      { from: resolve(root, 'packages/core/THIRD_PARTY.md'), to: resolve(root, outputRoot, 'mizar-core-NOTICE.md') },
      { from: resolve(root, 'packages/ui/THIRD_PARTY.md'), to: resolve(root, outputRoot, 'mizar-ui-NOTICE.md') },
      { from: resolve(root, 'node_modules/lunar-javascript/LICENSE'), to: resolve(root, outputRoot, 'lunar-javascript-LICENSE.txt') }
    ],
    options: {}
  },
  alias: {
    ...modules.aliases,
    '@mizar/taro-navigation$': resolve(root, generatedRoot, 'navigation.ts'),
    '@mizar/taro-tabbar$': resolve(root, generatedRoot, 'tabbar.ts'),
    // Same source imports and image geometry; smaller PNG encoding only in
    // the mini-program output. App/H5 keep their original brand resources.
    [resolve(root, 'src/assets/brand/mizar-mark.png') + '$']: resolve(root, 'src/assets/brand/mizar-mark-wechat.png'),
    [resolve(root, 'src/assets/brand/mizar-sculpture.png') + '$']: resolve(root, 'src/assets/brand/mizar-sculpture-wechat.png'),
    ...(!alipay && modules.plan.enabled.scan ? { [resolve(root, 'packages/adapters/src/taro-qr-decoder.ts') + '$']: resolve(root, 'toolchains/taro/wechat-qr-decoder.ts') } : {}),
    // These current native protocols have no actual WeChat SDK provider.
    // Keep every public mz method and its strict options/cancellation contract;
    // do not ship unused App physical lifecycles or invent an implementation.
    [resolve(root, 'packages/core/src/crypto-tasks.ts') + '$']: resolve(root, 'toolchains/taro/crypto-tasks-unsupported.ts'),
    [resolve(root, 'packages/core/src/performance-context.ts') + '$']: resolve(root, 'toolchains/taro/performance-context-unsupported.ts'),
    [resolve(root, 'packages/core/src/ar-context.ts') + '$']: resolve(root, 'toolchains/taro/ar-context-unsupported.ts'),
    [resolve(root, 'packages/core/src/download-checkpoint.ts') + '$']: resolve(root, 'toolchains/taro/download-checkpoint-unsupported.ts'),
    [resolve(root, 'packages/core/src/encrypted-storage-maintenance.ts') + '$']: resolve(root, 'toolchains/taro/encrypted-storage-maintenance-unsupported.ts'),
    [resolve(root, 'packages/core/src/wifi-local.ts') + '$']: resolve(root, 'toolchains/taro/wifi-local-unsupported.ts'),
    [resolve(root, 'packages/core/src/editor-context.ts') + '$']: resolve(root, 'toolchains/taro/editor-context-unsupported.ts'),
    [resolve(root, 'packages/core/src/resumable-upload.ts') + '$']: resolve(root, 'toolchains/taro/resumable-upload-unsupported.ts'),
    [resolve(root, 'packages/core/src/system-background-download.ts') + '$']: resolve(root, 'toolchains/taro/system-background-download-unsupported.ts'),
    [resolve(root, 'packages/core/src/background-download.ts') + '$']: resolve(root, 'toolchains/taro/background-download-unsupported.ts'),
    [resolve(root, 'packages/core/src/orientation-events.ts') + '$']: resolve(root, 'toolchains/taro/orientation-events-unsupported.ts'),
    [resolve(root, 'packages/core/src/screen-reader-events.ts') + '$']: resolve(root, 'toolchains/taro/screen-reader-events-unsupported.ts'),
    [resolve(root, 'packages/core/src/image-cache.ts') + '$']: resolve(root, 'toolchains/taro/image-cache-unsupported.ts'),
    [resolve(root, 'packages/core/src/clipboard-html.ts') + '$']: resolve(root, 'toolchains/taro/clipboard-html-unsupported.ts'),
    [resolve(root, 'packages/core/src/viewport-capture.ts') + '$']: resolve(root, 'toolchains/taro/viewport-capture-unsupported.ts'),
    [resolve(root, 'packages/core/src/motion.ts') + '$']: resolve(root, 'toolchains/taro/motion-unsupported.ts'),
    [resolve(root, 'packages/core/src/canvas-read-pixels.ts') + '$']: resolve(root, 'toolchains/taro/canvas-read-pixels-unsupported.ts'),
    [resolve(root, 'packages/core/src/canvas-write-pixels.ts') + '$']: resolve(root, 'toolchains/taro/canvas-write-pixels-unsupported.ts'),
    [resolve(root, 'packages/core/src/image-pixels-provider.ts') + '$']: resolve(root, 'toolchains/taro/image-pixels-provider-unsupported.ts'),
    [resolve(root, 'packages/core/src/local-notifications.ts') + '$']: resolve(root, 'toolchains/taro/local-notifications-unsupported.ts'),
    [resolve(root, 'packages/core/src/map-context.ts') + '$']: resolve(root, 'toolchains/taro/map-context-unsupported.ts'),
    // App-only common16 extensions have no official mini-program provider.
    // Preserve mz APIs and scalar validation; avoid shipping physical OS queues.
    [resolve(root, 'packages/core/src/physical-sensors.ts') + '$']: resolve(root, 'toolchains/taro/physical-sensors-unsupported.ts'),
    [resolve(root, 'packages/core/src/screen-privacy.ts') + '$']: resolve(root, 'toolchains/taro/screen-privacy-unsupported.ts'),
    [resolve(root, 'packages/core/src/audio-routing.ts') + '$']: resolve(root, 'toolchains/taro/audio-routing-unsupported.ts'),
    [resolve(root, 'packages/core/src/request-cookies.ts') + '$']: resolve(root, 'toolchains/taro/request-cookies-unsupported.ts'),
    [resolve(root, 'packages/core/src/app-links.ts') + '$']: resolve(root, 'toolchains/taro/app-links-unsupported.ts'),
    [resolve(root, 'packages/core/src/video-processing.ts') + '$']: resolve(root, 'toolchains/taro/video-processing-unsupported.ts'),
    // These specific native grants/launch/install/warning protocols likewise
    // have no current Taro provider; official WeChat document/file APIs stay.
    [resolve(root, 'packages/core/src/memory-warning.ts') + '$']: resolve(root, 'toolchains/taro/memory-warning-unsupported.ts'),
    [resolve(root, 'packages/core/src/app-install.ts') + '$']: resolve(root, 'toolchains/taro/app-install-unsupported.ts'),
    [resolve(root, 'packages/core/src/app-launcher.ts') + '$']: resolve(root, 'toolchains/taro/app-launcher-unsupported.ts'),
    [resolve(root, 'packages/core/src/file-access.ts') + '$']: resolve(root, 'toolchains/taro/file-access-unsupported.ts'),
    [resolve(root, 'src/components/demo/crypto-expansion-demo.ts') + '$']: resolve(root, 'toolchains/taro/crypto-expansion-demo-unsupported.ts'),
    [resolve(root, 'src/components/demo/encrypted-storage-maintenance-demo.ts') + '$']: resolve(root, 'toolchains/taro/encrypted-storage-maintenance-demo-unsupported.ts'),
    [resolve(root, 'src/components/demo/encrypted-storage-backup-experience.ts') + '$']: resolve(root, 'toolchains/taro/encrypted-storage-backup-experience-unsupported.ts'),
    [resolve(root, 'src/components/demo/encrypted-storage-rotation-demo.ts') + '$']: resolve(root, 'toolchains/taro/encrypted-storage-maintenance-demo-unsupported.ts'),
    '@mizar/core/internal/cancellation$': resolve(root, 'packages/core/src/cancellation.ts'),
    '@mizar/core$': resolve(root, 'packages/core/src/index.ts'),
    '@mizar/adapters': resolve(root, 'packages/adapters/src/index.ts'),
    '@mizar/plugin-sdk': resolve(root, 'packages/plugin-sdk/src/index.ts'),
    '@mizar/vue': resolve(root, 'packages/vue/src/taro.ts'),
    '@mizar/ui/navbar-layout': resolve(root, 'packages/ui/src/navbar-capsule-layout.ts'),
    '@mizar/ui/pane-layout': resolve(root, 'packages/ui/src/pane-layout.ts'),
    '@mizar/ui/internal/pane-layout': resolve(root, 'packages/ui/src/pane-layout.ts'),
    '@mizar/ui/theme': resolve(root, 'packages/ui/src/theme.scss'),
    '@mizar/ui/internal/dock-tab-history': resolve(root, 'packages/ui/src/dock-tab-history.ts'),
    '@mizar/ui/internal/motion-preference': resolve(root, 'packages/ui/src/motion-preference.ts'),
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
    '@mizar/ui-platform': resolve(root, 'packages/ui/src/taro.ts')
  },
  defineConstants: {
    __MIZAR_MINIPROGRAM_PLATFORM__: JSON.stringify(target),
    __MIZAR_MODULES__: JSON.stringify(modules.plan.enabled),
    __MIZAR_RESPONSIVE__: JSON.stringify(application.responsive ?? {}),
    __MIZAR_RPX_INCLUDE_WIDTH__: JSON.stringify(includeWidth),
    __MIZAR_TARGET__: JSON.stringify('taro'),
    __MIZAR_ENVIRONMENT__: JSON.stringify(process.env.MIZAR_ENVIRONMENT || (process.env.NODE_ENV === 'development' ? 'development' : 'production')),
    __MIZAR_DEMO_API__: JSON.stringify(process.env.MIZAR_DEMO_API || 'http://127.0.0.1:4310/api/capability'),
    // DefinePlugin replaces these directly at the native require call site.
    // The emitted argument stays a literal understood by WeChat's analyser.
    __MIZAR_WECHAT_QR_MODULE__: JSON.stringify(resources.qrModuleRequest),
    __MIZAR_WECHAT_QR_SUBPACKAGE__: JSON.stringify(resources.qrInSubpackage)
  },
  mini: {
    // --watch and MIZAR_ENVIRONMENT stay development. Production optimization
    // here removes framework debug branches and actually installs Taro's minifier.
    // MIZAR_MINI_DEBUG=1 restores readable code and source maps for IDE debugging.
    ...miniCompilation,
    output: taroOutputOptions(target, process.env.NODE_ENV),
    // Taro 4.3 already defaults this on. Make the shared-template policy
    // explicit; do not force main-used runtime modules into a subpackage.
    optimizeMainPackage: { enable: true },
    // Official Taro unrecursive templates restart through the existing comp
    // after 2 levels. Do not enable skipRecursiveComponent: deeper nodes stay.
    // Smaller template bytes require more component boundaries at runtime;
    // original-page anchors/actual deep interactions remain acceptance gates.
    baseLevel: 2,
    // Keep every public facade/panel. Taro's historical conservative defaults
    // duplicate variables and encode Chinese labels as six-byte ASCII escapes.
    // These safe, ES5-preserving production passes affect this backend only.
    terser: { enable: true, config: taroProductionMinifyOptions() },
    compile: { include: [resolve(root, 'mizar.config.ts'), resolve(root, 'src'), resolve(root, 'plugins'), resolve(root, 'packages'), resolve(root, 'toolchains/taro'), resolve(root, 'toolchains/modules'), resolve(root, 'toolchains/runtime-diagnostics.ts'), resolve(root, 'toolchains/overlay-back.ts'), resolve(root, generatedRoot), resolve(root, '.generated/taro')] },
    postcss: { pxtransform: { enable: false } },
    webpackChain(chain) {
      // Inject at each module use, before even static Pinia/devtools imports.
      // The binding uses webpack's actual service-realm global, not a fake DOM.
      if (alipay) chain.plugin('mizar-alipay-global').use(webpack.ProvidePlugin, [{ globalThis: resolve(root, 'toolchains/taro/alipay-global.cjs') }]);
      // Taro renders require("./common"), vendors and runtime ahead of the app module.
      // Prepend to the service entry itself, before minification and source maps.
      if (alipay) chain.plugin('mizar-alipay-object-builtins').use(webpack.BannerPlugin, [{
        raw: true, test: /^app\.js$/, banner: readFileSync(resolve(root, 'toolchains/taro/alipay-object-builtins.js'), 'utf8'),
      }]);
      // 微信使用独立包体预算，不套用 Web 单文件 244 KiB 性能建议；超限门禁保留。
      chain.performance.hints(false);
      chain.resolve.set('extensionAlias', taroTypeScriptExtensionAliases(chain.resolve.get('extensionAlias')));
      const imageNaming = new WechatImageNamingPlugin(root, assetPackages, resolve(root, generatedRoot, 'src'));
      const imageRule = chain.module.rule('image');
      if (!alipay) {
        const owner = pagePlan.subPackages.find(pkg => pkg.pages.includes('pages/feature-list'));
        const sheet = resolve(root, 'src/assets/icons/demo-atlas.png');
        imageRule.exclude.add(sheet);
        const atlas = chain.module.rule('mizar-demo-atlas').test(file => file === sheet).type('asset/resource');
        atlas.set('generator', { publicPath: '/', filename: ({ module }) => module.resource.endsWith('?features')
          ? (owner ? owner.root + '/' : '') + 'src/assets/icons/features.png' : 'src/assets/icons/demo-atlas.png' });
        atlas.use('mizar-demo-atlas').loader(resolve(root, 'toolchains/taro/demo-atlas-loader.mjs'));
      }
      imageRule.set('generator', { ...imageRule.get('generator'), filename: (data: { filename: string; module?: unknown }) => imageNaming.filename(data) });
      chain.plugin('mizar-image-naming').use(imageNaming);
      // Taro's default image filename is source-relative, even when only a
      // subpackage consumes it. Keep output and generated URL in one rule.
      if (assetPackages.length) {
        const directories = assetPackages.map(item => resolve(root, item.sourceDir));
        const insideOwner = (resource: string) => directories.some(directory => resource.startsWith(directory + sep));
        chain.module.rule('image').exclude.add(insideOwner);
        const owned = chain.module.rule('mizar-owned-images').test(/\.(png|jpe?g|gif|bpm|svg|webp)(?:\?.*)?$/i).type('asset/resource');
        owned.include.add(insideOwner);
        owned.set('generator', { filename: (data: { filename: string; module?: unknown }) => imageNaming.filename(data), publicPath: '/' });
        chain.plugin('mizar-asset-packages').use(WechatAssetPackagesPlugin, [root, assetPackages, imageNaming]);
      }
      // Explicit px remains physical/logical px; only authored rpx is responsive.
      chain.module.rule('mizar-rpx-sfc').test(/\.vue$/).include.add(root).end().exclude.add(/node_modules/).end()
        .enforce('pre').use('mizar-rpx-sfc').loader(resolve(root, 'toolchains/styles/sfc-rpx-loader.mjs')).options({ root, includeWidth });
      // Taro's CSS/Sass loaders live in nested oneOf rules, including virtual SFC styles.
      function addRpxPostcss(rules: any[]) {
        for (const rule of rules) {
          for (const use of rule.uses.values()) if (String(use.get('loader')).includes('postcss-loader')) use.tap((options: any) => ({
            ...options, postcssOptions: { ...options.postcssOptions, plugins: [...(options.postcssOptions?.plugins ?? []), mizarRpxPostcss({ includeWidth }), wechatIconFontEncoding({ root })] },
          }));
          addRpxPostcss(rule.oneOfs.values());
        }
      }
      addRpxPostcss(chain.module.rules.values());
      // Exact-file aliases must be watched as files, not scandir targets.
      chain.plugin('mizar-watch-context').use(WechatWatchContextPlugin);
      chain.plugin('mizar-mini-compact-output').use(MiniCompactOutputPlugin);
      // Production mini-programs have a hard package budget, not long-term
      // separately cached vendor chunks. Short internal IDs save bytes without
      // changing API/property names. Keep the development/HMR strategy intact.
      if (process.env.NODE_ENV === 'production') {
        chain.optimization.set('moduleIds', 'size');
        chain.optimization.set('mangleExports', 'size');
      } else if (miniCompilation.mode === 'production') {
        // Stable short IDs for incremental watch; no API/property renaming.
        chain.optimization.set('moduleIds', 'deterministic');
        chain.optimization.set('mangleExports', 'deterministic');
      }
      if (!alipay && modules.plan.enabled.lunar) {
        chain.module.rule('mizar-wechat-lunar').test(/[/\\]lunar-lookup\.ts$/)
          .include.add(resolve(root, 'packages/core/src')).end()
          .enforce('pre').use('mizar-wechat-lunar')
          .loader(resolve(root, 'toolchains/taro/lunar-snapshot-loader.mjs'));
      }
      // Lossless literal encoding, not region removal or an async API change.
      // App/H5 retain the original attributed source snapshot unchanged.
      chain.module.rule('mizar-region-snapshot').test(/region-data\/(?:area|city)\.ts$/)
        .include.add(resolve(root, 'packages/core/src')).end()
        .enforce('pre').use('mizar-region-snapshot')
        .loader(resolve(root, 'toolchains/taro/region-snapshot-loader.mjs'));
      // Import shared business bindings before the Vue compiler records setup
      // metadata. This also covers template-only mz/Mz usage without introducing
      // Vue-specific globals into the Lynx renderer.
      chain.module.rule('mizar-auto-import').test(/\.(?:vue|[cm]?[jt]sx?)$/)
        .include.add(resolve(root, 'src')).end()
        .enforce('pre')
        .use('mizar-auto-import').loader(resolve(root, 'toolchains/auto-import/loader.mjs'))
        .options({ root });
      // Last pre-loader runs first: cut platform branches before auto-import,
      // rpx, Vue, TypeScript and Sass discover their bindings and dependencies.
      const conditionalRule = chain.module.rule('mizar-conditional').test(/\.(?:vue|[cm]?[jt]sx?|css|scss|sass)$/).enforce('pre');
      for (const directory of ['src', 'packages', 'plugins', 'toolchains']) conditionalRule.include.add(resolve(root, directory));
      conditionalRule.exclude.add(/node_modules/);
      conditionalRule.use('mizar-conditional').loader(resolve(root, 'toolchains/conditional/loader.mjs')).options({ context: conditionalContext, configurationFile: resolve(root, 'mizar.config.ts') });
      // UI modules initialize local component state only. Restrict this rule
      // to Taro; a global package sideEffects flag would break other renderers.
      chain.module.rule('mizar-ui-pure').test(/\.(?:ts|vue)$/)
        .include.add(resolve(root, 'packages/ui/src')).end()
        .resourceQuery(query => !/(?:^|&)type=style(?:&|$)/.test(query)).sideEffects(false);
      // These exact target leaves only declare functions/scalars. No provider,
      // global observer, permission or registration happens at import time.
      // Keep all used facade/validators, but permit unused native receipt-only
      // declarations to disappear; do not mark general adapters/core pure.
      chain.module.rule('mizar-native-unavailable-pure')
        .test(/(?:^|[/\\])(?:physical-sensors|screen-privacy|audio-routing|request-cookies|app-links|video-processing|memory-warning|app-install|app-launcher|file-access)-unsupported\.ts$/)
        .include.add(resolve(root, 'toolchains/taro')).end().sideEffects(false);
      // Vue styles are virtual .vue?vue&type=style modules, not .scss paths.
      // Keep styles of every used SFC while unused components can tree-shake.
      chain.module.rule('mizar-vue-style-effects').resourceQuery(/vue&type=style/).sideEffects(true);
      // File-local expression string pooling keeps all public values and keys,
      // while removing repeated long literal encodings in production only.
      // Encoding-only gain threshold, not the unchanged package budget. Keep
      // tool defaults intact; this production backend admits 8..31-byte groups.
      chain.plugin('mizar-production-string-pool').use(WechatProductionStringPoolPlugin, [{ minimumItemSavingsBytes: 8 }]);
      // Count the exact module receipt before REPORT, not as an unbudgeted
      // post-build append. The wrapper still checks its selected fingerprint.
      chain.plugin('mizar-module-receipt').use(WechatModuleReceiptPlugin, [modules.plan]);
      if (!alipay) {
        chain.plugin('mizar-package-budget').use(WechatPackageBudgetPlugin, [{ root, ...budgetOptions }]);
        chain.plugin('mizar-package-analysis').use(WechatPackageAnalysisPlugin, [root, budgetOptions]);
      }
      chain.plugin('mizar-ready').use(class {
        apply(compiler: any) {
          compiler.hooks.done.tap('MizarReady', (stats: any) => {
            if (!stats.hasErrors()) process.stdout.write('\n[mizar:taro:ready]\n');
          });
        }
      });
    }
  }
});
