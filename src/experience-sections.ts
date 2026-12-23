import { findCapability } from './capability-catalog.ts';
// Lightweight secondary navigation. Each item opens its own real Detail page,
// so hide/unload still retires the previous page's native work.
export const experienceSections: Record<string, readonly { id: string; label: string }[]> = {
  storage: [{ id: 'color', label: '记住颜色' }, { id: 'advanced', label: '加密与备份' }, { id: 'database', label: '数据库' }, { id: 'secure', label: '安全存储' }, { id: 'sandbox', label: '本地文件' }, { id: 'base', label: '复制与移动' }, { id: 'documents', label: '文档与字体' }],
  drawing: [{ id: 'canvas', label: '画布绘图' }, { id: 'workbench', label: '图片编辑' }, { id: 'capture', label: '页面截图' }, { id: 'cache', label: '图片缓存' }],
  device: [{ id: 'info', label: '设备信息' }, { id: 'preferences', label: '系统偏好' }],
  window: [{ id: 'info', label: '窗口信息' }, { id: 'controls', label: '窗口样式' }, { id: 'navigation', label: '导航栏' }],
  network: [{ id: 'status', label: '连接状态' }, { id: 'wifi', label: 'Wi-Fi' }, { id: 'socket', label: '实时消息' }, { id: 'watch', label: '状态变化' }],
  performance: [{ id: 'performance', label: '运行性能' }, { id: 'diagnostics', label: '内存提醒' }],
  tools: [{ id: 'foundation', label: '页面与数据' }, { id: 'crypto', label: '安全算法' }, { id: 'queue', label: '任务队列' }],
  plugin: [{ id: 'info', label: '插件信息' }, { id: 'base', label: '日志与调试' }],
  overlay: [{ id: 'base', label: '提示与弹窗' }, { id: 'launchScreen', label: '启动效果' }],
  media: [{ id: 'album', label: '相册与拍摄' }, { id: 'audio', label: '音频与录音' }, { id: 'video', label: '视频播放' }, { id: 'camera', label: '相机预览' }, { id: 'imageActions', label: '图片保存' }, { id: 'composition', label: '图片合成' }],
  transfer: [{ id: 'transfer', label: '下载与上传' }, { id: 'document', label: '选择文档' }, { id: 'preview', label: '文档预览' }],
  system: [{ id: 'actions', label: '系统操作' }, { id: 'share', label: '系统分享' }, { id: 'notification', label: '本机提醒' }],
  location: [{ id: 'current', label: '当前位置' }, { id: 'watch', label: '持续定位' }, { id: 'map', label: '地图选点' }, { id: 'mapContext', label: '地图交互' }],
};
export function getExperienceSections(id: string) {
  return Object.prototype.hasOwnProperty.call(experienceSections, id) ? experienceSections[id]! : [];
}
export function capabilityEntryURL(requested: string): string {
  const id = findCapability(requested).id;
  return (getExperienceSections(id).length > 1 ? '/pages/feature-list?id=' : '/pages/detail?id=') + encodeURIComponent(id);
}
export function resolveExperienceSection(id: string, requested?: string): string {
  const items = Object.prototype.hasOwnProperty.call(experienceSections, id) ? experienceSections[id] : undefined;
  if (id === 'media' && requested === 'image') return 'album';
  return items?.find(item => item.id === requested)?.id ?? items?.[0]?.id ?? 'main';
}
export type MediaAlbumExperience = 'selection' | 'image';
export const mediaAlbumExperiences: { value: MediaAlbumExperience; label: string }[] = [
  { value: 'selection', label: '选择与拍摄' },
  { value: 'image', label: '裁剪与压缩' },
];
/** Old image-processing links now open the corresponding album sub-experience. */
export function resolveMediaAlbumExperience(requested?: string, mode?: string): MediaAlbumExperience {
  return requested === 'image' || mode === 'image' ? 'image' : 'selection';
}
