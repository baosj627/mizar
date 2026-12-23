import { display, window } from '@kit.ArkUI';
import { trailingBarRegion, TrailingBarRegion } from './MizarTrailingBarRegion';

interface Insets { top: number; right: number; bottom: number; left: number }
export interface WindowObstacle { left: number; top: number; right: number; bottom: number }
export interface HarmonyWindowInfo {
  windowWidth: number; windowHeight: number; pixelRatio: number; safeAreaInsets: Insets | null;
  safeAreaOcclusions?: WindowObstacle[]; trailingBarRegion?: TrailingBarRegion; foldPosture?: string; reducedMotion?: boolean; lightMotion?: boolean;
}

// 姿态先变、内外屏显示模式后变。只在两项证据一致时认定展开，外接显示器不继承本机姿态。
function currentPosture(displayId: number | undefined): string | undefined {
  try {
    if (displayId === undefined || !display.isFoldable() || display.getPrimaryDisplaySync().id !== displayId) return undefined;
    const mode = display.getFoldDisplayMode(), status = display.getFoldStatus();
    if (status === display.FoldStatus.FOLD_STATUS_FOLDED) return 'closed';
    if (status === display.FoldStatus.FOLD_STATUS_HALF_FOLDED) return 'partiallyOpen';
    if (mode === display.FoldDisplayMode.FOLD_DISPLAY_MODE_FULL &&
      status === display.FoldStatus.FOLD_STATUS_EXPANDED) return 'fullyOpen';
    // 阔折叠外屏（MAIN）可能短暂收到已展开姿态；模式冲突、未知或协同显示均不冒充展开内屏。
  } catch (_) { /* 旧系统或不支持折叠的窗口不提供姿态。 */ }
  return undefined;
}

// getWindowAvoidArea 返回当前窗口内的像素矩形，仅在桥上转换一次。
function appendObstacles(out: WindowObstacle[], area: window.AvoidArea, rect: window.Rect, density: number): void {
  for (const part of [area.leftRect, area.topRect, area.rightRect, area.bottomRect]) {
    if (part.width <= 0 || part.height <= 0) continue;
    const x = Math.max(0, part.left), y = Math.max(0, part.top);
    const endX = Math.min(rect.width, part.left + part.width), endY = Math.min(rect.height, part.top + part.height);
    if (x < endX && y < endY) out.push({ left: x / density, top: y / density, right: endX / density, bottom: endY / density });
  }
}

/** 首屏取值、系统信息与变化通知共用同一份度量，不因键盘、旋转或分屏而重建页面。 */
export function readHarmonyWindow(host: window.Window, properties: window.WindowProperties = host.getWindowProperties()): HarmonyWindowInfo {
  const rect = properties.windowRect;
  const density = (properties.displayId === undefined ? display.getDefaultDisplaySync() :
    display.getDisplayByIdSync(properties.displayId)).densityPixels;
  if (!(density > 0)) throw new Error('窗口像素密度无效');
  const info: HarmonyWindowInfo = { windowWidth: rect.width / density, windowHeight: rect.height / density,
    pixelRatio: density, safeAreaInsets: null };
  const posture = currentPosture(properties.displayId);
  if (posture !== undefined) info.foldPosture = posture;
  try {
    const system = host.getWindowAvoidArea(window.AvoidAreaType.TYPE_SYSTEM);
    const nav = host.getWindowAvoidArea(window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR);
    const cutout = host.getWindowAvoidArea(window.AvoidAreaType.TYPE_CUTOUT);
    const dock = trailingBarRegion(rect, density, system, nav, cutout);
    const obstacles: WindowObstacle[] = [];
    for (const area of [system, nav, cutout]) appendObstacles(obstacles, area, rect, density);
    info.safeAreaInsets = { top: Math.max(system.topRect.height, nav.topRect.height, cutout.topRect.height) / density,
      right: Math.max(system.rightRect.width, nav.rightRect.width, cutout.rightRect.width) / density,
      bottom: Math.max(system.bottomRect.height, nav.bottomRect.height, cutout.bottomRect.height) / density,
      left: Math.max(system.leftRect.width, nav.leftRect.width, cutout.leftRect.width) / density };
    info.safeAreaOcclusions = obstacles;
    if (dock) info.trailingBarRegion = dock;
  } catch (_) { /* 缺少系统避让数据时保留 null，不能按全屏净空布局。 */ }
  return info;
}

export class MizarFoldObserver {
  private status: boolean = false;
  private mode: boolean = false;
  private readonly change: () => void;
  constructor(change: () => void) { this.change = change; }
  attach(): void {
    try { if (!display.isFoldable()) return; } catch (_) { return; }
    if (!this.status) {
      try { display.on('foldStatusChange', this.change); this.status = true; } catch (_) {}
    }
    if (!this.mode) {
      try { display.on('foldDisplayModeChange', this.change); this.mode = true; } catch (_) {}
    }
  }
  detach(): void {
    if (this.status) {
      try { display.off('foldStatusChange', this.change); } catch (_) {}
      this.status = false;
    }
    if (this.mode) {
      try { display.off('foldDisplayModeChange', this.change); } catch (_) {}
      this.mode = false;
    }
  }
}
