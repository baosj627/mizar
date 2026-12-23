import { usePaneMetrics } from '../../ui/src/responsive.ts';

/** 与模板 rpx 渲染器使用相同的一对页面单位；分屏/旋转无需再读物理屏幕。 */
export function useCompatRpxGeometry() {
  const { unit: ordinary, fullUnit: full, toPx } = usePaneMetrics();
  return { ordinary, full, toPx };
}
