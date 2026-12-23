<script setup lang="ts">
import MzCompatInput from '../../../primitives/MzCompatInput.vue';
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * search 搜索框 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 搜索组件,集成了常见搜索框所需功能,用户可以一键引入,开箱即用。
 * @tutorial https://uviewpro.cn/zh/components/search.html
 * @property {String} shape 搜索框形状,round-圆形,square-方形(默认round)
 * @property {String} bg-color 搜索框背景颜色(默认var(--u-bg-gray-light))
 * @property {String} border-color 边框颜色,配置了颜色才会有边框(默认none)
 * @property {String} placeholder 占位文字内容(默认"请输入关键字")
 * @property {Boolean} clearabled 是否启用清除控件(默认true)
 * @property {Boolean} focus 是否自动获得焦点(默认false)
 * @property {Boolean} show-action 是否显示右侧控件(默认true)
 * @property {String} action-text 右侧控件文字(默认"搜索")
 * @property {Object} action-style 右侧控件的样式,对象形式
 * @property {String} input-align 输入框内容水平对齐方式(默认left)
 * @property {Object} input-style 自定义输入框样式,对象形式
 * @property {Boolean} disabled 是否禁用输入框(默认false)
 * @property {String} search-icon-color 搜索图标的颜色,默认同输入框字体颜色
 * @property {String} color 输入框字体颜色(默认var(--u-content-color))
 * @property {String} placeholder-color placeholder的颜色(默认var(--u-tips-color))
 * @property {String} search-icon 输入框左边的图标,可以为uView图标名称或图片路径(默认search)
 * @property {String} margin 组件与其他上下左右元素之间的距离,带单位的字符串形式,如"30rpx"
 * @property {Boolean} animation 是否开启右侧按钮展开动画(默认false)
 * @property {String} model-value 输入框初始值(v-model)
 * @property {String | Number} maxlength 输入框最大能输入的长度,-1为不限制长度
 * @property {String | Number} height 输入框高度,单位rpx(默认64)
 * @event {Function} change 输入框内容发生变化时触发
 * @event {Function} input 输入框内容发生变化时触发(与change同步)
 * @event {Function} search 用户确定搜索时触发(键盘右下角"搜索"键)
 * @event {Function} custom 用户点击右侧控件时触发
 * @event {Function} clear 用户点击清除按钮时触发
 * @event {Function} focus 输入框获得焦点时触发
 * @event {Function} blur 输入框失去焦点时触发
 * @event {Function} click disabled=true 时点击搜索框触发
 * @example <USearch v-model="keyword" placeholder="日照香炉生紫烟" />
 *
 * Lynx 适配(与 uview-pro 0.6.15 源码差异清单):
 * - 根节点 scoped 样式不生效(根元素挂父作用域的 l-css-id),原 .u-search 的
 *   flex 布局与 margin 全部改为 rootStyle 内联;customStyle 放最后允许覆盖;
 * - 根节点源码为 `flex: 1`(flex-basis: 0),Lynx 的列向容器里 basis 为 0 有
 *   高度塌陷风险,这里改为 flex-grow:1 / flex-shrink:1 / flex-basis:auto,
 *   放在 flex-direction: row 的容器中表现与源码一致(撑满剩余宽度);
 * - placeholder 与 placeholder-color 直接交给原生 input 绘制,跟随输入框对齐。
 *   不叠加自绘占位层:iOS 的 pointer-events:none 不会同步关闭 UIKit 命中,
 *   覆盖层仍可能拦住输入框聚焦。旧宿主不支持占位颜色时使用原生默认颜色,
 *   不能为了颜色回退到覆盖层;组合输入期间也由原生决定占位文字是否可见;
 * - Lynx 原生 <input> 没有 focus 属性,focus prop 仅用于初始化内部聚焦态
 *   (决定清除图标是否可见),自动拉起键盘在 Lynx 下不生效,prop 保留;
 * - maxlength 为负数时(源码 -1 表示不限制)Lynx 无"不限制"档位,归一为 1000;
 * - adjust-position(键盘顶起页面)是 uni 专属能力,prop 保留但不生效;
 * - 边框由 `1px solid color` 拆成 border-width/style/color 三个属性下发
 *   (Lynx 内联 border 简写解析不稳定);border-color 为空或 'none' 时不画边框;
 * - action-style 作用在右侧控件容器上,Lynx 的 <text> 不继承父级文字样式,
 *   故额外把其中的 color / font-size / font-weight 透传到内部 <text>;
 * - 右侧按钮展开动画沿用源码的 width 过渡(transition 写在 scoped 类里,
 *   非根节点,无需把 keyframes 上移到 theme.css);若端上不支持 width 过渡
 *   则退化为瞬时显隐,不影响功能;
 * - 源码 @tap.stop.prevent 的 .prevent 去掉(Lynx 事件无 preventDefault);
 * - uni.hideKeyboard()、#ifdef 条件编译、i18n(useLocale)均已去除,
 *   placeholder / action-text 的兜底文案内置为"请输入关键字" / "搜索";
 * - 源码未导出 clear 方法(注释里却说明可通过 ref 调用),此处补 defineExpose;
 * - Native 输入值用实际节点的 setValue 同步;普通键入不回声写入,
 *   初值/回填/清空会同步,中文组合输入提交前不修改受控值或派发 change;
 * - blur 后延时 100ms 收起清除图标,重新聚焦及卸载时清理旧计时器。
 */
import { ref, computed, watch, nextTick, onUnmounted } from '@mizar/vue'
import { $u } from '../../runtime'
import { SearchProps } from './types'
import UIcon from '../u-icon/u-icon.vue'
import { useNativeInputValue } from '../../libs/use-native-input-value'

const props = defineProps(SearchProps)
// Official Web elements preserve detail.value across the Lynx worker boundary;
// do not rename the Native host's registered input element.
const inputElementTag = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'web' ? 'x-input' : 'input'
const webComposingInput = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'web' ? true : undefined

const emit = defineEmits([
    'update:modelValue',
    'input',
    'change',
    'search',
    'custom',
    'clear',
    'focus',
    'blur',
    'click',
])

/** 绑定输入框的值 */
const keyword = ref(String(props.modelValue ?? ''))
const isComposing = ref(false)
let composingValue = ''
const { nativeInput, syncNativeInput, recordNativeInput, isDisposed } = useNativeInputValue(keyword, isComposing)
let clearSequence = 0
/** 控制右侧控件动画展开(animation 为 true 时,聚焦才展开) */
const show = ref(false)
/** input 当前是否处于聚焦中,聚焦时才显示右侧的清除控件 */
const focused = ref(props.focus && !props.disabled)

watch(
    () => props.modelValue,
    nVal => {
        keyword.value = String(nVal ?? '')
    },
)

watch(keyword, nVal => {
    if (props.disabled || isDisposed()) return
    emit('update:modelValue', nVal)
    emit('input', nVal)
    emit('change', nVal)
})

/** 占位文字兜底(源码走 i18n,lynx-uview 无 i18n,内置中文文案) */
const getPlaceholder = computed(() => props.placeholder || '请输入关键字')

/** 右侧控件文字兜底 */
const getActionText = computed(() => props.actionText || '搜索')

/** 是否常驻显示右侧 action 按钮(未开动画时只看 showAction) */
const showActionBtn = computed(() => !props.animation && props.showAction)

/**
 * margin 归一化:prop 为 "30rpx"、"30rpx 20rpx" 这类带单位字符串,
 * 其中 rpx 段与纯数值段统一经 $u.addUnit 转成 vw(JS 侧不能留 rpx)。
 */
const normalizedMargin = computed(() => {
    const raw = String(props.margin || '').trim()
    if (raw === '') return '0'
    return raw
        .split(/\s+/)
        .map(seg => {
            const matched = /^([+-]?\d*\.?\d+)rpx$/.exec(seg)
            if (matched) return $u.addUnit(matched[1])
            if (/^[+-]?\d*\.?\d+$/.test(seg)) return $u.addUnit(seg)
            return seg
        })
        .join(' ')
})

/**
 * 根节点样式:Lynx 中组件根元素属于父级 CSS 作用域,自身 scoped 的
 * .u-search 匹配不到根节点,布局与外边距必须内联在这里。
 * customStyle 放最后,允许使用方覆盖。
 */
const rootStyle = computed(() =>
    $u.toStyle([
        {
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            // 源码为 flex:1(basis 0),此处 basis 用 auto 规避列向容器里的高度塌陷
            flexGrow: 1,
            flexShrink: 1,
            flexBasis: 'auto',
            margin: normalizedMargin.value,
        },
        props.customStyle,
    ]),
)

/** 输入区容器样式:圆角/背景/高度/边框(动态值必须内联) */
const contentStyle = computed(() => {
    const style: Record<string, any> = {
        backgroundColor: props.bgColor,
        borderRadius: props.shape === 'round' ? $u.addUnit(100) : $u.addUnit(10),
        height: $u.addUnit(props.height),
    }
    if (props.borderColor && props.borderColor !== 'none') {
        style.borderWidth = '1px'
        style.borderStyle = 'solid'
        style.borderColor = props.borderColor
    } else {
        style.borderWidth = '0'
    }
    return style
})

/** 左侧搜索图标颜色,未单独配置时同输入框字体颜色 */
const searchIconColorValue = computed(() => props.searchIconColor || props.color)

/** input 自身样式(Lynx 的输入元素不继承父级文字样式,对齐/颜色直接写在 input 上) */
const inputInnerStyle = computed(() =>
    $u.toStyle([
        {
            textAlign: props.inputAlign,
            color: props.color,
            backgroundColor: props.bgColor,
            // Lynx 支持 pointer-events,禁用时让点击穿透到根节点以派发 click
            pointerEvents: props.disabled ? 'none' : 'auto',
        },
        props.inputStyle,
    ]),
)

/** 禁用时才把 disabled 下发给原生 input(false 值不下发,避免端上把 "false" 当真) */
const inputDisabled = computed(() => (props.disabled ? true : undefined))

/** maxlength 归一:源码 -1 表示不限制,Lynx 无该档位,负数统一放大到 1000 */
const inputMaxlength = computed(() => {
    const n = Number(props.maxlength)
    if (!isFinite(n) || n < 0) return 1000
    return n
})

/** 右侧控件容器样式(用户传入的 actionStyle) */
const actionWrapStyle = computed(() => $u.toStyle(props.actionStyle))

/**
 * 右侧控件文字样式:Lynx 的 <text> 不继承父 view 的 color/font-size,
 * 把 actionStyle 中的文字相关键透传到内部 <text>。
 */
const actionTextStyle = computed(() => {
    const source = $u.toStyle(props.actionStyle)
    const style: Record<string, any> = {}
    const color = source.color
    const fontSize = source.fontSize !== undefined ? source.fontSize : source['font-size']
    const fontWeight = source.fontWeight !== undefined ? source.fontWeight : source['font-weight']
    if (color !== undefined) style.color = color
    if (fontSize !== undefined) style.fontSize = fontSize
    if (fontWeight !== undefined) style.fontWeight = fontWeight
    return style
})

/** 监听 input 事件获取输入框内容的变化 */
function inputChange(e: any) {
    if (isDisposed()) return
    clearSequence += 1
    const value = readEventValue(e)
    if (value === null) return
    recordNativeInput(value)
    if (props.disabled) {
        isComposing.value = false
        syncNativeInput()
        return
    }
    isComposing.value = Boolean(e?.detail?.isComposing ?? e?.isComposing)
    composingValue = value
    if (isComposing.value) return
    keyword.value = value
    syncNativeInput()
}

function readEventValue(e: any): string | null {
    const value = e?.detail?.value ?? e?.value ?? e?.target?.value
    return value === undefined || value === null ? null : String(value)
}

function finishComposition(e: any) {
    if (!isComposing.value) return
    inputChange({ detail: { value: readEventValue(e) ?? composingValue, isComposing: false } })
}

function finishWebComposition() {
    if (webComposingInput) finishComposition(undefined)
}

/**
 * 清空输入,也可以由使用方通过 ref 调用
 * (源码注释声明了该用法但未 expose,这里补上 defineExpose)
 */
function clear() {
    if (props.disabled || isDisposed()) return
    const sequence = ++clearSequence
    isComposing.value = false
    composingValue = ''
    keyword.value = ''
    syncNativeInput()
    // 延后发出事件,避免父组件监听 clear 时拿到更新前的值
    nextTick(() => {
        if (sequence !== clearSequence || props.disabled || isComposing.value || isDisposed() || keyword.value !== '')
            return
        emit('clear')
    })
}

/** 确定搜索(键盘右下角"搜索"键) */
function search(e: any) {
    if (props.disabled || e?.detail?.isComposing || e?.isComposing || isDisposed()) return
    finishComposition(e)
    clearSequence += 1
    // uni.hideKeyboard() 在 Lynx 无对应能力,已去除
    emit('search', readEventValue(e) ?? keyword.value)
}

/** 点击右边自定义按钮的事件 */
function custom() {
    if (props.disabled || isDisposed()) return
    // 显式点击搜索即结束本次组合输入,不能依赖端上 blur 一定先于 tap 派发。
    finishComposition(undefined)
    clearSequence += 1
    emit('custom', keyword.value)
}

/** 获取焦点 */
function getFocus() {
    if (props.disabled || isDisposed()) return
    if (blurTimer !== null) clearTimeout(blurTimer)
    blurTimer = null
    focused.value = true
    // 开启右侧搜索按钮展开的动画效果
    if (props.animation && props.showAction) show.value = true
    emit('focus', keyword.value)
}

let blurTimer: ReturnType<typeof setTimeout> | null = null

/** 失去焦点:点击清除图标时会同时触发 blur,延时收起图标避免点击落空 */
function blur(e: any) {
    if (isDisposed()) return
    finishComposition(e)
    if (blurTimer !== null) clearTimeout(blurTimer)
    blurTimer = setTimeout(() => {
        blurTimer = null
        if (isDisposed()) return
        focused.value = false
    }, 100)
    show.value = false
    emit('blur', keyword.value)
}

onUnmounted(() => {
    clearSequence += 1
    if (blurTimer !== null) clearTimeout(blurTimer)
    blurTimer = null
})

watch(
    () => props.disabled,
    disabled => {
        if (!disabled) return
        clearSequence += 1
        if (blurTimer !== null) clearTimeout(blurTimer)
        blurTimer = null
        focused.value = false
        show.value = false
        isComposing.value = false
        // A native input can precede its deferred keyword watcher in this same
        // stack. Discard that unaccepted edit when locking, using the parent value.
        keyword.value = String(props.modelValue ?? '')
        composingValue = keyword.value
        syncNativeInput()
    },
    { flush: 'sync' },
)

/** 点击搜索框,只有 disabled=true 时才发出事件(禁止输入意味着想跳转真正的搜索页) */
function clickHandler() {
    if (props.disabled && !isDisposed()) emit('click')
}

defineExpose({ clear })
</script>

<template>
    <MzCompatView class="u-search" :class="customClass" :style="rootStyle" @tap="clickHandler">
        <MzCompatView class="u-content" :style="contentStyle">
            <MzCompatView class="u-icon-wrap">
                <UIcon class="u-clear-icon" :size="30" :name="searchIcon" :color="searchIconColorValue" />
            </MzCompatView>
            <MzCompatView class="u-input-wrap">
                <MzCompatInput
                    
                    ref="nativeInput"
                    class="u-input"
                    :style="inputInnerStyle"
                    type="text"
                    confirm-type="search"
                    :value="keyword"
                    :placeholder="getPlaceholder"
                    :placeholder-color="placeholderColor"
                    :maxlength="inputMaxlength"
                    :disabled="inputDisabled"
                    :readonly="inputDisabled"
                    :send-composing-input="webComposingInput"
                    @input="inputChange"
                    @focus="getFocus"
                    @blur="blur"
                    @confirm="search"
                    @compositionend="finishWebComposition"
                 />
            </MzCompatView>
            <MzCompatView v-if="keyword && clearabled && focused && !disabled" class="u-close-wrap" @tap="clear">
                <UIcon class="u-clear-icon" name="close-circle-fill" :size="34" color="var(--u-light-color)" />
            </MzCompatView>
        </MzCompatView>
        <MzCompatView
            class="u-action"
            :class="[showActionBtn || show ? 'u-action-active' : '']"
            :style="actionWrapStyle"
            @tap.stop="custom"
        >
            <MzCompatText class="u-action-text" :style="actionTextStyle">{{ getActionText }}</MzCompatText>
        </MzCompatView>
    </MzCompatView>
</template>

<style lang="scss" scoped>
/* .u-search 根节点的布局与 margin 写在 rootStyle 内联样式里:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效。
   保留 u-search 类名,便于使用方在父作用域中覆盖样式。 */

.u-content {
    display: flex;
    flex-direction: row;
    align-items: center;
    box-sizing: border-box;
    padding-left: 18rpx;
    padding-right: 18rpx;
    flex: 1;
    overflow: hidden;
}

.u-icon-wrap {
    display: flex;
    flex-direction: row;
    align-items: center;
    flex-shrink: 0;
}

/* 该类挂在 UIcon 组件标签上:子组件根元素属于本组件(父级)作用域,故此处可命中 */
.u-clear-icon {
    display: flex;
    flex-direction: row;
    align-items: center;
}

/* 高度靠 .u-input-wrap 的 align-items: stretch 撑满,不用 height: 100%
   (百分比高度需要父级有确定高度,端上解析失败会塌成 0) */
.u-input {
    flex: 1;
    font-size: 28rpx;
    padding: 0;
    border-width: 0;

    /* margin 在外层包裹,原生占位文字与输入文字共用实际输入区域。 */
    &-wrap {
        display: flex;
        flex-direction: row;
        align-items: stretch;
        align-self: stretch;
        flex: 1;
        overflow: hidden;
        margin-left: 10rpx;
        margin-right: 10rpx;
    }
}

.u-close-wrap {
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: center;
    align-self: stretch;
    flex-shrink: 0;
    width: 40rpx;
    border-radius: 50%;
}

.u-action {
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: 0;
    min-width: 0;
    overflow: hidden;
    transition: all 0.3s;

    &-active {
        width: 100rpx;
        margin-left: 10rpx;
    }

    &-text {
        font-size: 28rpx;
        color: var(--u-main-color);
        white-space: nowrap;
        text-align: center;
    }
}
</style>
