<script setup lang="ts">
import { useCompatRpxGeometry } from '../../../use-rpx-geometry.ts'
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';
import MzCompatScroll from '../../../primitives/MzCompatScroll.vue';

/**
 * select 列选择器 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 底部弹出的列选择器,用于单列、多列、多列联动的选择场景。外层基于 u-popup(mode=bottom)。
 *   与 u-picker 的区别:u-select 直接吃 { value, label, children } 结构的数据,
 *   confirm / cancel 回调返回的是每一列选中项的 { value, label, extra } 对象数组,而非下标。
 * @tutorial https://uviewpro.cn/zh/components/select.html
 * @property {String} mode 模式选择,single-column-单列,mutil-column-多列,mutil-column-auto-多列联动(默认single-column)
 * @property {Array} list 列数据:单列/多列联动传一维数组,多列传二维数组
 * @property {Boolean} v-model 布尔值变量,用于控制选择器的弹出与收起
 * @property {Boolean} safe-area-inset-bottom 是否开启底部安全区适配(默认false,Lynx 下不生效)
 * @property {String} cancel-color 取消按钮的颜色(默认var(--u-content-color))
 * @property {String} confirm-color 确认按钮的颜色(默认var(--u-type-primary))
 * @property {String} confirm-text 确认按钮的文字(默认「确认」)
 * @property {String} cancel-text 取消按钮的文字(默认「取消」)
 * @property {Array} default-value 提供的默认选中的下标,数组长度需与列数一致
 * @property {Boolean} preserve-selection 是否保留用户上次确认的选择(默认true)
 * @property {Boolean} mask-close-able 是否允许通过点击遮罩关闭(默认true)
 * @property {String | Number} z-index 弹出时的z-index值(默认10075)
 * @property {String} value-name 自定义list数据的value属性名(默认value)
 * @property {String} label-name 自定义list数据的label属性名(默认label)
 * @property {String} child-name 自定义list数据的children属性名,只对多列联动模式有效(默认children)
 * @property {String} title 顶部标题
 * @property {Boolean} border 源码中该 prop 只作用于已被注释掉的选择框,实际不生效(保留以对齐 API)
 * @property {String | Number} item-height 【Lynx 新增】行高,单位rpx(默认100)
 * @property {String | Number} visible-item-count 【Lynx 新增】可见行数,必须奇数,传偶数自动进位(默认5)
 * @property {String | Number} scroll-snap-delay 【Lynx 新增】滚动停止判定延时,单位ms(默认160)
 * @property {String | Number} border-radius 【Lynx 新增】弹层圆角,单位rpx,透传给 u-popup(默认0)
 * @event {Function} confirm 点击确定按钮,返回每一列选中项的 { value, label, extra? } 数组
 * @event {Function} cancel 点击取消按钮,返回每一列选中项的 { value, label, extra? } 数组
 * @example <USelect v-model="show" :list="list" @confirm="onConfirm" />
 *
 * ======================= Lynx 适配(与 uview-pro 0.6.15 源码的差异清单)=======================
 * 1. 【核心降级:没有 picker-view】源码用 uni 的 <picker-view> / <picker-view-column>
 *    (平台原生的滚动吸附控件,自带惯性、吸附、上下渐变遮罩、pickstart/pickend 事件、change 事件)。
 *    Lynx 没有这两个元素,本移植版与同批的 u-picker 采取完全一致的做法:
 *    每一列一个纵向 <scroll-view>,列高 = item-height × visible-item-count
 *    (默认 100rpx × 5 = 500rpx,与源码 .u-select__body 的 500rpx 一致),
 *    列内首尾各垫 (visible-item-count-1)/2 行空白,使第一项与最后一项也能停在正中;
 *    选中指示线是两条绝对定位的横线。选中判定:@scroll 事件里
 *    index = round(detail.scrollTop / 行高px),并夹在 [0, len-1]。
 *    → 由此带来的行为差异见第 2 / 3 / 4 / 5 / 6 条。
 * 2. 【必须能点选】Lynx 无原生吸附,且合成 touch 事件在 Web 预览中不被路由(拖动无法验证),
 *    因此每一行都绑定了 @tap:点击某行即选中该行,并把该列滚动到该行居中。
 *    这是本组件在任何环境下都可用的主通路,拖动滚动是增强通路。
 * 3. 【滚动吸附靠 JS】源码有 pickstart / pickend(且只在 MP-WEIXIN 下把 moving 置位);
 *    Lynx 的 <scroll-view> 没有对应事件,组件用「最后一次 @scroll 后 scroll-snap-delay
 *    (默认160ms)内没有新的 scroll 事件」判定滑动结束,然后把该列吸附到整行位置。
 *    moving 只用于把"确认"按钮的颜色临时置灰(与源码视觉一致),但不像源码 MP-WEIXIN 分支
 *    那样禁止点击确认 —— 本实现的下标在滚动过程中实时更新,滑动中点确认拿到的就是当前最接近的行。
 * 4. 【滚到指定行:双保险】Web 端 <scroll-view> 支持受控的 scroll-top 属性
 *    (@lynx-js/web-elements 会在 rAF 里执行 scrollTo),原生端该属性未必存在,
 *    因此同时调用 UI 方法 invoke({ method: 'scrollTo', params: { offset, smooth } })。
 *    两条路径目标位置相同,不会打架。注意 Web 端属性只在"值发生变化"时才触发,
 *    故写属性时会在数值上做 ±0.01px 的抖动,保证同一目标位置也能重新触发滚动(肉眼不可见)。
 * 5. 【行高像素值 + 兜底】把 scrollTop(px)换算成下标需要行高的像素值。组件用
 *    boundingClientRect 量选择区的真实高度 ÷ 可见行数得到行高;量不到时降级为
 *    item-height(rpx) × 屏宽 / 750 推算,再不行按 375px 屏宽兜底 —— 即布局查询失效时
 *    组件依然完全可用(点选与滚动选值都不受影响)。
 *    另:@lynx-js/web-elements 在 scrollTop 恰好为 0 时会把 detail.scrollTop 算成
 *    -scrollHeight/2(负数),本组件对下标一律做 [0, len-1] 夹取,所以顶端一行仍然正确。
 * 6. 【没有上下渐变遮罩】源码 picker-view 的 mask-class="u-picker-view-mask" 是平台自带的
 *    上下渐变蒙层。Lynx 里只能用绝对定位的渐变层盖住上下两块区域,而它会挡住下方行的点击 ——
 *    pointer-events:none 在 Web 端有效、原生端能否生效不确定,与第 2 条"必须能点选"直接冲突。
 *    故取消渐变遮罩,改用"选中行深色加粗、其余行浅色"来区分,视觉上等价于原生的中心高亮。
 *    (两条 0.5px 指示线仍带 pointer-events:none,即使不生效也只有 0.5px 高,挡不住点击。)
 * 7. 【列变化的判定】源码 columnChange 拿到 picker-view 的整份下标数组,再和 lastSelectIndex
 *    逐项比较来"猜"是哪一列变了(联动模式下改 columnData 会引发多次回调,源码靠"最后一次稳定"收敛);
 *    本实现明确知道是哪一列被操作,直接从该列往后重建 children 并把后续列下标复位为 0,
 *    结果与源码一致但没有多次回调的抖动,故源码的 lastSelectIndex 不再需要。
 * 8. 【联动列越界收敛】mutil-column-auto 的列数由 list 第一个元素的 children 深度决定(照抄源码);
 *    若用户选到某个层级更浅的分支,后续列会变成空列(源码同样如此,picker-view 会显示空列)。
 *    本实现额外做了 clampSelector():任一列的下标一律夹回 [0, len-1],空列记 0,
 *    避免 selectValue 里出现 undefined。
 * 9. 【国际化】源码 cancelText / confirmText 走 useLocale('uSelect.*'),lynx-uview 暂无 i18n,
 *    为空时回退中文「取消」/「确认」(与 locale/lang/zh-CN.ts 及官方文档默认值一致)。
 * 10. 【文字】Lynx 的 <text> 不继承父 view 的 color / font-size,所有文案(取消/标题/确认/每一行)
 *    都放在 <text> 里并把颜色字号写在 text 自身上;源码里会竖切中文字形的 line-height 写法一律不用。
 * 11. 【细线】源码 .u-select__header::after 用伪元素 + scaleY(0.5) 画分割线,Lynx 无伪元素,
 *    改为真实 border-bottom: 0.5px solid var(--u-border-color)。
 * 12. 【uni 专有能力去除】hover-class / hover-stay-time(按压态)、options(addGlobalClass /
 *    virtualHost / styleIsolation,小程序配置)、#ifdef APP-PLUS 的 nextTick+20ms 等待全部去掉;
 *    @touchmove.stop.prevent 写作 @touchmove.stop(Vue Lynx 的 .stop 会注册成 Lynx 原生
 *    catchEvent,.prevent 在 Lynx 中无实际作用)。
 * 13. 【根节点样式】本组件的模板根是 <UPopup>,真正的根元素由 u-popup 渲染并已在其内部内联样式,
 *    customClass 透传给 u-popup 的 custom-class,customStyle 作用在弹层内容根上(与 u-picker 一致)。
 *    所有动态尺寸(行高/垫片/指示线位置)都经 $u.addUnit() 换算,JS 里不出现手写 'Nrpx'。
 * 14. 【无内联 animation】本组件只用 transition、没有关键帧动画,未向 src/uview/theme.css 追加 @keyframes。
 * 15. 【安全区】safe-area-inset-bottom 透传给 u-popup;Lynx 无安全区 API,实际不产生内边距。
 * 16. 源码 emits 里声明了 click 事件、并有 selectHandler() 会 emit 它,但触发它的那段
 *    "选择框"模板在源码中是整段注释掉的,因此 click 实际永远不会触发;
 *    此处保留同名 emit 声明以对齐 API,同样不会触发(border prop 同理)。
 * 17. 【新增 title 具名插槽】源码顶部标题只能传字符串;此处与同批的 u-picker 保持一致,
 *    额外提供 <slot name="title">,不传插槽时行为与源码完全相同(渲染 title 文本)。
 *    插槽内容是"任意节点"语义,故不包 <text>,使用方需自行用 <text> 包裹文字并指定颜色/字号。
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from '@mizar/vue'
import { $u } from '../../runtime'
import { SelectProps } from './types'
import type { SelectListItem, SelectResultItem } from './types'
import UPopup from '../u-popup/u-popup.vue'
import { Z_INDEX_POPUP } from '../u-popup/types'

const props = defineProps(SelectProps)

const emit = defineEmits(['update:modelValue', 'confirm', 'cancel', 'click'])

/* ============================== 状态 ============================== */

/** 传给 u-popup 的 v-model(u-popup 收到 :popup="false" 后不回写,关闭统一走 close) */
const popupValue = computed({
  get: () => props.modelValue,
  set: (val: boolean) => emit('update:modelValue', val),
})

/** 取消 / 确认 文案:源码走 i18n,此处为空时回退中文默认值 */
const getCancelText = computed(() => props.cancelText || '取消')
const getConfirmText = computed(() => props.confirmText || '确认')

/** 如果用户有传递 z-index 值,优先使用(与源码同义) */
const uZIndex = computed(() => (props.zIndex ? props.zIndex : Z_INDEX_POPUP))

/** 每一列当前选中的下标(与源码 defaultSelector 同名同义) */
const defaultSelector = ref<number[]>([0])
/** 各列要渲染的数据(与源码 columnData 同名同义) */
const columnData = ref<SelectListItem[][]>([])
/** 列数(与源码 columnNum 同名同义) */
const columnNum = ref(0)
/** 每次列发生变化时保存的选择结果(与源码 selectValue 同名同义) */
const selectValue = ref<SelectResultItem[]>([])
/** 列是否还在滑动中(源码同名,用于把"确认"按钮置灰) */
const moving = ref(false)
/** 是否已经可以渲染各列(源码同名:等 init 完成后再渲染) */
const readyToRender = ref(false)
/** 保存用户上次确认的下标,未确认过则为 null(源码同名) */
const savedSelector = ref<number[] | null>(
  props.defaultValue && props.defaultValue.length ? (props.defaultValue as number[]).slice() : null,
)

/* ============================== 尺寸 ============================== */

/** 选择区(u-select__body)的 template ref,用于量真实高度 */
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

/* ============================== 样式 ============================== */

/** 弹层内容根;静态样式使用 u-select 命名空间，兼容 Native 的跨组件插槽。 */
const selectStyle = computed(() => $u.toStyle(props.customStyle))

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

/* ============================== 工具函数 ============================== */

/** 夹取到 [min, max] */
function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min
  if (max < min) return min
  return Math.max(min, Math.min(val, max))
}

/** 类型守卫:list 是否为二维数组(照抄源码 is2DList) */
function is2DList(list: SelectListItem[] | SelectListItem[][]): list is SelectListItem[][] {
  return Array.isArray(list) && list.length > 0 && Array.isArray(list[0])
}

/** 取某一项的子级数组(字段名由 child-name 决定) */
function childrenOf(item: any): SelectListItem[] {
  if (!item || typeof item !== 'object') return []
  const children = item[props.childName]
  return Array.isArray(children) ? children : []
}

/** 一行的显示文案(字段名由 label-name 决定) */
function labelOf(item: any): string {
  if (!item || typeof item !== 'object') return ''
  const val = item[props.labelName]
  return val === undefined || val === null ? '' : String(val)
}

/* ============================== 初始化(照抄源码 init 链路) ============================== */

/** 计算列数(照抄源码 setColumnNum) */
function setColumnNum() {
  if (props.mode === 'single-column') {
    // 单列的列数为 1
    columnNum.value = 1
  } else if (props.mode === 'mutil-column') {
    // 多列时,list 数组长度就是列数
    columnNum.value = props.list.length
  } else {
    // 多列联动时,通过历遍 list 的第一个元素,得出有多少列
    let num = 1
    let column: any = props.list
    // 只要有元素并且第一个元素有 children 属性,就继续往下钻
    while (Array.isArray(column) && column[0] && typeof column[0] === 'object' && props.childName in column[0]) {
      column = column[0][props.childName]
      num++
    }
    columnNum.value = num
  }
}

/**
 * 获取默认选中列下标(照抄源码 setDefaultSelector)。
 * preserveSelection=true(默认):优先用用户已确认的 savedSelector,否则用 props.defaultValue;
 * preserveSelection=false:优先用外部 props.defaultValue,否则用 savedSelector。
 * 长度与列数不一致时,退化为全 0。
 */
function setDefaultSelector() {
  let useDefault: number[] | null = null
  if (props.preserveSelection) {
    useDefault =
      savedSelector.value && savedSelector.value.length ? savedSelector.value : (props.defaultValue as number[])
  } else {
    useDefault =
      props.defaultValue && props.defaultValue.length ? (props.defaultValue as number[]) : savedSelector.value
  }
  defaultSelector.value =
    useDefault && useDefault.length === columnNum.value ? useDefault.slice() : Array(columnNum.value).fill(0)
}

/** 获取需要展示在各列中的数据(照抄源码 setColumnData) */
function setColumnData() {
  const data: SelectListItem[][] = []
  if (props.mode === 'mutil-column-auto') {
    // 第一列是整个 list,后面每一列是"上一列选中项的 children"
    let column: SelectListItem[] = []
    for (let i = 0; i < columnNum.value; i++) {
      if (i === 0) {
        data[i] = is2DList(props.list) ? props.list[0] || [] : (props.list as SelectListItem[])
      } else {
        data[i] = column
      }
      const idx = clamp(Number(defaultSelector.value[i]) || 0, 0, Math.max(0, data[i].length - 1))
      column = childrenOf(data[i][idx])
    }
  } else if (props.mode === 'single-column') {
    data[0] = Array.isArray(props.list) && !is2DList(props.list) ? (props.list as SelectListItem[]) : []
  } else {
    data.push(...(is2DList(props.list) ? props.list : [props.list as SelectListItem[]]))
  }
  columnData.value = data
}

/** 把各列下标夹回合法范围(空列记 0),避免 selectValue 里出现 undefined */
function clampSelector() {
  const sel: number[] = []
  for (let i = 0; i < columnNum.value; i++) {
    const len = (columnData.value[i] || []).length
    const raw = Number(defaultSelector.value[i])
    sel.push(len > 0 ? clamp(Number.isFinite(raw) ? raw : 0, 0, len - 1) : 0)
  }
  defaultSelector.value = sel
}

/**
 * 根据当前下标算出每列选中的结果(照抄源码 setSelectValue)。
 * 结果字段恒为 value / label(取自 value-name / label-name 指定的字段),
 * 原数据带 extra 时原样透传。
 */
function setSelectValue() {
  const result: SelectResultItem[] = []
  for (let i = 0; i < columnNum.value; i++) {
    const tmp: any = (columnData.value[i] || [])[Number(defaultSelector.value[i]) || 0]
    const data: SelectResultItem = {
      value: tmp ? tmp[props.valueName] : null,
      label: tmp ? tmp[props.labelName] : null,
    }
    // 判断是否存在额外的参数,如果存在,就返回
    if (tmp && tmp.extra !== undefined) data.extra = tmp.extra
    result.push(data)
  }
  selectValue.value = result
}

/** 初始化各列数据(照抄源码 init) */
function init() {
  setColumnNum()
  setDefaultSelector()
  setColumnData()
  // 源码里 columnNum 与实际生成的列数在"mode=mutil-column 但 list 传了一维数组"这种
  // 误用场景下会对不上(columnNum 变成条数),导致 selectValue 里凭空多出若干 null 项。
  // 这里以实际生成的列数为准回填一次,其余场景两者本来就相等,行为与源码一致。
  columnNum.value = columnData.value.length
  clampSelector()
  setSelectValue()
}

/* ============================== 滚动定位(与 u-picker 同一套实现) ============================== */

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
  for (let i = 0; i < columnData.value.length; i++) {
    if (i === except) continue
    scrollColumnTo(i, Number(defaultSelector.value[i]) || 0, smooth)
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
 * 多列联动:某一列变化后,重建它之后的所有列(取上一列选中项的 children),
 * 并把这些列的下标复位为 0(对应源码 columnChange 里 mutil-column-auto 的分支)。
 */
function rebuildAutoColumnsFrom(startIndex: number) {
  const data = columnData.value.slice()
  const sel = defaultSelector.value.slice()
  for (let i = startIndex + 1; i < columnNum.value; i++) {
    const prevCol = Array.isArray(data[i - 1]) ? data[i - 1] : []
    const prevIdx = clamp(Number(sel[i - 1]) || 0, 0, Math.max(0, prevCol.length - 1))
    data[i] = childrenOf(prevCol[prevIdx])
    // 改变的列之后的所有列,默认选中第一个
    sel[i] = 0
  }
  columnData.value = data
  defaultSelector.value = sel
}

/**
 * 提交某一列的新下标。
 * @param index 列下标
 * @param row 该列选中的行
 * @param fromScroll 是否来自滚动(来自滚动时不再回滚该列自身,避免和手指打架)
 */
function commitColumnIndex(index: number, row: number, fromScroll: boolean) {
  const before = defaultSelector.value.slice()
  const arr = before.slice()
  arr[index] = row
  defaultSelector.value = arr

  if (props.mode === 'mutil-column-auto') rebuildAutoColumnsFrom(index)
  clampSelector()
  setSelectValue()

  const after = defaultSelector.value
  // 联动模式下,index 之后的列内容被整列换掉,即使下标数值没变也必须重新滚到位
  const forceFrom = props.mode === 'mutil-column-auto' ? index + 1 : Number.MAX_SAFE_INTEGER
  nextTick(() => {
    for (let i = 0; i < after.length; i++) {
      if (i === index) {
        // 点选时把当前列也吸附到该行;滚动时交给手指/吸附定时器
        if (!fromScroll) scrollColumnTo(i, Number(after[i]) || 0, true)
        continue
      }
      if (i >= forceFrom || after[i] !== before[i]) scrollColumnTo(i, Number(after[i]) || 0, true)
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
  const len = columnData.value[index] ? columnData.value[index].length : 0
  if (len <= 0) return
  const unit = itemHeightPx.value
  if (!(unit > 0)) return

  moving.value = true
  // Web 端 scrollTop 恰为 0 时会上报一个大负数,统一夹取即可(见文件头差异说明 5)
  const row = clamp(Math.round(readScrollTop(e) / unit), 0, len - 1)
  if (row !== Number(defaultSelector.value[index])) commitColumnIndex(index, row, true)

  if (snapTimers[index]) clearTimeout(snapTimers[index] as ReturnType<typeof setTimeout>)
  snapTimers[index] = setTimeout(
    () => {
      snapTimers[index] = null
      moving.value = false
      // 吸附到整行
      scrollColumnTo(index, Number(defaultSelector.value[index]) || 0, true)
    },
    Number(props.scrollSnapDelay) || 160,
  )
}

/* ============================== 结果 / 关闭 ============================== */

/** 关闭选择器 */
function close() {
  // 父级收起或已确认后，退场完成的 close 不能再次回写。
  if (!props.modelValue) return
  emit('update:modelValue', false)
}

/**
 * 点击确定或者取消(照抄源码 getResult)
 * @param event confirm | cancel
 */
function getResult(event: 'confirm' | 'cancel') {
  if (!props.modelValue) return
  emit(event, selectValue.value.slice())
  // 如果是用户确认,则保存已确认的下标,作为下次打开时的默认值
  if (event === 'confirm') savedSelector.value = defaultSelector.value.slice()
  close()
}

/* ============================== 生命周期 / 监听 ============================== */

watch(
  () => props.modelValue,
  val => {
    if (val) {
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

// 外部动态换 list 时重建各列(打开状态下立即生效)
watch(
  () => props.list,
  () => {
    init()
    if (props.modelValue) scheduleScrollSync()
  },
  { deep: true },
)

// 外部动态修改默认值时,preserveSelection=false 则把外部值视为新的默认值并立即生效
watch(
  () => props.defaultValue,
  n => {
    if (props.preserveSelection) return
    savedSelector.value = n && n.length ? (n as number[]).slice() : null
    init()
    if (props.modelValue) scheduleScrollSync()
  },
  { deep: true },
)

// 模式 / 字段名变化后重建各列
watch(
  () => [props.mode, props.valueName, props.labelName, props.childName],
  () => {
    init()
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
    :border-radius="borderRadius"
    :z-index="uZIndex"
    :custom-class="customClass"
    @close="close"
  >
    <MzCompatView class="u-select" :style="selectStyle">
      <!-- 顶部:取消 / 标题 / 确认 -->
      <MzCompatView class="u-select__header" @touchmove.stop>
        <MzCompatView class="u-select__header__btn" @tap="getResult('cancel')">
          <MzCompatText class="u-select__header__btn-text" :style="cancelTextStyle">{{ getCancelText }}</MzCompatText>
        </MzCompatView>
        <MzCompatView class="u-select__header__title">
          <slot name="title">
            <MzCompatText class="u-select__header__title-text">{{ title }}</MzCompatText>
          </slot>
        </MzCompatView>
        <MzCompatView class="u-select__header__btn" @tap.stop="getResult('confirm')">
          <MzCompatText class="u-select__header__btn-text" :style="confirmTextStyle">{{ getConfirmText }}</MzCompatText>
        </MzCompatView>
      </MzCompatView>

      <!-- 选择区:每列一个 scroll-view,两条横线标出选中行 -->
      <MzCompatView ref="bodyRef" class="u-select__body" :style="bodyStyle">
        <template v-if="readyToRender">
          <MzCompatScroll
            v-for="(column, columnIndex) in columnData"
            :key="columnIndex"
            :ref="(el: unknown) => setColumnRef(el, columnIndex)"
            class="u-select__body__column"
            scroll-orientation="vertical"
            :scroll-bar-enable="false"
            :scroll-top="columnScrollTop[columnIndex]"
            @scroll="onColumnScroll(columnIndex, $event)"
          >
            <!-- 顶部垫片:让第一项也能停到正中 -->
            <MzCompatView class="u-select__body__spacer" :style="spacerStyle" />
            <MzCompatView
              v-for="(item, itemIndex) in column"
              :key="itemIndex"
              class="u-select__body__item"
              :style="itemStyle"
              @tap="onItemTap(columnIndex, itemIndex)"
            >
              <MzCompatText
                class="u-select__body__item-text"
                :class="defaultSelector[columnIndex] === itemIndex ? 'u-select__body__item-text--active' : ''"
                >{{ labelOf(item) }}</MzCompatText
              >
            </MzCompatView>
            <!-- 底部垫片:让最后一项也能停到正中 -->
            <MzCompatView class="u-select__body__spacer" :style="spacerStyle" />
          </MzCompatScroll>
        </template>

        <!-- 选中指示线(两条 0.5px 细线,不做整行覆盖层,以免挡住行的点击) -->
        <MzCompatView class="u-select__indicator" :style="indicatorTopStyle" />
        <MzCompatView class="u-select__indicator" :style="indicatorBottomStyle" />
      </MzCompatView>
    </MzCompatView>
  </UPopup>
</template>

<style>
/* 说明:本组件的模板根是 <UPopup>,真正的根元素由 u-popup 渲染并已在其内部内联样式;
   Native 的弹层插槽可能使用 u-popup 的样式作用域，scoped 会丢失标题栏/文字/列布局。
   使用独有 u-select 命名空间的非 scoped 样式，避免取消/确认挤在一起和指示线失效。
   动态尺寸(行高/垫片/指示线位置)一律经 $u.addUnit() 内联,JS 里不出现手写 'Nrpx'。
   本组件无内联 animation,无需向 src/uview/theme.css 追加 @keyframes。 */

.u-select {
  display: flex;
  flex-direction: column;
  position: relative;
  background-color: var(--u-bg-white);
}

/* 顶部条 */
.u-select__header {
  display: flex;
  flex-direction: row;
  width: 100%;
  min-height: 90rpx;
  justify-content: space-between;
  align-items: center;
  background-color: var(--u-bg-white);
  position: relative;
  /* 对应源码 .u-select__header::after(伪元素细线),Lynx 无伪元素,改为真实 border */
  border-bottom: 0.5px solid var(--u-border-color);
}

.u-select__header__btn {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  min-width: 150rpx;
  padding: 20rpx 30rpx;
}

.u-select__header__btn-text {
  font-size: 30rpx;
  text-align: center;
}

.u-select__header__title {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  flex: 1;
  overflow: hidden;
}

/* 标题:对应源码全局类 u-line-1,Lynx 无 -webkit-line-clamp,用 text-maxline + 省略号 */
.u-select__header__title-text {
  max-width: 100%;
  font-size: 30rpx;
  color: var(--u-content-color);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-maxline: 1;
}

/* 选择区:高度由 bodyStyle 内联(行高 × 可见行数,默认 500rpx) */
.u-select__body {
  display: flex;
  flex-direction: row;
  position: relative;
  width: 100%;
  overflow: hidden;
  background-color: var(--u-bg-white);
}

/* 每一列 */
.u-select__body__column {
  flex: 1;
  height: 100%;
}

/* 列首尾的空白垫片:高度由 spacerStyle 内联 */
.u-select__body__spacer {
  display: flex;
  flex-direction: column;
}

/* 每一行:高度由 itemStyle 内联 */
.u-select__body__item {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  padding-left: 8rpx;
  padding-right: 8rpx;
  overflow: hidden;
}

/* 行文字:未选中的行用浅色,替代源码 picker-view 自带的上下渐变遮罩 */
.u-select__body__item-text {
  max-width: 100%;
  font-size: 32rpx;
  color: var(--u-tips-color);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-maxline: 1;
}

.u-select__body__item-text--active {
  color: var(--u-main-color);
  font-weight: 500;
}

/* 选中指示线:top 由 indicatorTopStyle / indicatorBottomStyle 内联 */
.u-select__indicator {
  position: absolute;
  left: 0;
  right: 0;
  height: 0.5px;
  background-color: var(--u-border-color);
  /* Web 端保证细线不吃掉点击;原生端不识别该属性会忽略,细线只有 0.5px 也基本挡不住 */
  pointer-events: none;
}
</style>
