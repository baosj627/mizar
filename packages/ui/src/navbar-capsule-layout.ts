import type { WindowInfo } from '../../core/src/types.ts';
import type { MiniProgramNavbarLayout } from './mini-program-navbar-layout.ts';

/** 页面只声明胶囊与下一行的设计尺寸；系统区域、整屏视觉中线和点击避让由框架换算。 */
export interface NavbarCapsuleDesign {
  widthRpx: number;
  heightRpx: number;
  /** 下一行（如搜索框）的设计高度；省略即不为它消化局部遮挡尾部。 */
  followingRowHeightRpx?: number;
}
export interface NavbarCapsuleInput {
  menu?: Pick<MiniProgramNavbarLayout, 'top' | 'height' | 'rightInset'> | null;
  windowWidth: number;
  safeTop: string;
  topBar?: WindowInfo['topBarRegion'] | null;
  paneWidth?: number;
  ordinaryWidth?: number;
  occlusions?: WindowInfo['safeAreaOcclusions'];
  screenCenterX?: number;
}

export interface NavbarCapsuleLayout {
  chrome: { paddingTop: string; height?: string };
  row: { height?: string };
  tabs: { width?: string; height?: string; flexShrink?: number };
  spacer: { paddingTop: string; height?: string };
  aligned: boolean;
  horizontalInsets?: { left: number; right: number };
  followingRowSpacing?: { marginTop: string };
}

export function resolveNavbarCapsuleLayout(design: NavbarCapsuleDesign, input: NavbarCapsuleInput): NavbarCapsuleLayout {
  const { menu, windowWidth, safeTop, topBar, paneWidth = windowWidth, ordinaryWidth = paneWidth,
    occlusions, screenCenterX = windowWidth / 2 } = input;
  const gap = 8;
  const ordinary = { chrome: { paddingTop: safeTop }, row: {}, tabs: {}, spacer: { paddingTop: safeTop }, aligned: false };
  if (![windowWidth, paneWidth, ordinaryWidth, design.widthRpx, design.heightRpx].every(n => Number.isFinite(n) && n > 0)) return ordinary;
  // Give each segment a touch target even when the designed capsule is very compact.
  const minRowWidth = Math.max(88, design.widthRpx * ordinaryWidth / 750) + 2 * gap;
  if (!menu && topBar && paneWidth - topBar.left - topBar.right >= minRowWidth
      && topBar.extent >= Math.max(44, design.heightRpx * ordinaryWidth / 750)) {
    const left = topBar.left, right = paneWidth - topBar.right;
    const requested = Number.isFinite(screenCenterX) ? screenCenterX : paneWidth / 2;
    const center = Math.max(left + minRowWidth / 2, Math.min(right - minRowWidth / 2, requested));
    const half = Math.min(center - left, right - center);
    const horizontalInsets = { left: center - half, right: paneWidth - (center + half) };
    const row = { height: topBar.extent + 'px' };
    const chrome = { paddingTop: topBar.top + 'px', ...row };
    const rowBottom = topBar.top + topBar.extent;
    const followingHeight = (design.followingRowHeightRpx ?? 0) * ordinaryWidth / 750;
    const tail = followingHeight > 0 ? occlusions?.reduce((max, r) =>
      r.left < paneWidth && r.right > 0 && r.top < rowBottom + followingHeight && r.bottom > rowBottom
        ? Math.max(max, r.bottom - rowBottom) : max, 0) ?? 0 : 0;
    // Small obstruction tails can be cleared vertically, large ones use normal safe-area avoidance.
    const followingRowSpacing = tail > 0 && tail <= 16 ? { marginTop: tail + 'px' } : undefined;
    return { chrome, row, tabs: { flexShrink: 0 }, spacer: chrome, aligned: false, horizontalInsets, followingRowSpacing };
  }
  if (!menu) return ordinary;
  const tabsWidth = Math.max(0, Math.min(windowWidth * design.widthRpx / 750, windowWidth - 2 * (menu.rightInset + gap)));
  const chrome = { paddingTop: menu.top + 'px', height: (menu.height + gap) + 'px' };
  return { chrome, row: { height: menu.height + 'px' }, tabs: { width: tabsWidth + 'px', height: menu.height + 'px' }, spacer: chrome, aligned: true };
}
