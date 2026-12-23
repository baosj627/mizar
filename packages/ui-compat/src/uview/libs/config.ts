/**
 * lynx-uview 全局配置
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 */

/** 主题类型列表,与 uview 一致 */
export const themeTypes = ['primary', 'success', 'info', 'error', 'warning'] as const

export type ThemeType = (typeof themeTypes)[number]

export const config = {
  /** 主题色名列表,组件用它判断 color/type 属性是否为主题色 */
  type: [...themeTypes] as string[],
  /** 主题色到 CSS 变量的映射 */
  color: {
    primary: 'var(--u-type-primary)',
    primaryDark: 'var(--u-type-primary-dark)',
    primaryDisabled: 'var(--u-type-primary-disabled)',
    primaryLight: 'var(--u-type-primary-light)',
    success: 'var(--u-type-success)',
    successDark: 'var(--u-type-success-dark)',
    successDisabled: 'var(--u-type-success-disabled)',
    successLight: 'var(--u-type-success-light)',
    info: 'var(--u-type-info)',
    infoDark: 'var(--u-type-info-dark)',
    infoDisabled: 'var(--u-type-info-disabled)',
    infoLight: 'var(--u-type-info-light)',
    warning: 'var(--u-type-warning)',
    warningDark: 'var(--u-type-warning-dark)',
    warningDisabled: 'var(--u-type-warning-disabled)',
    warningLight: 'var(--u-type-warning-light)',
    error: 'var(--u-type-error)',
    errorDark: 'var(--u-type-error-dark)',
    errorDisabled: 'var(--u-type-error-disabled)',
    errorLight: 'var(--u-type-error-light)',
    mainColor: 'var(--u-main-color)',
    contentColor: 'var(--u-content-color)',
    tipsColor: 'var(--u-tips-color)',
    lightColor: 'var(--u-light-color)',
    borderColor: 'var(--u-border-color)',
  } as Record<string, string>,
}
