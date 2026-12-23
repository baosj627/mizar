/**
 * u-picker 地区数据(省 / 市 / 区)—— lynx-uview 移植版
 * 数据文件原样复制自 uview-pro 0.6.15 的 libs/util/{province,city,area}.ts
 * https://github.com/anyup/uView-Pro (MIT License)
 *
 * 与源码的差异:
 * 1. 源码从 '../../libs/util/province' 等路径引入;本项目约定不改动 src/uview/libs/,
 *    故把三个数据文件平移到本组件目录下的 region/ 内(内容零改动,仅在文件头加了一行来源注释)。
 * 2. 三份数据合计约 127KB(province 1.3KB / city 13KB / area 112KB),未超过裁剪阈值,
 *    因此按源码原样全量引入,不做省份裁剪 —— 地区联动与源码完全一致(34 个省级单位)。
 * 3. 就地补上 RegionItem 类型标注(源码是无类型的 any 数组)。
 */
import provinceData from './province'
import cityData from './city'
import areaData from './area'

/** 省 / 市 / 区的数据项 */
export interface RegionItem {
  /** 中文名称,如 "河北省" */
  label: string
  /** 行政区划编码,如 "13" */
  value: string
}

/** 省份列表 */
export const provinces = provinceData as RegionItem[]

/** 城市列表,下标与 provinces 对应 */
export const citys = cityData as RegionItem[][]

/** 区县列表,下标与 provinces / citys 对应 */
export const areas = areaData as RegionItem[][][]
