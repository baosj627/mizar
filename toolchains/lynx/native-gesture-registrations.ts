// 后台保持空模块。只有 App IFR 的主线程构建会把它替换为纯 worklet 注册语句。
// 不可在这里导入业务入口、插件、Pinia 或调用交互 composable。
export {};
