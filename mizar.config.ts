import type { AppLauncherTarget } from '@mizar/core';

export default {
  // 应用存储标识；微信、支付宝 AppID 单独写入 .mizar.local.json。
  appId: "mizar.app",
  name: "Mizar",
  conditionalCompilation: { defines: {} as Record<string, boolean> },
  responsive: { rpxCalcMaxDeviceWidth: 600, rpxCalcBaseDeviceWidth: 375, rpxCalcIncludeWidth: 750 },
  dockNavigation: { persistentTabs: false, expandedFoldRail: false, widePhoneRail: false, integrated: false, focusRoutes: [] as string[] },
  bundleUpdate: { baseURL: '', deferRoutes: [] as string[] },
  native: {
    privacy: { enabled: false },
    android: { javascriptEngine: 'v8' },
    appLinks: { schemes: [], domains: [] },
    appLauncher: { targets: [] as AppLauncherTarget[] },
    webView: { targets: [] },
  },
  wechat: {
    // 扫码运行库随分包加载，给首页主包留出空间。
    subPackages: [{ root: 'info', name: 'info', pages: ['/pages/about'] }],
    runtimePackage: 'info',
    packageBudget: { warningUsageRatio: 0.9, budgets: { mainBytes: 1_950_000 } },
  },
  alipay: {},
  pages: [
    { name: 'index', path: '/pages/index', source: 'Start.vue', title: '首页' },
    { name: 'about', path: '/pages/about', source: 'About.vue', title: '关于' },
  ],
} as const;
