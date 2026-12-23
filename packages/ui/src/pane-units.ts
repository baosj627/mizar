/** 将宿主给出的当前栏宽、控件设计宽投影为同一组 CSS 与行内单位。 */
export function paneResponsiveStyle(width: number, ordinaryWidth = width): Record<string, string> {
  const pane = Number.isFinite(width) && width > 0 ? width : 375;
  const basis = Number.isFinite(ordinaryWidth) && ordinaryWidth > 0 ? Math.min(ordinaryWidth, pane) : pane;
  return responsiveUnitStyle(pane, basis);
}
/** 已解析的尺寸；桌面 max/base 配置允许控件设计宽度大于窄的自定义栏。 */
export function responsiveUnitStyle(pane: number, basis: number): Record<string, string> {
  const ordinary = basis / 750 + 'px', full = pane / 750 + 'px';
  return { '--mz-rpx-unit': ordinary, '--mz-rpx-full-unit': full, '--mz-r': ordinary, '--mz-rf': full };
}
