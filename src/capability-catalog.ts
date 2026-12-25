// Lightweight navigation metadata; detailed introductions stay in the detail-page graph.
export const capabilities = [
  { id: 'request', title: '统一请求', api: 'mz.request', summary: '请求服务，查看返回结果' },
  { id: 'navigation', title: '页面导航', api: 'mz.navigateTo', summary: '查看当前页面和传入参数' },
  { id: 'storage', title: '本地存储', api: 'mz.setStorage', summary: '保存并读取应用数据' },
  { id: 'window', title: '设备窗口', api: 'mz.getWindowInfo', summary: '查看页面空间和安全区域' },
  { id: 'overlay', title: '弹层交互', api: 'mz.showModal', summary: '弹出提示、加载或确认框' },
  { id: 'plugin', title: 'SDK 插件', api: 'mz.callPlugin', summary: '查看插件信息，体验扩展功能' },
  { id: 'device', title: '设备与应用', api: 'mz.getSystemInfo', summary: '查看设备信息与系统偏好' },
  { id: 'network', title: '网络状态', api: 'mz.getNetworkType', summary: '看连接状态，收发实时消息' },
  { id: 'permission', title: '权限与设置', api: 'mz.checkPermission', summary: '查看权限，按需申请授权' },
  { id: 'media', title: '媒体选择与预览', api: 'mz.chooseMedia', summary: '相册与拍摄、图片处理与视频播放' },
  { id: 'clipboard', title: '剪贴板', api: 'mz.getClipboardData', summary: '复制文字，或读取剪贴板' },
  { id: 'keyboard', title: '键盘与避让', api: 'mz.getKeyboardInfo', summary: '输入文字，查看键盘避让' },
  { id: 'location', title: '前台定位', api: 'mz.getLocation', summary: '授权后查看或监听前台位置' },
  { id: 'transfer', title: '文件传输', api: 'mz.downloadFile', summary: '下载示例文件，再上传或继续' },
  { id: 'scan', title: '二维码与条码', api: 'mz.scanCode', summary: '主动扫码，只显示识别内容' },
  { id: 'drawing', title: '画布与图片', api: 'mz.createCanvasContext', summary: '画图、镂空、测文字、旋转图片' },
  { id: 'performance', title: '应用性能', api: 'mz.createPerformanceContext', summary: '查看 CPU 用量与系统回调' },
  { id: 'webview', title: '应用内网页', api: 'mz.createWebViewContext', summary: '打开演示页，体验页面消息与刷新' },
  { id: 'editor', title: '图文编辑', api: 'mz.createEditorContext', summary: '输入文字、设置格式、插入示例图' },
  { id: 'tools', title: '页面与数据工具', api: 'mz.measureNode', summary: '测量页面、页面通信、文字与数据转换' },
  { id: 'system', title: '系统操作', api: 'mz.openSystemSettings', summary: '系统设置、应用跳转、短信与邮件' },
  { id: 'haptics', title: '振动与触感', api: 'mz.vibratePattern', summary: '查询硬件，再体验不同触感' },
  { id: 'accessibility', title: '无障碍体验', api: 'mz.getAccessibilityInfo', summary: '读屏、播报与文字大小' },
  { id: 'animation', title: 'SVGA 动画播放', api: 'mz.createSvgaContext', summary: '加载无声示例，直接重播、倒放或定位到指定帧' },
  { id: 'updates', title: '资源与应用更新', api: 'mz.getBundleUpdateState', summary: '查看资源状态与更新流程' },
] as const;
export type Capability = (typeof capabilities)[number];
export const capabilityGroups = [
  { id: 'all', label: '全部' },
  { id: 'foundation', label: '常用' },
  { id: 'interaction', label: '界面与图文' },
  { id: 'extension', label: '设备与系统' },
] as const;
export type CapabilityGroup = (typeof capabilityGroups)[number]['id'];
const groupIds: Record<Exclude<CapabilityGroup, 'all'>, readonly string[]> = {
  foundation: ['request', 'storage', 'clipboard', 'network', 'transfer', 'tools'],
  interaction: ['navigation', 'overlay', 'keyboard', 'drawing', 'editor', 'webview', 'animation'],
  extension: ['window', 'device', 'plugin', 'permission', 'media', 'location', 'scan', 'performance', 'system', 'haptics', 'accessibility', 'updates'],
};
export function filterCapabilities(keyword: string, group: CapabilityGroup = 'all'): Capability[] {
  const query = keyword.trim().toLowerCase();
  return capabilities.filter(item => (group === 'all' || groupIds[group].includes(item.id))
    && `${item.title} ${item.api} ${item.summary}`.toLowerCase().includes(query));
}
export function findCapability(id: string | undefined): Capability { return capabilities.find(item => item.id === id) ?? capabilities[0]; }
export const favoritesStorageKey = 'app.favorites';
