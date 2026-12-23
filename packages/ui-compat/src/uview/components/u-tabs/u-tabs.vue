<script setup lang="ts">
import { useCompatRpxGeometry } from '../../../use-rpx-geometry.ts'
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatScroll from '../../../primitives/MzCompatScroll.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * tabs 标签 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 该组件是一个 tabs 标签组件,在标签多的时候可以配置为左右滑动,标签少的时候可以禁止滑动。
 *              该组件的一个特点是配置为滚动模式时,激活的 tab 会自动移动到组件的中间位置。
 * @tutorial https://uviewpro.cn/zh/components/tabs.html
 * @property {Boolean} is-scroll tabs 是否可以左右拖动(默认true)
 * @property {Array} list 标签数组,元素为对象,如 [{name: '推荐'}]
 * @property {String | Number} current 指定哪个 tab 为激活状态(默认0)
 * @property {String | Number} height 导航栏的高度,单位rpx(默认80)
 * @property {String | Number} font-size tab 文字大小,单位rpx(默认30)
 * @property {String | Number} duration 滑块移动一次所需的时间,单位秒(默认0.5)
 * @property {String} active-color 滑块和激活 tab 文字的颜色(默认var(--u-type-primary))
 * @property {String} inactive-color 未激活 tab 文字颜色(默认var(--u-main-color))
 * @property {String | Number} bar-width 滑块宽度,单位rpx(默认40)
 * @property {String | Number} bar-height 滑块高度,单位rpx(默认6)
 * @property {Object} bar-style 底部滑块的样式,对象形式
 * @property {Boolean} show-bar 是否显示底部的滑块(默认true)
 * @property {Object} active-item-style 活动 tab item 的样式,对象形式
 * @property {String | Number} item-width 标签的宽度,单位rpx(默认auto)
 * @property {String | Number} gutter 单个 tab 标签的左右内边距,单位rpx(默认30)
 * @property {String} bg-color tabs 导航栏的背景颜色(默认var(--u-bg-white))
 * @property {String} name 组件内部读取的 list 参数中的属性名(tab 名称)(默认name)
 * @property {String} count 组件内部读取的 list 参数中的属性名(badge 徽标数)(默认count)
 * @property {Array} offset 设置 badge 徽标数的位置偏移,格式为 [x, y],单位rpx(默认[5, 20])
 * @property {Boolean} is-dot 徽标是否只显示为一个小圆点(默认false)
 * @property {Boolean} bold 激活选项的字体是否加粗(默认true)
 * @property {String | Number} tabs-width 【Lynx 新增】可视区宽度兜底值,单位rpx(默认750,见 types.ts)
 * @event {Function} change 切换标签时触发，回调参数为标签索引
 * @event {Function} reselect 再次点击当前标签时触发，不改变已选索引
 * @example <UTabs :list="list" v-model:current="current" />
 * @example <UTabs :list="list" :current="current" @change="onChange" />
 *
 * Lynx 适配(与 uview-pro 0.6.15 源码的差异清单):
 * 1. 【根节点样式内联】Lynx 组件根元素挂的是父级作用域的 l-css-id,自身 scoped 的 .u-tabs
 *    对根节点一律不生效;故根节点的 display/flex-direction/width/overflow/背景色全部内联进
 *    rootStyle,customStyle 放最后(允许使用方覆盖)。模板保留 u-tabs 类名便于父作用域覆盖。
 * 2. 【无布局查询 API】源码用 $u.getRect() + uni.createSelectorQuery() 拿 tabs 与各 tab 的
 *    rect;Lynx 没有等价 API,改为给根节点、滑块、每个 tab item 挂 template ref,用
 *    el.invoke({ method: 'boundingClientRect' }).exec() 逐个量(见 measureRect / measureItems)。
 *    另外源码用「item.left - parent.left」算偏移,量测时机一旦落在滚动动画中就会算错;
 *    此处只取各 item 的 width,偏移量由前面各项宽度累加得到(items 在一行内首尾相接),
 *    与 scroll-view 的当前滚动位置完全无关,更稳。
 * 3. 【测不到时的兜底】量测失败 / 宿主不支持 UI 方法时,组件仍然可用:
 *    - 显式传了 item-width(数值)→ 直接用它作为每项宽度;
 *    - is-scroll 为 false(等分模式)→ 可视区宽 ÷ 可见项数,与实际布局完全一致;
 *    - is-scroll 为 true(滚动模式)→ 按「字符数 × 字号 + 左右 gutter」估算每项宽度
 *      (CJK/全角按 1 个字号宽,ASCII 按 0.55,与 u-row-notice 的估算口径一致)。
 *    可视区宽优先用量到的根节点宽度,量不到时用新增的 tabs-width(rpx,默认 750 满屏)换算。
 * 4. 【文字样式下沉到 text】Lynx 的 <text> 不继承父 view 的 color/font-size,源码写在
 *    tab item(view)上的 font-size / color / font-weight 全部改写到内层 <text> 上;
 *    源码用 line-height = height 做垂直居中,Lynx 的 view 不支持 line-height,
 *    改为 item 上 display:flex + align-items:center 居中(效果等价,且不会竖切中文字形)。
 *    相应地 active-item-style 会被拆分:文字相关的键(color、font-size、font-weight、
 *    letter-spacing、text-align 等)下发给 <text>,其余(transform、background 等)
 *    留在 item 容器上。
 * 5. 【滑块定位】源码 transform 为 translate(Xpx, -100%),配合 bottom:0 会让滑块离底部
 *    还差自身一个高度(视觉上悬空);此处保留 bottom:0 只做 translateX,滑块紧贴 tabs 底部。
 *    滑块圆角源码写的是 `${barHeight/2}px`(把 rpx 数值当 px 用),此处经 $u.addUnit() 按
 *    rpx 语义换算,双端一致。
 * 6. 【滚动定位】源码给 scroll-view 传 :scroll-left 来把活动 tab 移到可视区中间;
 *    Lynx 的 <scroll-view> 没有 scroll-left / scroll-top 这类"受控"属性
 *    (只有 initial-scroll-offset 这种只生效一次的初始值),横向滚动用
 *    scroll-orientation="horizontal"(替代 uni 的 scroll-x),滚动位置只能靠
 *    元素 ref 的 invoke({ method: 'scrollTo', params: { offset, smooth } }).exec()。
 *    故此处改为:目标偏移由 computed 算出,变化时调用 scrollTo 主动滚动;
 *    首次定位不加动画,之后 smooth。宿主不支持该 UI 方法时静默降级为"不自动居中"
 *    (手指仍可左右拖动,组件功能不受影响)。
 *    is-scroll 为 false 时下发 enable-scroll={false} 关闭拖动(此时内容宽度本就等于
 *    可视宽度,没有可滚动空间)。
 * 7. 【v-model 支持】源码只有受控写法(:current + @change)。此处在 change 之外额外 emit
 *    update:current,使 v-model:current 也能用;不传任何绑定时行为与源码一致(不自动切换)。
 * 8. 【隐藏项】源码用 .u-tab-item-hidden{display:none};此处把 display:'none' 直接写进
 *    item 的内联样式(item 的布局本来就是内联下发的),并让它在宽度累加中按 0 计。
 * 9. 伪元素 / ::-webkit-scrollbar 隐藏 / #ifdef 平台分支 / options(virtualHost 等小程序配置)
 *    全部去掉;源码隐藏滚动条的那一堆平台补丁,在 Lynx 上等价于给 scroll-view
 *    下发 scroll-bar-enable={false}(该属性默认为 true)。
 * 10. 过渡只用 transition(无 animation),因此无需向 src/uview/theme.css 追加 @keyframes。
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from '@mizar/vue'
import { $u } from '../../runtime'
import { mz } from '@mizar/core'
import { TabsProps } from './types'
import UBadge from '../u-badge/u-badge.vue'

const props = defineProps(TabsProps)

const emit = defineEmits<{
  (e: 'change', index: number): void
  (e: 'reselect', index: number): void
  (e: 'update:current', index: number): void
}>()

/** 根节点 ref:量组件可视区宽度 */
const rootRef = ref<any>(null)
/** 横向滚动容器 ref:量宽度 + 调用 scrollTo 做自动居中 */
const scrollRef = ref<any>(null)
/** 滑块 ref:量滑块真实宽度(用于居中,避免 rpx→px 估算误差) */
const barRef = ref<any>(null)
/** 各 tab item 的元素引用(普通数组,不需要响应式) */
let itemRefs: any[] = []

/** 组件可视区宽度(px),0 表示尚未量到 */
const componentWidthPx = ref(0)
/** 滑块实测宽度(px),0 表示尚未量到 */
const barMeasuredPx = ref(0)
/** 各 tab 实测宽度(px);长度与 list 一致且至少有一项 > 0 才算有效 */
const measuredWidthsPx = ref<number[]>([])

/** 组件内部持有的当前索引(与源码一致:由 props.current 驱动,点击只发事件) */
const currentIndex = ref<number>(Number(props.current) || 0)
/** 滑块第一次移动时(页面刚生成时)无需动画,否则给人怪异的感觉 */
const barFirstTimeMove = ref(true)

/** 定时器集合,onUnmounted 统一清理 */
let timers: ReturnType<typeof setTimeout>[] = []
let disposed = false

const { ordinary, full, toPx: rpx2px } = useCompatRpxGeometry()
let geometryVersion = 0

// Android 非滚动的标准等分行：根宽已知后，flex 分配和滑块宽度都可直接算出。
// 自定义容器、定宽项、非 rpx 滑块仍需原生测量。
const equalRow = computed(() => {
  // #ifdef APP-ANDROID
  if (!props.isScroll && props.itemWidth === 'auto' && !props.customClass &&
      typeof props.customStyle === 'object' &&
      Object.keys(props.customStyle ?? {}).every(key => key === 'width') &&
      !Object.keys(props.barStyle ?? {}).length && !Object.keys(props.activeItemStyle ?? {}).length &&
      /^\d+(?:\.\d+)?(?:rpx)?$/.test(String(props.barWidth))) return true
  // #endif
  return false
})

/** 把可能是 '40' / 40 / '40rpx' 的尺寸取成数值(rpx),非数值返回 0 */
function toRpxNumber(value?: string | number): number {
  if (value === undefined || value === null || value === '') return 0
  const matched = /^(-?\d+(?:\.\d+)?)/.exec(String(value).trim())
  return matched ? Number(matched[1]) : 0
}

/**
 * 估算一段文本的宽度(单位 rpx)。
 * CJK/全角字符按 1 个字号宽,其余(ASCII 字母数字标点)按 0.55 个字号宽。
 * 口径与 u-row-notice 保持一致。
 */
function estimateTextWidthRpx(text: string, fontSizeRpx: number): number {
  let units = 0
  for (let i = 0; i < text.length; i++) {
    units += text.charCodeAt(i) > 0x2e80 ? 1 : 0.55
  }
  return units * fontSizeRpx
}

/** 读取某一项的标签名(键名由 name 属性决定,与源码一致) */
function itemName(item: Record<string, any>): string {
  const value = item[props.name] || item['name']
  return value === undefined || value === null ? '' : String(value)
}

/** 读取某一项的徽标数(键名由 count 属性决定,与源码一致) */
function itemCount(item: Record<string, any>): string | number {
  return item[props.count] || item['count'] || 0
}

/** 限制在 [0, list.length - 1] 内的安全索引 */
const activeIndex = computed(() => {
  const max = props.list.length - 1
  if (max < 0) return 0
  const index = Number(currentIndex.value)
  if (!Number.isFinite(index)) return 0
  return Math.min(Math.max(0, Math.round(index)), max)
})

/** 可视区宽度(px):优先用量到的真实宽度,否则按 tabs-width(rpx)换算 */
const containerPx = computed(() => {
  if (componentWidthPx.value > 0) return componentWidthPx.value
  const rpx = toRpxNumber(props.tabsWidth) || 750
  return rpx2px(rpx)
})

/** 是否已量到有效的 tab 宽度 */
const measured = computed(
  () =>
    measuredWidthsPx.value.length === props.list.length &&
    measuredWidthsPx.value.some(w => w > 0),
)

/**
 * 测不到 rect 时的兜底宽度(px)。
 * 优先级:显式 item-width → 等分模式按可见项数等分可视区 → 滚动模式按文本长度估算。
 */
const fallbackWidthsPx = computed<number[]>(() => {
  const list = props.list
  if (!list.length) return []
  const fixedRpx = toRpxNumber(props.itemWidth)
  const gutterRpx = toRpxNumber(props.gutter)
  const fontSizeRpx = toRpxNumber(props.fontSize) || 30
  const visibleCount = list.filter(item => !item.hidden).length || list.length
  const equalPx = containerPx.value / visibleCount
  return list.map(item => {
    if (item.hidden) return 0
    if (fixedRpx > 0) return rpx2px(fixedRpx)
    if (!props.isScroll) return equalPx
    const count = Number(itemCount(item))
    const badgeWidth = props.badgeInline && count > 0
      ? props.isDot ? 22 : estimateTextWidthRpx(count > 99 ? '99+' : String(count), 18) + 16
      : 0
    return rpx2px(estimateTextWidthRpx(itemName(item), fontSizeRpx) + gutterRpx * 2 + badgeWidth)
  })
})

/** 参与滑块/滚动换算的每项宽度(px) */
const itemWidthsPx = computed<number[]>(() =>
  measured.value ? measuredWidthsPx.value.slice(0, props.list.length) : fallbackWidthsPx.value,
)

/** 每项左边界到内容盒左边的距离(px),由前面各项宽度累加得到(与滚动位置无关) */
const itemOffsetsPx = computed<number[]>(() => {
  const offsets: number[] = []
  let acc = 0
  for (const width of itemWidthsPx.value) {
    offsets.push(acc)
    acc += width
  }
  return offsets
})

/** 滑块宽度(px):优先用实测值,否则按 bar-width(rpx)换算 */
const barWidthPx = computed(() =>
  barMeasuredPx.value > 0 ? barMeasuredPx.value : rpx2px(toRpxNumber(props.barWidth)),
)

/** 滑块需要平移的距离(px):活动项中点 - 滑块自身一半 */
const barLeftPx = computed(() => {
  const index = activeIndex.value
  const width = itemWidthsPx.value[index] || 0
  const center = (itemOffsetsPx.value[index] || 0) + width / 2
  const left = center - barWidthPx.value / 2
  return Math.round(Math.max(0, left) * 100) / 100
})

/**
 * 活动 tab 居中所需的横向滚动距离(px)。
 * 与源码一致,只做「不小于 0」的钳制,右侧越界由宿主自行钳到最大可滚动距离。
 */
const scrollOffsetPx = computed(() => {
  if (!props.isScroll) return 0
  const index = activeIndex.value
  const width = itemWidthsPx.value[index] || 0
  const left = (itemOffsetsPx.value[index] || 0) - (containerPx.value - width) / 2
  return Math.round(Math.max(0, left))
})

/**
 * 根节点样式:Lynx 中组件根元素属于父级 CSS 作用域,scoped 类样式对根节点不生效,
 * 布局与背景色必须内联;customStyle 放最后,允许使用方覆盖。
 */
const rootStyle = computed(() =>
  $u.toStyle([
    {
      display: 'flex',
      flexDirection: 'column',
      width: '100%',
      overflow: 'hidden',
      backgroundColor: props.bgColor,
    },
    props.customStyle,
  ]),
)

/** 内容盒样式:滑块的定位参照物;等分模式下撑满可视区 */
const boxStyle = computed(() => {
  const style: Record<string, any> = {
    position: 'relative',
    display: 'flex',
    flexDirection: 'row',
    flexShrink: 0,
  }
  if (!props.isScroll) {
    style.width = '100%'
    style.justifyContent = 'space-between'
  }
  return style
})

/**
 * 文字相关的样式键:active-item-style 里属于这些键的部分要下发到内层 <text>,
 * 因为 Lynx 的 <text> 不继承父 view 的 color/font-size 等文字样式。
 */
const TEXT_STYLE_KEYS = [
  'color',
  'fontSize',
  'font-size',
  'fontWeight',
  'font-weight',
  'fontFamily',
  'font-family',
  'fontStyle',
  'font-style',
  'letterSpacing',
  'letter-spacing',
  'lineHeight',
  'line-height',
  'textAlign',
  'text-align',
  'textDecoration',
  'text-decoration',
  'textOverflow',
  'text-overflow',
  'whiteSpace',
  'white-space',
  'wordBreak',
  'word-break',
]

/** 把 active-item-style 拆成「文字部分」与「容器部分」 */
const activeItemStyleSplit = computed(() => {
  const normalized = $u.toStyle(props.activeItemStyle)
  const text: Record<string, any> = {}
  const wrap: Record<string, any> = {}
  for (const key of Object.keys(normalized)) {
    if (TEXT_STYLE_KEYS.indexOf(key) !== -1) text[key] = normalized[key]
    else wrap[key] = normalized[key]
  }
  return { text, wrap }
})

/** 单个 tab 容器的样式(不含文字样式,文字样式见 tabItemTextStyle) */
function tabItemStyle(index: number) {
  const item = props.list[index] || {}
  const style: Record<string, any> = {
    position: 'relative',
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    // 角标是绝对定位在 item 内的,Lynx 的 overflow 默认 hidden,这里放开避免被裁
    overflow: 'visible',
    height: $u.addUnit(props.height),
    transition: `all ${Number(props.duration)}s`,
  }
  const width = $u.addUnit(props.itemWidth)
  if (props.isScroll) {
    // 源码为 padding: 0 {gutter}rpx,即左右各 gutter
    style.paddingLeft = $u.addUnit(props.gutter)
    style.paddingRight = $u.addUnit(props.gutter)
    // 滚动模式下由内容(或 item-width)撑开,既不放大也不收缩
    style.flexGrow = '0'
    style.flexShrink = '0'
    style.flexBasis = 'auto'
  } else {
    // 等分模式:item-width 传了具体值时按该值定宽,否则平均分配可视宽度
    style.flexGrow = width && width !== 'auto' ? '0' : '1'
    style.flexShrink = '0'
    style.flexBasis = width && width !== 'auto' ? width : '0'
  }
  if (width && width !== 'auto') style.width = width
  // 隐藏项(源码为 .u-tab-item-hidden { display: none })
  if (item.hidden) style.display = 'none'
  if (index === activeIndex.value) Object.assign(style, activeItemStyleSplit.value.wrap)
  return style
}

/** 单个 tab 文字的样式(Lynx 的 <text> 不继承父 view 的 color/font-size) */
function tabItemTextStyle(index: number) {
  const style: Record<string, any> = {
    fontSize: $u.addUnit(props.fontSize),
    transition: `all ${Number(props.duration)}s`,
  }
  if (index === activeIndex.value) {
    style.color = props.activeColor
    if (props.bold) style.fontWeight = 'bold'
    Object.assign(style, activeItemStyleSplit.value.text)
  } else {
    style.color = props.inactiveColor
  }
  return style
}

/** 底部滑块样式(bar-style 放最后,允许使用方覆盖) */
const tabBarStyle = computed(() =>
  $u.toStyle([
    {
      position: 'absolute',
      left: '0',
      bottom: '0',
      width: $u.addUnit(props.barWidth),
      height: $u.addUnit(props.barHeight),
      backgroundColor: props.activeColor,
      borderRadius: $u.addUnit(toRpxNumber(props.barHeight) / 2),
      transform: `translateX(${barLeftPx.value}px)`,
      // 页面渲染后第一次定位无需动画,否则滑块会从最左边飞过来
      transition: `all ${barFirstTimeMove.value ? 0 : Number(props.duration)}s`,
      opacity: barFirstTimeMove.value ? '0' : '1',
    },
    props.barStyle,
  ]),
)

/** 收集 v-for 中每个 tab 的元素引用 */
function setItemRef(el: any, index: number) {
  if (el) itemRefs[index] = el
}

/**
 * 量取单个元素的 boundingClientRect。
 * vue-lynx 的元素实例提供 invoke(),内部走 lynx.createSelectorQuery();
 * 运行时不支持时静默失败(交由 fallbackWidthsPx 兜底)。
 * @returns 是否成功发起查询
 */
function measureRect(el: any, onSize: (width: number) => void, onSettle?: () => void): boolean {
  if (!el || typeof el.invoke !== 'function') return false
  const version = geometryVersion
  try {
    const query = el.invoke({
      method: 'boundingClientRect',
      params: {},
      success: (res: any) => {
        if (disposed || version !== geometryVersion) return
        const data = res && res.width === undefined && res.data ? res.data : res
        const width = Number(data?.width)
        if (width > 0) onSize(width)
        if (onSettle) onSettle()
      },
      fail: () => {
        if (disposed || version !== geometryVersion) return
        if (onSettle) onSettle()
      },
    })
    if (query && typeof query.exec === 'function') {
      query.exec()
      return true
    }
  } catch {
    // 运行时不支持 UI 方法调用,走兜底
  }
  return false
}

/** 量各 tab 的真实宽度;全部回调完成且至少一项 > 0 时才写入 measuredWidthsPx */
function measureItems() {
  const total = props.list.length
  if (!total) {
    measuredWidthsPx.value = []
    return
  }
  itemRefs.length = total
  const widths: number[] = new Array(total).fill(0)
  let settled = 0
  let anyPositive = false
  const settle = () => {
    settled += 1
    if (settled < total) return
    if (anyPositive) measuredWidthsPx.value = widths
  }
  for (let i = 0; i < total; i++) {
    const index = i
    const started = measureRect(
      itemRefs[index],
      width => {
        widths[index] = width
        anyPositive = true
      },
      settle,
    )
    // 没能发起查询(元素还没挂载 / 宿主不支持)时同样要计数,否则永远凑不齐
    if (!started) settle()
  }
}

/**
 * 初始化布局信息:量组件可视宽度、滑块宽度与各 tab 宽度。
 * 量不到时组件依旧可用(见文件头差异 3)。
 */
function init() {
  if (disposed) return
  measureRect(rootRef.value, width => {
    componentWidthPx.value = width
  })
  if (equalRow.value) return
  measureRect(barRef.value, width => {
    barMeasuredPx.value = width
  })
  measureItems()
  scrollToActive()
}

// Folding/rotation and a localized safe-area inset can resize an existing row.
// Only remeasure for an actual width change; measuring must not create a loop.
function onRootLayout(event?: { detail?: { width?: number } }) {
  if (disposed) return
  if (equalRow.value) {
    // 布局事件比首帧异步测量更新，不能再接受旧宽度。
    geometryVersion++
    const width = Number(event?.detail?.width)
    if (Number.isFinite(width) && width > 0) componentWidthPx.value = width
    else init()
    return
  }
  measureRect(rootRef.value, width => {
    if (disposed || width === componentWidthPx.value) return
    componentWidthPx.value = width
    nextTick(init)
  })
}

/**
 * 把活动 tab 滚动到可视区中间。
 * Lynx 的 <scroll-view> 没有受控的 scroll-left 属性,只能调 scrollTo UI 方法;
 * 宿主不支持时静默降级为「不自动居中」,手指仍可左右拖动。
 */
function scrollToActive() {
  if (!props.isScroll) return
  const el = scrollRef.value
  if (!el || typeof el.invoke !== 'function') return
  try {
    const query = el.invoke({
      method: 'scrollTo',
      params: {
        offset: scrollOffsetPx.value,
        // 首屏定位不要动画,否则页面一进来就看到 tabs 自己滑一下
        smooth: !barFirstTimeMove.value,
      },
      success: () => {},
      fail: () => {
        // 宿主未实现 scrollTo:放弃自动居中,不影响手动滚动
      },
    })
    if (query && typeof query.exec === 'function') query.exec()
  } catch {
    // 运行时不支持 UI 方法调用,忽略
  }
}

/**
 * 点击某一个 tab。
 * 重点击仅发 reselect，不发 change 或修改索引；锚点导航可单独响应。
 * 由使用方通过 :current(或 v-model:current)回写。
 */
function clickTab(index: number) {
  if (index === activeIndex.value) {
    emit('reselect', index)
    return
  }
  emit('change', index)
  emit('update:current', index)
  mz?.uiHaptic?.('selection')
}

// 监听 current 变化(源码 immediate: true)
watch(
  () => props.current,
  value => {
    nextTick(() => {
      currentIndex.value = Number(value) || 0
    })
  },
  { immediate: true },
)

// 动态增删标签时继续遵循受控 current; 重置为 0 会在父索引未变时丢失选中项。
// 越界/空列表统一交给 activeIndex clamp,与 current watcher 的行为保持一致。
watch(
  () => props.list,
  (n, o) => {
    if (!o || n.length !== o.length) currentIndex.value = Number(props.current) || 0
    nextTick(() => {
      init()
    })
  },
)

// 栏宽或设计单位改变时先使用新尺寸兜底，不让方向切换前的异步回执覆盖当前布局。
watch([ordinary, full, equalRow], () => {
  geometryVersion++
  componentWidthPx.value = 0
  barMeasuredPx.value = 0
  measuredWidthsPx.value = []
  nextTick(init)
}, { flush: 'sync' })

// 影响 tab 尺寸的属性变化后重新量一次
watch(
  () => [props.isScroll, props.height, props.fontSize, props.gutter, props.itemWidth, props.bold],
  () => {
    nextTick(() => {
      init()
    })
  },
)

// 目标偏移变化(切换 tab、或量到真实宽度后)时,主动把活动 tab 滚到可视区中间
watch(
  () => scrollOffsetPx.value,
  () => {
    nextTick(() => {
      scrollToActive()
    })
  },
)

onMounted(() => {
  init()
  // 首帧可能未布局；标准等分行只在尚未获得有效根宽时重试。
  const retry = () => {
    if (!equalRow.value || !componentWidthPx.value) init()
  }
  timers.push(setTimeout(retry, 50))
  timers.push(setTimeout(retry, 300))
  // 布局稳定后再让滑块显形并开启动画(源码是 500ms 后 init + 100ms 后置 false)
  timers.push(
    setTimeout(() => {
      barFirstTimeMove.value = false
    }, 350),
  )
})

onUnmounted(() => {
  disposed = true
  timers.forEach(timer => clearTimeout(timer))
  timers = []
  itemRefs = []
})

/**
 * 对外方法:
 * - init 重新量取布局信息(list 由异步接口返回、容器宽度变化后可手动调用)
 * - clickTab 以编程方式点击某个 tab
 * - scrollByIndex 源码用于重算滚动/滑块位置;此处位置是响应式计算出来的,
 *   等价实现为重新量一次布局,保留同名方法便于沿用源码调用习惯
 */
defineExpose({ init, clickTab, scrollByIndex: init })
</script>

<template>
  <MzCompatView ref="rootRef" class="u-tabs" :class="customClass" :style="rootStyle" @layoutchange="onRootLayout">
    <MzCompatScroll
      ref="scrollRef"
      class="u-tabs__scroll"
      scroll-orientation="horizontal"
      :enable-scroll="isScroll"
      :scroll-bar-enable="false"
    >
      <MzCompatView
        class="u-tabs__box"
        :class="isScroll ? '' : 'u-tabs-scroll-flex'"
        :style="boxStyle"
      >
        <MzCompatView
          v-for="(item, index) in list"
          :key="index"
          :ref="el => setItemRef(el, index)"
          class="u-tab-item"
          :class="item.hidden ? 'u-tab-item-hidden' : ''"
          :style="tabItemStyle(index)"
          @tap="clickTab(index)"
        >
          <UBadge v-if="!badgeInline" :count="itemCount(item)" :offset="offset" :is-dot="isDot" size="mini" />
          <MzCompatText class="u-tab-item__text" :style="tabItemTextStyle(index)">{{ itemName(item) }}</MzCompatText>
          <UBadge
            v-if="badgeInline"
            :count="itemCount(item)"
            :is-dot="isDot"
            :absolute="false"
            :font-size="18"
            :custom-style="{ marginLeft: '6rpx', padding: isDot ? '0' : '0 5rpx', flexShrink: 0, zIndex: 0 }"
          />
        </MzCompatView>

        <MzCompatView v-if="showBar && list.length > 0" ref="barRef" class="u-tab-bar" :style="tabBarStyle" />
      </MzCompatView>
    </MzCompatScroll>
  </MzCompatView>
</template>

<style scoped>
/* .u-tabs 根节点的样式已全部内联进 rootStyle:Lynx 组件根元素属于父级 CSS 作用域,
   本组件 scoped 类样式对根节点不生效(写了也无效)。模板保留类名,便于父作用域覆盖。
   .u-tabs__box / .u-tab-item / .u-tab-bar 的布局同样以内联为主(尺寸依赖 props),
   这里只放与 props 无关的静态规则。
   过渡只用 transition、没有 animation,因此无需向 src/uview/theme.css 追加 @keyframes。 */

.u-tabs__scroll {
  width: 100%;
}

/* 单行显示、超出省略(等价源码的 u-line-1);滚动模式下 item 宽度为 auto,不会被截断 */
.u-tab-item__text {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
</style>
