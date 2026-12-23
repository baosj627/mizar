/**
 * lynx-uview 轻量运行时。
 *
 * 组件内部从这里读取工具、主题配置和图标，避免按需导入单个组件时
 * 经过 index.ts 拉入整套组件导出。
 */
import { config } from './libs/config'
import { addUnit, guid, toStyle } from './libs/util'

export const $u = { addUnit, toStyle, guid, config }

export { icons } from './icons'
export { config, themeTypes } from './libs/config'
export type { ThemeType } from './libs/config'
export { addUnit, guid, toStyle } from './libs/util'
