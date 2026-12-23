/**
 * 引入即注册 u-picker 的全国省市区数据(约 127KB)。只在用到 mode="region" 的页面或入口引入一次。
 * Mizar 本地补丁,见 registry.ts。
 */
import { areas, citys, provinces } from './index'
import { registerPickerRegionData } from './registry'

registerPickerRegionData({ provinces, citys, areas })
