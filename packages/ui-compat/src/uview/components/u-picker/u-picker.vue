<script setup lang="ts">
import { useCompatRpxGeometry } from '../../../use-rpx-geometry.ts'
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';
import MzCompatScroll from '../../../primitives/MzCompatScroll.vue';

/**
 * picker 弹出选择器 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 底部弹出的滚动选择器,支持四种模式:time-时间(年月日时分秒)、
 *   region-地区(省市区三级联动)、selector-单列、multiSelector-多列。外层基于 u-popup(mode=bottom)。
 * @tutorial https://uviewpro.cn/zh/components/picker.html
 * @property {Object} params 需要显示的参数,time 模式用 year/month/day/hour/minute/second/timestamp,
 *   region 模式用 province/city/area
 * @property {String} mode 模式选择,time|region|selector|multiSelector(默认time)
 * @property {String | Number} start-year 可选的开始年份,mode=time时有效(默认1950)
 * @property {String | Number} end-year 可选的结束年份,mode=time时有效(默认2050)
 * @property {Boolean} safe-area-inset-bottom 是否开启底部安全区适配(默认false,Lynx 下不生效)
 * @property {Boolean} show-time-tag 时间模式时,是否显示后面的年月日中文提示(默认true)
 * @property {String} cancel-color 取消按钮的颜色(默认var(--u-content-color))
 * @property {String} confirm-color 确认按钮的颜色(默认var(--u-type-primary))
 * @property {String} default-time 默认选中的时间,mode=time时有效
 * @property {Array} default-region 默认选中的地区(中文),mode=region时有效
 * @property {Array} area-code 默认选中的地区(编码),与 default-region 同时存在时优先
 * @property {Array} default-selector 默认选中项下标数组,mode=selector|multiSelector时有效
 * @property {Array} range 自定义选择的数据,mode=selector|multiSelector时有效
 * @property {String} range-key range 元素为对象时,指定用哪个 key 的值作为显示内容
 * @property {Boolean} preserve-selection 是否保留用户上次确认的选择(默认true)
 * @property {Boolean} mask-close-able 是否允许通过点击遮罩关闭Picker(默认true)
 * @property {String | Number} z-index 弹出时的z-index值(默认10075)
 * @property {String} title 顶部标题
 * @property {String} cancel-text 取消按钮的文字(默认「取消」)
 * @property {String} confirm-text 确认按钮的文字(默认「确认」)
 * @property {String | Number} item-height 【Lynx 新增】行高,单位rpx(默认100)
 * @property {String | Number} visible-item-count 【Lynx 新增】可见行数,必须奇数,传偶数自动进位(默认5)
 * @property {String | Number} scroll-snap-delay 【Lynx 新增】滚动停止判定延时,单位ms(默认160)
 * @event {Function} confirm 点击确定按钮,返回当前选择的值
 * @event {Function} cancel 点击取消按钮,返回当前选择的值
 * @event {Function} columnchange 多列模式下某一列变化时触发,回调 { column, index }
 * @example <UPicker v-model="show" mode="time" @confirm="onConfirm" />
 *
 * ======================= Lynx 适配(与 uview-pro 0.6.15 源码的差异清单)=======================
 * 1. 【核心降级:没有 picker-view】源码用 uni 的 <picker-view> / <picker-view-column>
 *    (平台原生的滚动吸附控件,自带惯性、吸附、上下渐变遮罩、pickstart/pickend 事件)。
 *    Lynx 没有这两个元素,本移植版改为:每一列一个纵向 <scroll-view>,
 *    列高 = item-height × visible-item-count(默认 100rpx × 5 = 500rpx,与源码
 *    .u-picker-body 的 500rpx 一致),列内首尾各垫 (visible-item-count-1)/2 行空白,
 *    使第一项与最后一项也能停在正中;选中指示线是两条绝对定位的横线。
 *    选中判定:@scroll 事件里 index = round(detail.scrollTop / 行高px),并夹在 [0, len-1]。
 *    → 由此带来的行为差异见第 2 / 3 / 4 / 5 条。
 * 2. 【必须能点选】Lynx 无 <picker-view> 的原生吸附,且合成 touch 事件在 Web 预览中不被路由
 *    (拖动无法验证),因此每一行都绑定了 @tap:点击某行即选中该行,并把该列滚动到该行。
 *    这是本组件在任何环境下都可用的主通路,拖动滚动是增强通路。
 * 3. 【滚动吸附靠 JS】源码有 pickstart / pickend;Lynx 的 <scroll-view> 没有对应事件,
 *    组件用「最后一次 @scroll 后 scroll-snap-delay(默认160ms)内没有新的 scroll 事件」
 *    判定滑动结束,然后把该列吸附到整行位置。moving 状态只用于把"确认"按钮的颜色
 *    临时置灰(与源码一致的视觉),但不像源码 MP-WEIXIN 分支那样禁止点击确认 ——
 *    本实现的下标在滚动过程中是实时更新的,滑动中点确认拿到的就是当前最接近的那一行。
 * 4. 【滚到指定行:双保险】Web 端 <scroll-view> 支持受控的 scroll-top 属性
 *    (@lynx-js/web-elements 的 ScrollAttributes 会在 rAF 里执行 scrollTo),
 *    原生端该属性未必存在,因此同时调用 UI 方法 invoke({ method: 'scrollTo',
 *    params: { offset, smooth } })(与 u-tabs 一致)。两条路径目标位置相同,不会打架。
 *    注意 Web 端属性只在"值发生变化"时才触发,故写属性时会在数值上做 ±0.01px 的抖动,
 *    保证同一目标位置也能重新触发滚动(0.01px 肉眼不可见)。
 * 5. 【行高像素值】把 scrollTop(px)换算成下标需要行高的像素值。组件用
 *    boundingClientRect 量选择区的真实高度 ÷ 可见行数得到行高;量不到时降级为
 *    item-height(rpx) × 屏宽 / 750 推算,再不行按 375px 屏宽兜底 —— 即布局查询
 *    失效时组件依然可用(点选与滚动选值都不受影响)。
 *    另:@lynx-js/web-elements 在 scrollTop 恰好为 0 时会把 detail.scrollTop 算成
 *    -scrollHeight/2(负数),本组件对下标一律做 [0, len-1] 夹取,所以顶端一行仍然正确。
 * 6. 【没有上下渐变遮罩】源码 picker-view 的 mask-class="u-picker-view-mask" 是平台自带的
 *    上下渐变蒙层。Lynx 里要实现只能用绝对定位的渐变层盖住上下两块区域,而它会挡住
 *    下方行的点击 —— pointer-events:none 在 Web 端有效、原生端能否生效不确定,
 *    赌不起(与第 2 条"必须能点选"直接冲突)。故取消渐变遮罩,改用
 *    "选中行深色加粗、其余行浅色"来区分,视觉上等价于原生的中心高亮。
 *    (两条 0.5px 指示线仍带 pointer-events:none,即使不生效也只有 0.5px 高,挡不住点击。)
 * 7. 【国际化】源码 cancelText / confirmText 走 useLocale('uPicker.*'),lynx-uview 暂无 i18n,
 *    为空时回退中文「取消」/「确认」(与 locale/lang/zh-CN.ts 及官方文档默认值一致)。
 * 8. 【省市区数据】源码从 libs/util/{province,city,area} 引入;本项目不改动 src/uview/libs/,
 *    数据文件原样复制到本组件的 region/ 子目录(合计约 127KB,未超阈值,未做省份裁剪),
 *    见 region/index.ts 的说明。
 * 9. 【列下标 → 数据的对应关系】源码用 valueArr.splice(valueArr.length-1, 1, x) 这种
 *    "按 push 顺序倒推"的写法,并在 setDays / setAreas 里手写 index 0/1/2,
 *    当 params 只开了部分列(如 province=false, city=true)时会错位。
 *    本实现改为先算出当前启用的列 key 列表(timeKeys / regionKeys),
 *    再用 keys.indexOf(key) 定位列下标,行为在全开时与源码一致,部分开启时更正确。
 * 10. 【联动】源码用 watch(regionChange) 重置 citys/areas 引用、watch(yearAndMonth) 重算天数;
 *    本实现把 citysRef / areasRef 做成 computed(永远与 province/city 同步),
 *    天数在每次列变更时按 new Date(year, month, 0).getDate() 重算(闰年 2 月 = 29 天),
 *    并把越界的日/市/区下标夹回合法范围(等价于 picker-view 的自动收敛)。
 * 11. 【columnchange】源码把 e.detail.value 和 props.defaultSelector 逐项比较来猜是哪一列变了;
 *    本实现明确知道是哪一列被操作,直接 emit { column, index },载荷结构与源码一致。
 * 12. 【文字】Lynx 的 <text> 不继承父 view 的 color / font-size,所有文案(取消/标题/确认/
 *    每一行/年月日提示)都放在 <text> 里并把颜色字号写在 text 自身上;
 *    源码 .u-column-item 的 line-height 之类会竖切中文字形的写法一律不用。
 * 13. 【uni 专有能力去除】hover-class / hover-stay-time(按压态)、options(addGlobalClass /
 *    virtualHost / styleIsolation,小程序配置)、#ifdef APP-PLUS 的 nextTick+20ms 等待
 *    全部去掉;@touchmove.stop.prevent 写作 @touchmove.stop(Vue Lynx 的 .stop 会注册成
 *    Lynx 原生 catchEvent,.prevent 在 Lynx 中无实际作用)。
 * 14. 【细线】源码 .u-picker-header::after 用伪元素 + scaleY(0.5) 画分割线,Lynx 无伪元素,
 *    改为真实 border-bottom: 0.5px solid var(--u-border-color)。
 * 15. 【安全区】safe-area-inset-bottom 透传给 u-popup;Lynx 无安全区 API,实际不产生内边距。
 * 16. 【无内联 animation】本组件只用 transition/无关键帧动画,未向 src/uview/theme.css 追加 @keyframes。
 * 17. 源码里定义但从未被 watch 的 propsChange 计算属性已去掉(死代码);
 *     源码 provincesRef 只是 provinces 的一份拷贝,此处直接用 provinces。
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from '@mizar/vue'
import { $u } from '../../runtime'
import { PickerProps } from './types'
// 地区数据按需注册,不静态引入(Mizar 本地补丁,见 region/registry.ts)
import { pickerRegionData } from './region/registry'
import UPopup from '../u-popup/u-popup.vue'
import { Z_INDEX_POPUP } from '../u-popup/types'

const props = defineProps(PickerProps)

const emit = defineEmits(['update:modelValue', 'confirm', 'cancel', 'columnchange'])

/** 一列里的一行 */
interface PickerColumnItem {
  /** 主文案 */
  label: string
  /** 右侧的中文提示(年/月/日/时/分/秒),仅 time 模式且 show-time-tag 时有值 */
  tag?: string
}

/** 一列 */
interface PickerColumn {
  /** 列的稳定 key(用于 v-for) */
  key: string
  /** 列内所有行 */
  items: PickerColumnItem[]
}

/** time 模式的列 key */
type TimeKey = 'year' | 'month' | 'day' | 'hour' | 'minute' | 'second'
/** region 模式的列 key */
type RegionKey = 'province' | 'city' | 'area'

/* ============================== 状态 ============================== */

/** 传给 u-popup 的 v-model(u-popup 收到 :popup="false" 后不回写,关闭统一走 close) */
const popupValue = computed({
  get: () => props.modelValue,
  set: (val: boolean) => emit('update:modelValue', val),
})

/** 取消 / 确认 文案:源码走 i18n,此处为空时回退中文默认值 */
const getCancelText = computed(() => props.cancelText || '取消')
const getConfirmText = computed(() => props.confirmText || '确认')

/** 如果用户有传递 z-index 值,优先使用 */
const uZIndex = computed(() => (props.zIndex ? props.zIndex : Z_INDEX_POPUP))

// time 模式的各列数据与当前值(与源码同名)
const years = ref<number[]>([])
const months = ref<number[]>([])
const days = ref<number[]>([])
const hours = ref<number[]>([])
const minutes = ref<number[]>([])
const seconds = ref<number[]>([])
const year = ref(0)
const month = ref(0)
const day = ref(0)
const hour = ref(0)
const minute = ref(0)
const second = ref(0)

// region 模式的当前下标(与源码同名)
const province = ref(0)
const city = ref(0)
const area = ref(0)

/** 每一列当前选中的下标(与源码 valueArr 同名同义) */
const valueArr = ref<number[]>([])

/** 列是否还在滑动中(源码同名,用于把"确认"按钮置灰) */
const moving = ref(false)

/** 是否已经可以渲染各列(源码同名:等 init 完成后再渲染,避免拿不到默认值) */
const readyToRender = ref(false)

// 保存用户上次确认的值(如果用户从未确认过,则为 null)——与源码一致
const savedDefaultSelector = ref<number[] | null>(
  props.defaultSelector && props.defaultSelector.length ? (props.defaultSelector as number[]).slice() : null,
)
const savedDefaultTime = ref<string | null>(props.defaultTime ? props.defaultTime : null)
const savedDefaultRegion = ref<any[] | null>(
  props.defaultRegion && props.defaultRegion.length ? props.defaultRegion.slice() : null,
)

/* ============================== 尺寸 ============================== */

/** 选择区(u-picker-body)的 template ref,用于量真实高度 */
const bodyRef = ref<any>(null)
/** 各列 <scroll-view> 的 element 句柄(非响应式,只用于调 UI 方法) */
let columnRefs: any[] = []
/** 量到的行高(px);>0 表示有效 */
const measuredItemPx = ref(0)

/**
 * 可见行数(至少 1,且强制为奇数)。
 * 选中行必须正好居中,上下垫片各 (n-1)/2 行:n 为偶数时垫片会是半行,
 * 会让"滚动距离 = 下标 × 行高"这条换算差半行,故偶数一律进位成奇数。
 */
const visibleCount = computed(() => {
  const n = Math.max(1, Math.floor(Number(props.visibleItemCount) || 5))
  return n % 2 === 0 ? n + 1 : n
})
/** 选中行上/下各垫几行空白,保证首末项也能居中 */
const padCount = computed(() => (visibleCount.value - 1) / 2)
/** 行高(rpx) */
const itemRpx = computed(() => Number(props.itemHeight) || 100)


/** 兜底行高(px):item-height(rpx) 按 750 设计稿换算 */
const { toPx } = useCompatRpxGeometry()
const fallbackItemPx = computed(() => toPx(itemRpx.value))

/** 实际参与换算的行高(px):优先用量到的真实值 */
const itemHeightPx = computed(() => (measuredItemPx.value > 0 ? measuredItemPx.value : fallbackItemPx.value))

/* ============================== 列数据 ============================== */

/** time 模式下当前启用的列(顺序固定) */
const timeKeys = computed<TimeKey[]>(() => {
  const keys: TimeKey[] = []
  if (props.params.year) keys.push('year')
  if (props.params.month) keys.push('month')
  if (props.params.day) keys.push('day')
  if (props.params.hour) keys.push('hour')
  if (props.params.minute) keys.push('minute')
  if (props.params.second) keys.push('second')
  return keys
})

/** region 模式下当前启用的列(顺序固定) */
const regionKeys = computed<RegionKey[]>(() => {
  const keys: RegionKey[] = []
  if (props.params.province) keys.push('province')
  if (props.params.city) keys.push('city')
  if (props.params.area) keys.push('area')
  return keys
})

/** 当前省下的城市列表(源码用 watch 维护 citysRef,此处做成 computed,永远同步) */
const citysRef = computed(() => pickerRegionData().citys[province.value] || [])
/** 当前市下的区县列表 */
const areasRef = computed(() => (pickerRegionData().areas[province.value] || [])[city.value] || [])

/** time 模式每列的中文提示 */
const timeTagMap: Record<TimeKey, string> = {
  year: '年',
  month: '月',
  day: '日',
  hour: '时',
  minute: '分',
  second: '秒',
}

/** 取某个时间列的数据数组 */
function timeArrayOf(key: TimeKey): number[] {
  if (key === 'year') return years.value
  if (key === 'month') return months.value
  if (key === 'day') return days.value
  if (key === 'hour') return hours.value
  if (key === 'minute') return minutes.value
  return seconds.value
}

/** 取某个时间列当前选中的值 */
function timeValueOf(key: TimeKey): number {
  if (key === 'year') return year.value
  if (key === 'month') return month.value
  if (key === 'day') return day.value
  if (key === 'hour') return hour.value
  if (key === 'minute') return minute.value
  return second.value
}

/**
 * 渲染用的列数据(替代源码模板里四份 picker-view 分支)
 */
const columns = computed<PickerColumn[]>(() => {
  const list: PickerColumn[] = []
  if (props.mode === 'time') {
    for (const key of timeKeys.value) {
      const tag = props.showTimeTag ? timeTagMap[key] : ''
      const items = timeArrayOf(key).map(v => ({
        // 年份不补 0,其余(月日时分秒)小于 10 补 0,与源码模板一致
        label: key === 'year' ? String(v) : formatNumber(v),
        tag,
      }))
      list.push({ key, items })
    }
  } else if (props.mode === 'region') {
    for (const key of regionKeys.value) {
      const src = key === 'province' ? pickerRegionData().provinces : key === 'city' ? citysRef.value : areasRef.value
      list.push({ key, items: src.map(v => ({ label: v.label })) })
    }
  } else if (props.mode === 'selector') {
    const items = (props.range || []).map(item => ({ label: labelOf(item) }))
    list.push({ key: 'selector', items })
  } else if (props.mode === 'multiSelector') {
    ;(props.range || []).forEach((sub: any, index: number) => {
      const items = (Array.isArray(sub) ? sub : []).map((item: any) => ({ label: labelOf(item) }))
      list.push({ key: `multi-${index}`, items })
    })
  }
  return list
})

/**
 * 单列 / 多列模式下取某一项的显示文案。
 * 对应源码 getItemValue():元素是对象时取 range-key 指定的字段。
 */
function labelOf(item: any): string {
  const val = item !== null && typeof item === 'object' ? item[props.rangeKey] : item
  return val === undefined || val === null ? '' : String(val)
}

/* ============================== 样式 ============================== */

/** 弹层内容根(注意:它是 u-popup 插槽里的元素,不是组件根节点,scoped 样式正常生效) */
const pickerStyle = computed(() => $u.toStyle(props.customStyle))

/** 选择区:高度 = 行高 × 可见行数(默认 500rpx,与源码一致) */
const bodyStyle = computed(() => ({
  height: $u.addUnit(itemRpx.value * visibleCount.value),
}))

/** 列首尾的空白垫片高度 */
const spacerStyle = computed(() => ({
  height: $u.addUnit(itemRpx.value * padCount.value),
}))

/** 每一行的高度 */
const itemStyle = computed(() => ({
  height: $u.addUnit(itemRpx.value),
}))

/** 选中指示线:上面那条 */
const indicatorTopStyle = computed(() => ({
  top: $u.addUnit(itemRpx.value * padCount.value),
}))

/** 选中指示线:下面那条 */
const indicatorBottomStyle = computed(() => ({
  top: $u.addUnit(itemRpx.value * (padCount.value + 1)),
}))

/** 取消 / 确认 按钮文案颜色(Lynx 的 text 不继承父 view 颜色,必须写在 text 上) */
const cancelTextStyle = computed(() => ({ color: props.cancelColor }))
const confirmTextStyle = computed(() => ({ color: moving.value ? props.cancelColor : props.confirmColor }))

/* ============================== 工具函数(照抄源码) ============================== */

/** 小于10前面补0,用于月份,日期,时分秒等 */
function formatNumber(num: number | string): string {
  return Number(num) < 10 ? '0' + num : String(num)
}

/** 生成递进的数组 */
function generateArray(start: number | string, end: number | string): number[] {
  // 转为数值格式,否则用户给 end-year 等传递字符串值时,下面的 end+1 会导致字符串拼接
  const s = Number(start)
  let e = Number(end)
  e = e > s ? e : s
  return [...Array(e + 1).keys()].slice(s)
}

/** 获取数组中指定值的索引,找不到时回退 0(源码同名) */
function getIndex(arr: any[], val: any): number {
  const index = arr.indexOf(val)
  return index > -1 ? index : 0
}

/** 夹取到 [min, max] */
function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min
  if (max < min) return min
  return Math.max(min, Math.min(val, max))
}

/* ============================== 默认值(照抄源码) ============================== */

function getEffectiveDefaultSelector(): number[] {
  let res: number[] = []
  if (props.preserveSelection) {
    if (savedDefaultSelector.value && savedDefaultSelector.value.length) res = savedDefaultSelector.value.slice()
    else res = (props.defaultSelector as number[]) || [0]
  } else {
    if (props.defaultSelector && props.defaultSelector.length) res = props.defaultSelector as number[]
    else res = savedDefaultSelector.value ?? [0]
  }
  return res.slice()
}

function getEffectiveDefaultTime(): string {
  if (props.preserveSelection) return savedDefaultTime.value ?? props.defaultTime ?? ''
  return props.defaultTime || savedDefaultTime.value || ''
}

function getEffectiveDefaultRegion(): any[] {
  let res: any[] = []
  if (props.preserveSelection) {
    if (savedDefaultRegion.value && savedDefaultRegion.value.length) res = savedDefaultRegion.value.slice()
    else res = props.defaultRegion || []
  } else {
    if (props.defaultRegion && props.defaultRegion.length) res = props.defaultRegion.slice()
    else res = savedDefaultRegion.value ?? []
  }
  return res
}

/* ============================== 初始化 ============================== */

/**
 * 日期时间处理,初始化各时间字段(照抄源码 initTimeValue)
 */
function initTimeValue() {
  const effectiveTime = getEffectiveDefaultTime() || ''
  // 格式化时间:部分环境无法识别日期间的 "-" 间隔符号
  let fdate = effectiveTime.replace(/-/g, '/')
  fdate = fdate && fdate.indexOf('/') === -1 ? `2020/01/01 ${fdate}` : fdate
  const time = fdate ? new Date(fdate) : new Date()
  year.value = time.getFullYear()
  month.value = Number(time.getMonth()) + 1
  day.value = time.getDate()
  hour.value = time.getHours()
  minute.value = time.getMinutes()
  second.value = time.getSeconds()
}

/** 重算天数列(闰年 2 月 29 天由 Date 自动给出),并把 day 收敛到合法范围 */
function setDays() {
  // new Date(year, month, 0) 即"上个月的最后一天",闰年 2 月自动为 29
  const totalDays = new Date(year.value, month.value, 0).getDate()
  // 天数没变就不换数组引用,避免滚动过程中日期列被无谓地整列重建
  if (days.value.length !== totalDays) days.value = generateArray(1, totalDays)
  // 原来选中 3月31日,切到 2月后最大只有 29 天,需要把 day 拉回来
  if (day.value > days.value.length) day.value = days.value.length
}

/** 生成 time 模式的全部列数据 */
function initTimeColumns() {
  initTimeValue()
  years.value = generateArray(props.startYear, props.endYear)
  months.value = generateArray(1, 12)
  hours.value = generateArray(0, 23)
  minutes.value = generateArray(0, 59)
  seconds.value = generateArray(0, 59)
  setDays()
  valueArr.value = timeKeys.value.map(key => getIndex(timeArrayOf(key), timeValueOf(key)))
}

/** 生成 region 模式的全部列数据(对应源码 setProvinces / setCitys / setAreas) */
function initRegionColumns() {
  const useCode = props.areaCode.length > 0
  const effRegion = useCode ? props.areaCode : getEffectiveDefaultRegion()

  // 省
  let p = 0
  const pTarget = effRegion && effRegion.length > 0 ? effRegion[0] : undefined
  if (pTarget !== undefined) {
    pickerRegionData().provinces.forEach((v, k) => {
      if (useCode ? v.value === pTarget : v.label === pTarget) p = k
    })
  }
  province.value = clamp(p, 0, pickerRegionData().provinces.length - 1)

  // 市
  let c = 0
  const cTarget = effRegion && effRegion.length > 1 ? effRegion[1] : undefined
  if (cTarget !== undefined) {
    citysRef.value.forEach((v, k) => {
      if (useCode ? v.value === cTarget : v.label === cTarget) c = k
    })
  }
  city.value = clamp(c, 0, citysRef.value.length - 1)

  // 区
  let a = 0
  const aTarget = effRegion && effRegion.length > 2 ? effRegion[2] : undefined
  if (aTarget !== undefined) {
    areasRef.value.forEach((v, k) => {
      if (useCode ? v.value === aTarget : v.label === aTarget) a = k
    })
  }
  area.value = clamp(a, 0, areasRef.value.length - 1)

  valueArr.value = regionKeys.value.map(key =>
    key === 'province' ? province.value : key === 'city' ? city.value : area.value,
  )
}

/**
 * 初始化 picker 各列数据(对应源码 init)
 */
function init() {
  if (props.mode === 'time') {
    initTimeColumns()
  } else if (props.mode === 'region') {
    initRegionColumns()
  } else if (props.mode === 'selector' || props.mode === 'multiSelector') {
    valueArr.value = getEffectiveDefaultSelector()
  }
  clampValueArr()
}

/** 把各列下标夹到合法范围(列数或列长度变化后调用) */
function clampValueArr() {
  const cols = columns.value
  const arr: number[] = []
  for (let i = 0; i < cols.length; i++) {
    const len = cols[i].items.length
    const raw = Number(valueArr.value[i])
    arr.push(len > 0 ? clamp(Number.isFinite(raw) ? raw : 0, 0, len - 1) : 0)
  }
  valueArr.value = arr
}

/* ============================== 滚动定位 ============================== */

/** 绑定到各列 <scroll-view> 的 scroll-top 属性(Web 端受控滚动) */
const columnScrollTop = ref<number[]>([])
/** 程序化滚动期间忽略 scroll 事件的开关(非响应式) */
let suppressed: boolean[] = []
/** 每列的"滚动停止"判定定时器 */
let snapTimers: Array<ReturnType<typeof setTimeout> | null> = []
/** 每列解除 suppressed 的定时器 */
let releaseTimers: Array<ReturnType<typeof setTimeout> | null> = []
/** 打开/布局稳定后重新对齐位置的定时器 */
let syncTimers: ReturnType<typeof setTimeout>[] = []

/** 收集列的 element 句柄 */
function setColumnRef(el: any, index: number) {
  if (el) columnRefs[index] = el
}

/**
 * 量选择区真实高度,推出行高像素值。
 * 失败时保持 measuredItemPx = 0,换算走 fallbackItemPx(组件仍可用)。
 */
function measure() {
  const expected = fallbackItemPx.value, rows = visibleCount.value
  const el = bodyRef.value
  if (!el || typeof el.invoke !== 'function') return
  try {
    const query = el.invoke({
      method: 'boundingClientRect',
      params: {},
      success: (res: any) => {
        const data = res && res.height === undefined && res.data ? res.data : res
        const h = Number(data?.height)
        if (h > 0 && expected === fallbackItemPx.value && rows === visibleCount.value) measuredItemPx.value = h / rows
      },
      fail: () => {
        // 查询失败:保持 0,走 rpx→px 兜底换算
      },
    })
    if (query && typeof query.exec === 'function') query.exec()
  } catch {
    // 运行时不支持 UI 方法调用时忽略
  }
}

/**
 * 写 scroll-top 属性。
 * Web 端只在属性值变化时才会重新滚动,故目标位置相同时抖动 0.01px 强制触发。
 */
function setColumnScrollTopAttr(index: number, px: number) {
  const arr = columnScrollTop.value.slice()
  while (arr.length < index + 1) arr.push(0)
  arr[index] = arr[index] === px ? px + 0.01 : px
  columnScrollTop.value = arr
}

/**
 * 把某一列滚动到指定行。
 * 双保险:受控的 scroll-top 属性(Web)+ scrollTo UI 方法(原生 / Web 都支持)。
 */
function scrollColumnTo(index: number, row: number, smooth: boolean) {
  const px = Math.max(0, row * itemHeightPx.value)
  // 程序化滚动期间忽略 scroll 回调,避免与用户操作互相打架
  suppressed[index] = true
  if (releaseTimers[index]) clearTimeout(releaseTimers[index] as ReturnType<typeof setTimeout>)
  releaseTimers[index] = setTimeout(
    () => {
      suppressed[index] = false
      releaseTimers[index] = null
    },
    smooth ? 420 : 160,
  )

  setColumnScrollTopAttr(index, px)

  const el = columnRefs[index]
  if (!el || typeof el.invoke !== 'function') return
  try {
    const query = el.invoke({
      method: 'scrollTo',
      params: { offset: px, smooth },
      success: () => {},
      fail: () => {
        // 宿主未实现 scrollTo:Web 端仍有 scroll-top 属性兜底
      },
    })
    if (query && typeof query.exec === 'function') query.exec()
  } catch {
    // 运行时不支持 UI 方法调用时忽略
  }
}

/** 把所有列滚到各自选中行(except 用于跳过正在被用户拖动的那一列) */
function applyAllScroll(smooth: boolean, except = -1) {
  for (let i = 0; i < columns.value.length; i++) {
    if (i === except) continue
    scrollColumnTo(i, Number(valueArr.value[i]) || 0, smooth)
  }
}

/** 清理"布局稳定后重新对齐"的定时器 */
function clearSyncTimers() {
  syncTimers.forEach(t => clearTimeout(t))
  syncTimers = []
}

/**
 * 打开后重新量尺寸并把各列滚到位。
 * 首帧布局未必完成,故 nextTick 之后再补两次。
 */
function scheduleScrollSync() {
  clearSyncTimers()
  nextTick(() => {
    measure()
    applyAllScroll(false)
  })
  syncTimers.push(
    setTimeout(() => {
      measure()
      applyAllScroll(false)
    }, 60),
  )
  syncTimers.push(
    setTimeout(() => {
      measure()
      applyAllScroll(false)
    }, 300),
  )
}

/* ============================== 选中变更 ============================== */

/**
 * time 模式:把 valueArr 的下标同步到 year/month/day/... 上,并处理天数联动。
 */
function applyTimeIndices() {
  const keys = timeKeys.value
  const readIndex = (key: TimeKey) => {
    const i = keys.indexOf(key)
    if (i < 0) return -1
    const raw = Number(valueArr.value[i])
    return Number.isFinite(raw) ? raw : 0
  }

  // 年、月要先定下来,天数依赖它们
  const yi = readIndex('year')
  if (yi >= 0 && years.value.length) year.value = years.value[clamp(yi, 0, years.value.length - 1)]
  const mi = readIndex('month')
  if (mi >= 0 && months.value.length) month.value = months.value[clamp(mi, 0, months.value.length - 1)]
  setDays()

  const di = readIndex('day')
  if (di >= 0 && days.value.length) day.value = days.value[clamp(di, 0, days.value.length - 1)]
  const hi = readIndex('hour')
  if (hi >= 0 && hours.value.length) hour.value = hours.value[clamp(hi, 0, hours.value.length - 1)]
  const mni = readIndex('minute')
  if (mni >= 0 && minutes.value.length) minute.value = minutes.value[clamp(mni, 0, minutes.value.length - 1)]
  const si = readIndex('second')
  if (si >= 0 && seconds.value.length) second.value = seconds.value[clamp(si, 0, seconds.value.length - 1)]

  // 回写(某些列可能被 clamp 修正过,如 1月31日 → 2月只有 28/29 天)
  valueArr.value = keys.map(key => getIndex(timeArrayOf(key), timeValueOf(key)))
}

/**
 * region 模式:把 valueArr 的下标同步到 province/city/area 上,并做三级联动收敛。
 */
function applyRegionIndices() {
  const keys = regionKeys.value
  const readIndex = (key: RegionKey) => {
    const i = keys.indexOf(key)
    if (i < 0) return -1
    const raw = Number(valueArr.value[i])
    return Number.isFinite(raw) ? raw : 0
  }

  const pi = readIndex('province')
  if (pi >= 0) province.value = clamp(pi, 0, pickerRegionData().provinces.length - 1)
  // citysRef 依赖 province,必须等 province 定了再夹 city
  const ci = readIndex('city')
  city.value = clamp(ci >= 0 ? ci : city.value, 0, Math.max(0, citysRef.value.length - 1))
  const ai = readIndex('area')
  area.value = clamp(ai >= 0 ? ai : area.value, 0, Math.max(0, areasRef.value.length - 1))

  valueArr.value = keys.map(key =>
    key === 'province' ? province.value : key === 'city' ? city.value : area.value,
  )
}

/**
 * 提交某一列的新下标。
 * @param index 列下标
 * @param row 该列选中的行
 * @param fromScroll 是否来自滚动(来自滚动时不再回滚该列自身,避免和手指打架)
 */
function commitColumnIndex(index: number, row: number, fromScroll: boolean) {
  const before = valueArr.value.slice()
  const arr = before.slice()
  arr[index] = row
  valueArr.value = arr

  if (props.mode === 'time') applyTimeIndices()
  else if (props.mode === 'region') applyRegionIndices()
  else if (props.mode === 'multiSelector' && before[index] !== row) {
    // 与源码载荷一致:{ column, index }
    emit('columnchange', { column: index, index: row })
  }

  const after = valueArr.value
  nextTick(() => {
    for (let i = 0; i < after.length; i++) {
      if (i === index) {
        // 点选时把当前列也吸附到该行;滚动时交给手指/吸附定时器
        if (!fromScroll) scrollColumnTo(i, Number(after[i]) || 0, true)
        continue
      }
      // 联动导致下标被修正的列才需要重新滚动
      if (after[i] !== before[i]) scrollColumnTo(i, Number(after[i]) || 0, true)
    }
  })
}

/**
 * 点击某一行直接选中(Lynx 下的主通路,见文件头差异说明 2)
 */
function onItemTap(index: number, row: number) {
  moving.value = false
  if (snapTimers[index]) {
    clearTimeout(snapTimers[index] as ReturnType<typeof setTimeout>)
    snapTimers[index] = null
  }
  commitColumnIndex(index, row, false)
}

/**
 * 从 Lynx scroll-view 的 @scroll 事件里取纵向滚动距离(px)。
 * 不同宿主字段名略有出入,按 scrollTop → scrollY → scrollOffset → offset 顺序兼容取值。
 */
function readScrollTop(e: any): number {
  const detail = (e && e.detail) || {}
  let raw = detail.scrollTop
  if (raw === undefined) raw = detail.scrollY
  if (raw === undefined) raw = detail.scrollOffset
  if (raw === undefined) raw = detail.offset
  const n = Number(raw)
  return Number.isFinite(n) ? n : 0
}

/**
 * 列滚动中:实时把 scrollTop 换算成选中行,并安排"滚动停止"后的吸附。
 */
function onColumnScroll(index: number, e: any) {
  if (suppressed[index]) return
  const len = columns.value[index] ? columns.value[index].items.length : 0
  if (len <= 0) return
  const unit = itemHeightPx.value
  if (!(unit > 0)) return

  moving.value = true
  // Web 端 scrollTop 恰为 0 时会上报一个大负数,统一夹取即可(见文件头差异说明 5)
  const row = clamp(Math.round(readScrollTop(e) / unit), 0, len - 1)
  if (row !== Number(valueArr.value[index])) commitColumnIndex(index, row, true)

  if (snapTimers[index]) clearTimeout(snapTimers[index] as ReturnType<typeof setTimeout>)
  snapTimers[index] = setTimeout(() => {
    snapTimers[index] = null
    moving.value = false
    // 吸附到整行
    scrollColumnTo(index, Number(valueArr.value[index]) || 0, true)
  }, Number(props.scrollSnapDelay) || 160)
}

/* ============================== 结果 / 关闭 ============================== */

/** 获取时间戳(秒),照抄源码 getTimestamp */
function getTimestamp(): number {
  // yyyy-mm-dd 为安卓写法,不支持 iOS,需要使用 "/" 分隔,才能二者兼容
  const time = `${year.value}/${month.value}/${day.value} ${hour.value}:${minute.value}:${second.value}`
  return new Date(time).getTime() / 1000
}

/** 关闭 picker 弹窗 */
function close() {
  // 父级收起或已确认后，退场完成的 close 不能再次回写。
  if (!props.modelValue) return
  emit('update:modelValue', false)
}

/**
 * 用户点击确定/取消按钮,获取结果(照抄源码 getResult)
 * @param event 事件名 confirm | cancel
 */
function getResult(event: 'confirm' | 'cancel') {
  if (!props.modelValue) return
  let result: any = {}
  // 只返回用户在 params 中配置了为 true 的字段
  if (props.mode === 'time') {
    if (props.params.year) result.year = formatNumber(year.value || 0)
    if (props.params.month) result.month = formatNumber(month.value || 0)
    if (props.params.day) result.day = formatNumber(day.value || 0)
    if (props.params.hour) result.hour = formatNumber(hour.value || 0)
    if (props.params.minute) result.minute = formatNumber(minute.value || 0)
    if (props.params.second) result.second = formatNumber(second.value || 0)
    if (props.params.timestamp) result.timestamp = getTimestamp()
  } else if (props.mode === 'region') {
    if (props.params.province) result.province = pickerRegionData().provinces[province.value]
    if (props.params.city) result.city = citysRef.value[city.value]
    if (props.params.area) result.area = areasRef.value[area.value]
  } else {
    // 单列 / 多列选择器,直接返回选中下标数组
    result = valueArr.value.slice()
  }

  // 保存用户确认的选择作为下次默认值
  if (event === 'confirm') {
    if (props.mode === 'time') {
      const pad = (n: number) => (n < 10 ? '0' + n : '' + n)
      let timeStr = `${year.value}-${pad(month.value)}-${pad(day.value)}`
      if (props.params.hour) {
        timeStr += ` ${pad(hour.value)}:${pad(minute.value)}` + (props.params.second ? `:${pad(second.value)}` : '')
      }
      savedDefaultTime.value = timeStr
    } else if (props.mode === 'region') {
      const arr: any[] = []
      const provinceItem = pickerRegionData().provinces[province.value]
      const prov = provinceItem ? provinceItem.label : undefined
      const cit = citysRef.value[city.value] ? citysRef.value[city.value].label : undefined
      const are = areasRef.value[area.value] ? areasRef.value[area.value].label : undefined
      if (prov !== undefined) arr.push(prov)
      if (cit !== undefined) arr.push(cit)
      if (are !== undefined) arr.push(are)
      savedDefaultRegion.value = arr
    } else {
      savedDefaultSelector.value = valueArr.value.slice()
    }
  }

  emit(event, result)
  close()
}

/* ============================== 生命周期 / 监听 ============================== */

watch(
  () => props.modelValue,
  n => {
    if (n) {
      // 同步 init(),确保各列数据在渲染前就填充完毕
      init()
      readyToRender.value = true
      scheduleScrollSync()
    } else {
      readyToRender.value = false
      moving.value = false
      clearSyncTimers()
      // 各列节点即将被移除,丢弃句柄(下次打开会重新收集),避免对已卸载节点调 UI 方法
      columnRefs = []
    }
  },
)

// 外部动态修改默认值时,preserveSelection=false 则把外部值视为新的默认值并立即生效
watch(
  () => props.defaultSelector,
  n => {
    if (props.preserveSelection) return
    savedDefaultSelector.value = n && n.length ? (n as number[]).slice() : null
    if (props.modelValue) {
      init()
      scheduleScrollSync()
    }
  },
  { deep: true },
)

watch(
  () => props.defaultTime,
  n => {
    if (props.preserveSelection) return
    savedDefaultTime.value = n || null
    if (props.modelValue) {
      init()
      scheduleScrollSync()
    }
  },
)

watch(
  () => props.defaultRegion,
  n => {
    if (props.preserveSelection) return
    savedDefaultRegion.value = n && n.length ? n.slice() : null
    if (props.modelValue) {
      init()
      scheduleScrollSync()
    }
  },
  { deep: true },
)

// 列数 / 列长度变化(如 multiSelector 联动改了 range、params 改了列)后收敛下标并重新对齐
watch(
  () => columns.value.map(c => c.items.length).join(','),
  () => {
    clampValueArr()
    if (props.modelValue) scheduleScrollSync()
  },
)

// 行高 / 可见行数变化后重新量尺寸
watch(
  () => [fallbackItemPx.value, visibleCount.value],
  () => {
    measuredItemPx.value = 0
    if (props.modelValue) scheduleScrollSync()
  },
)

onMounted(() => {
  init()
  if (props.modelValue) {
    readyToRender.value = true
    scheduleScrollSync()
  }
})

onUnmounted(() => {
  clearSyncTimers()
  snapTimers.forEach(t => t && clearTimeout(t))
  releaseTimers.forEach(t => t && clearTimeout(t))
  snapTimers = []
  releaseTimers = []
  suppressed = []
  columnRefs = []
})
</script>

<template>
  <UPopup
    v-model="popupValue"
    mode="bottom"
    length="auto"
    :popup="false"
    :mask-close-able="maskCloseAble"
    :safe-area-inset-bottom="safeAreaInsetBottom"
    :z-index="uZIndex"
    :custom-class="customClass"
    @close="close"
  >
    <MzCompatView class="u-datetime-picker" :style="pickerStyle">
      <!-- 顶部:取消 / 标题 / 确认 -->
      <MzCompatView class="u-picker-header" @touchmove.stop>
        <MzCompatView class="u-btn-picker u-btn-picker--tips" @tap="getResult('cancel')">
          <MzCompatText class="u-btn-picker__text" :style="cancelTextStyle">{{ getCancelText }}</MzCompatText>
        </MzCompatView>
        <MzCompatView class="u-picker__title">
          <slot name="title">
            <MzCompatText class="u-picker__title-text">{{ title }}</MzCompatText>
          </slot>
        </MzCompatView>
        <MzCompatView class="u-btn-picker u-btn-picker--primary" @tap.stop="getResult('confirm')">
          <MzCompatText class="u-btn-picker__text" :style="confirmTextStyle">{{ getConfirmText }}</MzCompatText>
        </MzCompatView>
      </MzCompatView>

      <!-- 选择区:每列一个 scroll-view,两条横线标出选中行 -->
      <MzCompatView ref="bodyRef" class="u-picker-body" :style="bodyStyle">
        <template v-if="readyToRender">
          <MzCompatScroll
            v-for="(column, columnIndex) in columns"
            :key="column.key"
            :ref="(el: unknown) => setColumnRef(el, columnIndex)"
            class="u-picker__column"
            scroll-orientation="vertical"
            :scroll-bar-enable="false"
            :scroll-top="columnScrollTop[columnIndex]"
            @scroll="onColumnScroll(columnIndex, $event)"
          >
            <!-- 顶部垫片:让第一项也能停到正中 -->
            <MzCompatView class="u-picker__spacer" :style="spacerStyle" />
            <MzCompatView
              v-for="(item, itemIndex) in column.items"
              :key="itemIndex"
              class="u-column-item"
              :style="itemStyle"
              @tap="onItemTap(columnIndex, itemIndex)"
            >
              <MzCompatText
                class="u-column-item__text"
                :class="valueArr[columnIndex] === itemIndex ? 'u-column-item__text--active' : ''"
                >{{ item.label }}</MzCompatText
              >
              <MzCompatText
                v-if="item.tag"
                class="u-text"
                :class="valueArr[columnIndex] === itemIndex ? 'u-text--active' : ''"
                >{{ item.tag }}</MzCompatText
              >
            </MzCompatView>
            <!-- 底部垫片:让最后一项也能停到正中 -->
            <MzCompatView class="u-picker__spacer" :style="spacerStyle" />
          </MzCompatScroll>
        </template>

        <!-- 选中指示线(两条 1px 细线,不做整行覆盖层,以免挡住行的点击) -->
        <MzCompatView class="u-picker__indicator" :style="indicatorTopStyle" />
        <MzCompatView class="u-picker__indicator" :style="indicatorBottomStyle" />
      </MzCompatView>
    </MzCompatView>
  </UPopup>
</template>

<style scoped>
/* 说明:本组件的模板根是 <UPopup>,真正的根元素由 u-popup 渲染并已在其内部内联样式;
   下面这些元素都是本组件模板里创建的弹层内容(非组件根节点),scoped 样式正常生效。
   动态尺寸(行高/垫片/指示线位置)一律经 $u.addUnit() 内联,JS 里不出现手写 'Nrpx'。
   本组件无内联 animation,无需向 src/uview/theme.css 追加 @keyframes。 */

.u-datetime-picker {
  display: flex;
  flex-direction: column;
  position: relative;
  background-color: var(--u-bg-white);
}

/* 顶部条 */
.u-picker-header {
  display: flex;
  flex-direction: row;
  width: 100%;
  min-height: 90rpx;
  justify-content: space-between;
  align-items: center;
  background-color: var(--u-bg-white);
  position: relative;
  /* 对应源码 .u-picker-header::after(伪元素细线),Lynx 无伪元素,改为真实 border */
  border-bottom: 0.5px solid var(--u-border-color);
}

.u-btn-picker {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  min-width: 150rpx;
  padding: 20rpx 30rpx;
}

.u-btn-picker__text {
  font-size: 30rpx;
  text-align: center;
}

.u-picker__title {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  flex: 1;
  overflow: hidden;
}

/* 标题:对应源码全局类 u-line-1,Lynx 无 -webkit-line-clamp,用 text-maxline + 省略号 */
.u-picker__title-text {
  max-width: 100%;
  font-size: 30rpx;
  color: var(--u-content-color);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-maxline: 1;
}

/* 选择区:高度由 bodyStyle 内联(行高 × 可见行数) */
.u-picker-body {
  display: flex;
  flex-direction: row;
  position: relative;
  width: 100%;
  overflow: hidden;
  background-color: var(--u-bg-white);
}

/* 每一列 */
.u-picker__column {
  flex: 1;
  height: 100%;
}

/* 列首尾的空白垫片:高度由 spacerStyle 内联 */
.u-picker__spacer {
  display: flex;
  flex-direction: column;
}

/* 每一行:高度由 itemStyle 内联 */
.u-column-item {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  padding-left: 8rpx;
  padding-right: 8rpx;
  overflow: hidden;
}

/* 行文字:未选中的行用浅色,替代源码 picker-view 自带的上下渐变遮罩 */
.u-column-item__text {
  max-width: 100%;
  font-size: 32rpx;
  color: var(--u-tips-color);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-maxline: 1;
}

.u-column-item__text--active {
  color: var(--u-main-color);
  font-weight: 500;
}

/* 年 / 月 / 日 等中文提示 */
.u-text {
  font-size: 24rpx;
  color: var(--u-tips-color);
  padding-left: 8rpx;
}

.u-text--active {
  color: var(--u-main-color);
}

/* 选中指示线:top 由 indicatorTopStyle / indicatorBottomStyle 内联 */
.u-picker__indicator {
  position: absolute;
  left: 0;
  right: 0;
  height: 0.5px;
  background-color: var(--u-border-color);
  /* Web 端保证细线不吃掉点击;原生端不识别该属性会忽略,细线只有 0.5px 也基本挡不住 */
  pointer-events: none;
}
</style>
