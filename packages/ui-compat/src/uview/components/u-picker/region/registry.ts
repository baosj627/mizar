/**
 * u-picker 地区数据的按需注册 —— Mizar 本地补丁(见 vendor/lynx-uview/UPSTREAM.md B 节)
 *
 * 省市区三份数据合计约 127KB,只有 mode="region" 用得到。组件原先在文件顶部静态引入,
 * 于是任何用到 u-picker(时间 / 单列 / 多列)的页面都会把整套数据打进包、并在模块加载时执行。
 * 现在组件只读这里的注册表;需要地区模式的一方引入一次
 * `@uview/components/u-picker/region/register` 完成注册,地区联动行为与原来完全一致。
 */
import type { RegionItem } from './index'

export interface PickerRegionData {
  provinces: RegionItem[]
  citys: RegionItem[][]
  areas: RegionItem[][][]
}

const EMPTY: PickerRegionData = { provinces: [], citys: [], areas: [] }
let registered: PickerRegionData | null = null
let warned = false

/** 注册地区数据(由 region/register.ts 调用)。 */
export function registerPickerRegionData(data: PickerRegionData) {
  registered = data
}

/** 当前地区数据;未注册时返回空列表,并在首次读取时告警一次。 */
export function pickerRegionData(): PickerRegionData {
  if (registered) return registered
  if (!warned) {
    warned = true
    console.warn('[u-picker] mode="region" 需要先 import "@uview/components/u-picker/region/register"')
  }
  return EMPTY
}
