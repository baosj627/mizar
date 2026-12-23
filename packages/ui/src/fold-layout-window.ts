import type { WindowInfo } from '../../core/src/types.ts';
import type { KeyboardController } from './keyboard.ts';
import { resolveTrailingDockLayout, trailingDockMetrics } from './trailing-dock-layout.ts';

type Measured = Pick<WindowInfo, 'windowWidth' | 'windowHeight' | 'foldPosture' | 'trailingBarRegion'>
  & Partial<Pick<WindowInfo, 'safeAreaInsets' | 'safeAreaOcclusions'>>;
export interface FoldPresentation<T> { window: T | null; openingSplit: boolean }
// The Duo takes about 630ms to finish publishing a cover → flat transition. Only
// a genuinely ambiguous partial-open transition uses this upper bound. Never delay flat.
const BOOK_SETTLE_MS = 850;

// 阔直板与鸿蒙合盖外屏共用单栏宽度预算，尺寸只决定是否放得下，不推断折叠姿态。
function isWidePhone(width: number, height: number) {
  return typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'lynx'
    && width >= 400 && width < 600 && height > width && height <= width * 1.65;
}

/** 只投影布局：不可修改宿主窗口或把应用安排的右栏写回公开的窗口 API。 */
function dockWindow<T extends Measured>(info: T, foldRail: boolean, widePhone: boolean): T {
  const { windowWidth: w, windowHeight: h, safeAreaInsets: safe } = info;
  if (!foldRail && !widePhone) return info;
  const withoutRail = () => info.trailingBarRegion ? { ...info, trailingBarRegion: undefined } : info;
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return withoutRail();
  // 外屏的系统竖栏是宿主实测值，不是展开横屏的合成栏。首帧铰链状态可能尚未送达。
  // 展开竖屏仍走无 Dock 的全宽布局；横向过渡帧仍须等姿态与窗口一致。
  if (info.trailingBarRegion && info.foldPosture !== 'fullyOpen' && h > w) return info;
  // Android 的合盖外屏可能只有顶部居中开孔。只有原生已确认在当前外屏时才合成，
  // 决不从空折痕、屏幕比例或宽度推断手机有铰链。iOS 仍只使用宿主测到的竖栏。
  let coverRail = false;
  // #ifdef APP-ANDROID
  coverRail = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'lynx' && info.foldPosture === 'closed' && h > w;
  // #endif
  // 右栏与双栏独立：600 起即可放一栏正文和导航，双栏仍按原有的两栏最小宽度判断。
  const innerRail = info.foldPosture === 'fullyOpen' && w > h && w >= 600 && h >= 400;
  if (!coverRail && !innerRail && !widePhone) return withoutRail();
  // 优先使用宿主实测的右栏（例如 Duo 的系统控件轴线），不叠加安全距。
  if (info.trailingBarRegion) return info;
  if (!safe || ![safe.top, safe.right, safe.bottom, safe.left].every(n => Number.isFinite(n) && n >= 0)
    || w - safe.left - safe.right - trailingDockMetrics.controlWidth - 16 < (widePhone ? 320 : 280)
    || safe.top + safe.bottom >= h) return info;
  return { ...info, trailingBarRegion: {
    right: safe.right + 8, top: safe.top, bottom: safe.bottom, extent: trailingDockMetrics.controlWidth,
  } };
}
export function createFoldLayoutWindow<T extends Measured>(publish: (next: FoldPresentation<T>) => void,
  expandedFoldRail: () => boolean = () => false, widePhoneRail: () => boolean = () => false,
  keyboard?: Pick<KeyboardController, 'getSnapshot'>) {
  let latest: T | null = null, armed = false, disposed = false;
  let widePhoneWidth = 0;
  let pending: { width: number; height: number; token: object; timer: ReturnType<typeof setTimeout> } | undefined;
  function cancel() { if (pending) clearTimeout(pending.timer); pending = undefined; }
  function accept(receipt: T | null) {
    if (disposed) return;
    // adjustResize 会把长屏压成阔屏比例。键盘缩窗只沿用同宽的既有判定，控件仍按当前可用高度避让。
    const foldRail = expandedFoldRail();
    let wideCandidate = receipt?.foldPosture === undefined && widePhoneRail();
    // #ifdef APP-HARMONY
    // 鸿蒙阔折叠的外屏通常只有居中开孔，没有系统右栏。与阔直板分开授权，复用防键盘误判。
    if (receipt?.foldPosture === 'closed') wideCandidate = foldRail;
    // #endif
    if (!receipt || !wideCandidate) widePhoneWidth = 0;
    else {
      const ime = keyboard?.getSnapshot();
      if (ime?.viewportResized && ime.height > 0) {
        if (receipt.windowWidth !== widePhoneWidth) widePhoneWidth = 0;
      } else widePhoneWidth = isWidePhone(receipt.windowWidth, receipt.windowHeight) ? receipt.windowWidth : 0;
    }
    const info = receipt && dockWindow(receipt, foldRail, widePhoneWidth > 0);
    const previous = latest; latest = info;
    const w = info?.windowWidth ?? 0, h = info?.windowHeight ?? 0;
    const wide = w > h && w >= 751 && h >= 480;
    if (pending && (pending.width !== w || pending.height !== h)) cancel();
    // A wide receipt may arrive before the first hinge change. Keep waiting in
    // that one direction; a *new* closed status after partial means a real reversal.
    const staleClosed = armed || (!!pending && previous?.foldPosture === 'closed');
    if (!info || !wide || !info.foldPosture || (info.foldPosture === 'closed' && !staleClosed)) {
      cancel();
      // A regular tablet rotated to landscape is not a folding phone. Do not arm
      // from an already opened portrait inner display or simply from its width.
      armed = !!info && w > 0 && w < 641 && h > w &&
        (info.foldPosture === 'closed' || info.foldPosture === 'partiallyOpen');
      publish({ window: info, openingSplit: false });
      return;
    }
    const bar = !!info.trailingBarRegion && !!resolveTrailingDockLayout(info);
    if (info.foldPosture === 'fullyOpen' && bar) {
      cancel(); armed = false; publish({ window: info, openingSplit: false }); return;
    }
    if (armed) {
      armed = false;
      const token = {}, timer = setTimeout(() => {
        if (pending?.token !== token || disposed) return;
        pending = undefined; // truly stationary Book / no right bar: use its normal geometry
        publish({ window: latest, openingSplit: false });
      }, BOOK_SETTLE_MS);
      pending = { width: w, height: h, token, timer };
    }
    if (!pending) { publish({ window: info, openingSplit: false }); return; }
    // A provisional wide window with no right bar cannot tell us a pane width.
    // Keep the last complete frame; once UIKit supplies a bar use its actual width.
    if (bar && info.foldPosture !== 'closed') publish({ window: info, openingSplit: true });
  }
  return { accept, dispose() { disposed = true; cancel(); latest = null; } };
}
