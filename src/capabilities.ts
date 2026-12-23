import { capabilities as catalog, filterCapabilities as filterCatalog } from './capability-catalog.ts';
import type { Capability as CatalogCapability, CapabilityGroup } from './capability-catalog.ts';
export { capabilityGroups, favoritesStorageKey } from './capability-catalog.ts';
export type { CapabilityGroup } from './capability-catalog.ts';

const capabilityDetails = {
  'request': { heading: '点击请求，看看服务返回什么。', action: '发送请求', description: '通过同一份 Promise API 获取本地示例响应。HTTP 状态、响应数据与错误类型由 Mizar 统一返回。' },
  'navigation': { heading: '看看当前页面从哪里打开。', action: '查看页面信息', description: '业务页面只声明应用路由与参数。框架选择当前平台的导航提供方，返回后保留原有页面与搜索状态。' },
  'storage': { heading: '把数据留在这台设备上。', action: '读取收藏', description: '存储值采用 JSON 序列化，按应用与环境隔离。收藏操作会真实写入当前平台的存储适配器。' },
  'window': { heading: '看看页面能用多大空间。', action: '查看窗口信息', description: '返回逻辑窗口宽高与宿主提供的安全区域。未知安全区域明确返回 null，不用猜测值冒充设备数据。' },
  'overlay': { heading: '提示、加载和确认，点一下就懂。', action: '弹出确认框', description: '提示、加载与确认由根级弹层提供方呈现，不嵌入页面滚动区域；取消也是明确的结果。' },
  'plugin': { heading: '看看已接入插件提供了什么。', action: '查看插件信息', description: 'app-info 已通过 src/plugins.ts 安装；当前返回真实应用与能力快照。第三方原生 SDK 需在 plugins 的 native 目录提供各端实现并重新编译宿主，不会自动拥有摄像头或支付能力。' },
  'device': { heading: '了解这台设备和应用的设置。', action: '查看设备信息', description: '统一设备、系统、窗口与应用上下文；mz.getSystemPreferences/onSystemPreferencesChange 查询和监听宿主公开的主题、语言、时区与字号偏好。无法可靠取得的信息返回 null，不猜测设备身份，也不读取设备唯一标识。' },
  'network': { heading: '先看看现在的网络连接。', action: '查看网络状态', description: 'mz.getNetworkType 与 mz.onNetworkStatusChange 提供系统连接状态；mz.connectSocket 提供实际文本和二进制通道，不自动重连或重放。mz.getAppState/onAppStateChange 来自宿主生命周期，和页面显隐分开。停止或离页后清理订阅。连接不代表服务器可达，未知状态不会伪造。' },
  'permission': { heading: '先查看，再由你决定是否授权。', action: '查看权限状态', description: '查询不会主动申请权限。申请只由下方按钮触发；系统、小程序和浏览器授权通过 scope 区分，保留 limited、restricted、unsupported 等状态。' },
  'media': { heading: '由你选内容，不替你上传。', action: '选择图片', description: '使用真实拍摄页或系统选择器，不上传。相册与拍摄中可直接体验选图后的裁剪、旋转和按宽度压缩，同一次 mz.chooseMedia 返回最终图片。相册支持图片和视频；相机可拍单张照片或一段视频（默认最多10秒）。通过MzCamera与mz.createCameraContext提供页面内预览和控制；切镜头、缩放、闪光灯、对焦与检测以各端真实能力回执为准。点击后才访问硬件；临时资源归本页，离页释放。' },
  'clipboard': { heading: '复制或读取，都由你点击。', action: '读取剪贴板', description: '不会自动读取或修改剪贴板。复制只写入输入框内容；浏览器读取通常需要安全上下文和用户授权，拒绝时返回真实错误。' },
  'keyboard': { heading: '唤起键盘，看看内容怎么避让。', action: '查看键盘信息', description: '返回宿主实际键盘信息；已缩小视口的平台不会再叠加底部避让。Android 精确 IME 高度需要 Android 11 或以上，未知信息不会用猜测值代替。' },
  'location': { heading: '授权后，查看你的前台位置。', action: '获取当前位置', description: 'mz.getLocation 获取一次真实坐标；mz.watchLocation 持续监听前台位置。不上传、不自动恢复后台采样；未知时间/高度为 null。微信工具不能证明 WGS84，因此工具中明确不可用；真机仍需配置平台定位隐私用途与授权。' },
  'transfer': { heading: '下载一份示例，再试着传回服务。', action: '查看传输支持', description: 'mz.downloadFile 下载到当前 runtime 的临时资源，mz.uploadFile 仅接受其持有的 fileId，mz.releaseFiles 释放资源。进度来自平台真实事件；小程序磁盘限额只能在进度回调与完成后检查。演示只传输本地生成的文本，不读取私人文件。' },
  'scan': { heading: '扫码后只显示内容，不自动打开。', action: '打开扫码', description: '点击后才开启相机识别二维码/条码。识别结果只显示在本页，不自动打开网址、不支付、不上传。H5 依赖浏览器 BarcodeDetector 支持；不支持的格式明确报错。取消或离页会结束会话。' },
  'drawing': { heading: '画一张图，再试着改变它。', action: '返回功能目录', description: '使用页面里的示例图体验绘图和图片处理，不读取相册、不上传。文字测量、像素读写和部分绘图效果按平台支持情况提供。' },
  'performance': { heading: '看看这次运行用了多少资源。', action: '返回功能目录', description: '点击后才采样，不自动制造负载或系统警告。系统回调次数不是游戏或视频的实际帧率；设备没有提供的信息会明确提示。' },
  'webview': { heading: '不用离开 App，也能打开网页。', action: '返回功能目录', description: '这里打开的是随 App 打包的演示页，不是任意外部网站。消息只用于本地演示，不涉及账号或网络。' },
  'editor': { heading: '编辑一段文字，看格式怎么变化。', action: '返回功能目录', description: '点击后打开编辑页，完成后返回编辑内容。不读取相册，不上传，也不会打开文字中的外链。' },
  'tools': { heading: '看尺寸，传数据，做格式转换。', action: '返回功能目录', description: '只处理页面区域和固定演示数据，不读取账号凭据、不访问业务服务。接口与参数可在开发详情中查看。' },
  'system': { heading: '体验 App 与系统之间的连接。', action: '返回功能目录', description: '相关按钮可能打开系统界面或其他应用，按每个按钮旁的提示操作。不会自动发送短信、邮件或提交内容。' },
  'haptics': { heading: '感受设备反馈，而不只是看界面。', action: '返回功能目录', description: '先查询支持情况，点击振动按钮才会请求触感。模拟器或部分设备没有振动硬件；亮度按钮只调整本 App 窗口，可恢复。' },
  'accessibility': { heading: '让不同使用方式都能读懂页面。', action: '返回功能目录', description: '查询不会更改系统设置。播报按钮会请求系统读出示例文字；系统或模拟器不提供的能力会明确提示。' },
  'animation': { heading: '让图形动起来。', action: '返回功能目录', description: '操作示例动画的播放和暂停。控件动画、手势等交互也可以在组件体验中找到。' },
  'updates': { heading: '了解应用如何获得新版本。', action: '返回功能目录', description: '需要应用自己的更新配置。下载、应用资源或安装是独立操作，请阅读对应提示；查看状态不会自动发布或安装。' },
} as const satisfies Record<CatalogCapability['id'], { heading: string; action: string; description: string }>;

export type Capability = {
  [K in CatalogCapability['id']]: Extract<CatalogCapability, { id: K }> & (typeof capabilityDetails)[K];
}[CatalogCapability['id']];
export const capabilities: readonly Capability[] = catalog.map(item => ({ ...item, ...capabilityDetails[item.id] })) as Capability[];
export function filterCapabilities(keyword: string, group: CapabilityGroup = 'all'): Capability[] {
  return filterCatalog(keyword, group).map(item => findCapability(item.id));
}
export function findCapability(id: string | undefined): Capability { return capabilities.find(item => item.id === id) ?? capabilities[0]!; }
