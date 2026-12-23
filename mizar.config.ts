import type { AppLauncherTarget } from '@mizar/core';
import type { WechatPackagingConfig } from './toolchains/taro/packaging.mjs';
import type { AlipayPackagingConfig } from './toolchains/taro/alipay-packaging.mjs';
export default {
  // Business/storage namespace; the WeChat AppID stays in local configuration.
  appId: 'mizar.app',
  name: 'Mizar · 开阳',
  // Optional named build flags. Built-in platform/mode flags come from the CLI.
  conditionalCompilation: { defines: {} as Record<string, boolean> },
  // 750-rpx design coordinates; cap ordinary scaling on wide windows.
  responsive: { rpxCalcMaxDeviceWidth: 600, rpxCalcBaseDeviceWidth: 375, rpxCalcIncludeWidth: 750 },
  // integrated 只切换外观（iOS 一体式，Android 和鸿蒙上下分离），不创建右栏。
  dockNavigation: { persistentTabs: false, expandedFoldRail: false, widePhoneRail: false, integrated: false, focusRoutes: [] as string[] },
  // One menu declaration for App, H5 and mini-programs. Local bitmaps are
  // resolved to each target's packaged imports by its preparation command.
  tabBar: {
    url: '/pages/index',
    initialTab: 'home',
    items: [
      { value: 'home', label: '首页', icon: 'src/assets/icons/tab-home.png', activeIcon: 'src/assets/icons/tab-home-active.png' },
      { value: 'components', label: '组件', icon: 'src/assets/icons/tab-cube.png', activeIcon: 'src/assets/icons/tab-cube-active.png' },
      { value: 'capabilities', label: '功能', icon: 'src/assets/icons/tab-grid.png', activeIcon: 'src/assets/icons/tab-grid-active.png' },
      { value: 'mine', label: '我的', icon: 'src/assets/icons/tab-user.png', activeIcon: 'src/assets/icons/tab-user-active.png' },
    ],
  },
  // Same manifest/hash/pending/rollback strategy as the original App.
  // Supply your own trusted HTTPS directory; empty means packaged resources.
  bundleUpdate: { baseURL: '', deferRoutes: [] as string[] },
  // Packaged native target keys only. Add the corresponding narrow OS queries
  // declaration before building; no package scanning or remote target table.
  native: {
    // 框架不代应用编造协议；配置真实协议后启用，详见 docs/privacy-prompt.md。
    privacy: { enabled: false },
    // Android：主线程保留 PrimJS，Vue 业务线程默认 V8；修改后重新运行 dev:android。
    android: { javascriptEngine: 'v8' },
    // Incoming URLs are untrusted input. Production HTTPS association belongs to the application.
    appLinks: { schemes: [{ scheme: 'mizar', host: 'demo' }], domains: [] },
    appLauncher: { targets: [] as AppLauncherTarget[] },
    // Locally packaged demo only; no browser URLs or arbitrary native bridge.
    webView: { targets: [{ target:'demo-channel',entry:'demo.html',resources:['demo.html','demo.css','demo.js','channel.js'] }] },
  },
  // Only the explicit location demo requests location; no background tracking.
  // A real mini-program still needs account-side privacy/capability approval.
  wechat: {
    // Packaging only: business pages and mz navigation keep /pages/detail.
    subPackages: [
      { root: 'capabilities', name: 'capabilities', pages: ['/pages/detail', '/pages/feature-list'] },
      { root: 'showcase', name: 'ui', pages: ['/pages/components'] }
    ],
    // Stable alias: moving a root never silently moves the SDK resource owner.
    runtimePackage: 'capabilities',
    // Product photos belong only to the component experience, not the main UI.
    assetPackages: [{ package: 'ui', sourceDirs: ['src/assets/products'] }],
    // Preload the UI experience on Wi-Fi; business routes stay portable.
    preloadRule: { '/pages/index': { network: 'wifi', packages: ['ui'] } },
    // Reserve main-package headroom; platform 2 MiB / 30 MiB gates stay intact.
    packageBudget: { warningUsageRatio: 0.9, budgets: { mainBytes: 1_950_000 } },
    permission: { 'scope.userLocation': { desc: '用于您主动体验定位功能，展示当前位置；不保存或上传位置。' } },
    requiredPrivateInfos: ['getLocation', 'onLocationChange', 'startLocationUpdate', 'chooseLocation'],
  } satisfies WechatPackagingConfig,
  // Same pages and public routes; each mini-program owns its packaging policy.
  alipay: {
    subPackages: [
      { root: 'capabilities', name: 'capabilities', pages: ['/pages/detail', '/pages/feature-list'] },
      { root: 'showcase', name: 'ui', pages: ['/pages/components'] },
    ],
    runtimePackage: 'capabilities',
    assetPackages: [{ package: 'ui', sourceDirs: ['src/assets/products'] }],
    preloadRule: { '/pages/index': { network: 'wifi', packages: ['ui'] } },
  } satisfies AlipayPackagingConfig,
  pages: [
    { name: 'index', path: '/pages/index', source: 'Index.vue', title: 'Mizar · 开阳' },
    { name: 'detail', path: '/pages/detail', source: 'Detail.vue', title: '功能体验' },
    { name: 'feature-list', path: '/pages/feature-list', source: 'FeatureList.vue', title: '功能列表' },
    { name: 'components', path: '/pages/components', source: 'Components.vue', title: '组件体验' }
  ]
} as const;
