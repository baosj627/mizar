export interface MzLazyLoadProps {
  /** 逻辑 px；默认固定高度。autoHeight 开启时仅作为尚未测得内容高度时的占位估值。 */
  height?: number;
  /** 显式开启自然高度；App 回收内容时保留最近一次真实布局高度。默认 false。 */
  autoHeight?: boolean;
  /** 默认 true，首次挂载后保留组件状态；false 允许屏外卸载。 */
  once?: boolean;
  disabled?: boolean;
  resetKey?: string | number;
  /** App 默认分批创建视图，false 可即时创建；H5/微信保持原即时路径。 */
  defer?: boolean;
}
export interface VisibilityControlProps { active: boolean; height?: number; minHeight?: number; id: string }
let visibilityId = 0;
export function nextVisibilityId(): string { return 'mz-lazy-' + ++visibilityId; }

/** 只接受真实布局事件的有限正高度；不读 DOM、不发 Bridge 查询或逐节点轮询。 */
export function lazyLayoutHeight(event: unknown): number | null {
  const height = (event as { detail?: { height?: unknown } } | null)?.detail?.height;
  return typeof height === 'number' && Number.isFinite(height) && height > 0 && height <= 1000000
    ? Math.ceil(height) : null;
}
