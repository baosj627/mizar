import { window } from '@kit.ArkUI';

export interface TrailingBarRegion { top: number; bottom: number; right: number }
/** Harmony 不按设备名/屏宽猜折叠姿态：只有右上角确有局部占用，且下方不被系统条占用。 */
export function trailingBarRegion(rect: window.Rect, density: number, system: window.AvoidArea,
  navigation: window.AvoidArea, cutout: window.AvoidArea): TrailingBarRegion | undefined {
  const c = cutout.rightRect, end = c.top + c.height;
  if (density <= 0 || rect.width <= 0 || rect.height <= 0 || c.width <= 0 || c.height <= 0
    || c.left < rect.width * 0.65 || c.left >= rect.width || c.left + c.width <= rect.width - 80 * density
    || end <= 0 || end > rect.height / 3 || system.rightRect.width > 0 || navigation.rightRect.width > 0) return undefined;
  return { top: Math.max(system.topRect.height, navigation.topRect.height, end) / density,
    bottom: Math.max(system.bottomRect.height, navigation.bottomRect.height, cutout.bottomRect.height) / density, right: 0 };
}
