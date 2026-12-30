<script setup lang="ts">
import MzCompatInput from '../../../primitives/MzCompatInput.vue';
import MzCompatTextarea from '../../../primitives/MzCompatTextarea.vue';
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * input 输入框 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 此组件为一个输入框,默认没有边框和样式,是专门为配合表单组件而设计的,
 * 利用它可以快速实现输入内容、下拉选择等功能。
 * @tutorial https://uviewpro.cn/zh/components/input.html
 * @property {String | Number} v-model 用于双向绑定输入框的值
 * @property {String} type 模式选择,见官网说明(默认text)
 * @property {String} input-align 输入框内容的对齐方式(默认left)
 * @property {Object | String} input-style 仅覆盖内层 input/textarea 的样式,最后合并,不改变 customStyle 的根节点语义
 * @property {String | Number} size 输入框文字大小,支持 small/default/large 预设,也支持 32 等自定义字号
 * @property {String} placeholder placeholder显示值(默认"请输入内容")
 * @property {Boolean} disabled 是否禁用输入框(默认false)
 * @property {Boolean} readonly 是否只读,禁止输入但可点击触发click(默认false)
 * @property {String | Number} maxlength 输入框的最大可输入长度(默认140)
 * @property {Boolean} count 是否显示统计字数,仅textarea有效(默认false)
 * @property {String} placeholder-style placeholder的样式,字符串形式
 * @property {String} placeholder-color 跨端占位色，优先于 placeholder-style 中的颜色
 * @property {String} confirm-type 设置键盘右下角按钮的文字(默认done)
 * @property {Boolean} focus 是否自动获得焦点(默认false)
 * @property {Boolean} password-icon 密码类型时,是否显示右侧的密码图标(默认true)
 * @property {Boolean} border 是否显示边框(默认false)
 * @property {String} border-color 输入框的边框颜色(默认var(--u-border-color))
 * @property {Boolean} select-open type=select时,是否旋转右侧的箭头图标
 * @property {String | Number} height 输入框高度,单位rpx
 * @property {Boolean} clearable 是否显示清除控件(默认true)
 * @property {Boolean} trim 是否自动去除两端的空格(默认true)
 * @property {Boolean} validate-state 验证状态,为true时边框变红
 * @event {Function} input 输入框内容发生变化时触发,回调为当前值
 * @event {Function} input-detail 输入/清除的 InputDetail 元数据,先于旧事件派发,含组合状态及可用光标位置;可配合 :modelValue 单独使用
 * @event {Function} focus 输入框获得焦点时触发,回调为当前值
 * @event {Function} blur 输入框失去焦点时触发,回调为当前值
 * @event {Function} confirm 点击键盘右下角完成按钮时触发,回调为当前值
 * @event {Function} click 输入框被点击时触发(disabled 时不触发)
 * @event {Function} clear 点击清除控件时触发
 * @example <UInput v-model="value" type="text" :border="true" />
 *
 * Lynx 适配(与 uview-pro 0.6.15 源码差异清单):
 * - 根节点 scoped 样式不生效(根元素挂父作用域 l-css-id),原 .u-input /
 *   .u-input--border / --error / --disabled 的 flex 布局、padding、边框、
 *   圆角、禁用底色全部改为 rootStyle 内联;类名保留供父级覆盖;
 * - 【与上游 API 的差异】上游把 customStyle 合并进内层 input 的样式(getStyle),
 *   本移植按 lynx-uview 全库约定,customStyle 合并到根节点样式且置于最后,
 *   内层 input/textarea 通过 inputStyle 显式覆盖,不依赖文字样式继承;
 * - 输入用 Lynx 原生 <input>/<textarea>,通过真实节点 setValue 同步初值、
 *   回填和清除;:value 保留给 Web。正常键入不回声写入,中文组合期间不打断;
 * - 事件回调参数取 e.detail.value(Lynx 事件体为 { value, selectionStart, ... }),
 *   同时兼容 e.value / e.target.value 兜底;
 * - input-detail 保留白名单光标与组合状态,中文组合中仅派发此新事件,
 *   完成组合后才派发原有 update:modelValue/input,旧事件的字符串参数不变;
 * - 上游用 :password 属性做密码掩码,Lynx <input> 无该属性,改为切换
 *   type='password' / 'text';密码图标用 eye / eye-fill(icons.ts 中存在);
 * - Lynx <input> 的 type 仅支持 number/text/digit/password/tel/email,
 *   其余(idcard/safe-password/nickname/bank-card/select 等)一律退化为 text;
 * - 【type=select】Lynx 无 picker / action-sheet,此分支退化为"只读输入框 + 右侧
 *   下拉箭头",点击派发 click,由使用方自行弹出选择器并回写 v-model
 *   (uview 中同样是靠外部 u-picker / u-action-sheet 配合,行为一致,
 *   只是 lynx-uview 目前尚未提供这两个组件);
 * - 上游 textAlign 写在根节点上靠继承生效,Lynx 的 input 不继承文本样式,
 *   改为直接写在 input / textarea 自身的内联样式上;
 * - 清除图标上游用 .u-hidden(visibility)控制显隐,这里合并进 v-if 条件
 *   (focused || type==='select'),可见结果一致;
 * - disabled 时也渲染透明遮罩(上游仅 readonly/select 渲染),因为 Lynx 原生
 *   input 的 disabled 属性在部分端不拦截点击;遮罩点击走 inputClick,
 *   disabled 时不派发 click,与上游行为一致;
 * - 上游依赖 u-form / u-form-item 的 useChildren 派发(onFormChange/onFormBlur)
 *   与 useLocale 国际化,lynx-uview 暂无这两者:placeholder 默认值直接写死
 *   "请输入内容",表单联动逻辑移除,但保留 validateState prop 与
 *   onFormItemError 方法(defineExpose),后续接入 u-form 时可直接复用;
 * - $u.trim 在 lynx-uview 未提供,以 String.prototype.trim 等价实现;
 * - focus 用原生 input / textarea 的 focus UI 方法实现(挂载时或变为 true 时延时聚焦),
 *   并 expose focus() / blur() 供父组件主动唤起、收起键盘;
 * - fixed / auto-height / cursor-spacing / selection-start / selection-end /
 *   show-confirmbar / adjust-position / confirm-hold 在 Lynx 下无对应实现,
 *   微信支持 adjust-position 和 textarea 的 show-confirmbar;placeholder-style 照常透传,
 *   跨端指定占位色请使用 placeholder-color;
 * - blur 后延时 100ms 收起清除图标的 setTimeout 在 onUnmounted 中清理;
 * - #ifdef 条件编译(头条小程序 lastValue 兼容)、uni.xxx API 全部去除。
 */
import { ref, computed, watch, nextTick, onUnmounted } from '@mizar/vue'
import { $u } from '../../runtime'
import { InputProps } from './types'
import type { InputDetail, SizeType } from './types'
import UIcon from '../u-icon/u-icon.vue'
import { useNativeInputValue } from '../../libs/use-native-input-value'

const props = defineProps(InputProps)

// 微信原生属性名是 show-confirm-bar，兼容层保留上游的 showConfirmbar。
const keyboardAttrs = computed(() => ({
    // #ifdef MP-WEIXIN
    'adjust-position': props.adjustPosition,
    ...(props.type === 'textarea' ? { 'show-confirm-bar': props.showConfirmbar } : {}),
    // #endif
}))

const emit = defineEmits(['update:modelValue', 'input', 'input-detail', 'blur', 'focus', 'confirm', 'click', 'clear'])

/** 当前 input 的验证状态,用于错误时边框是否改为红色 */
const validateState = ref(props.validateState)
/** 当前是否处于获得焦点的状态(控制清除图标显隐) */
const focused = ref(false)
/** 是否明文预览密码 */
const showPassword = ref(false)

/** 根据 size 定义不同的配置(与上游一致,单位 rpx) */
const sizeConfig: Record<SizeType, Record<string, number>> = {
    small: { inputHeight: 56, textareaHeight: 70, fontSize: 24, iconSize: 28, iconSpacing: 6 },
    default: { inputHeight: 70, textareaHeight: 100, fontSize: 28, iconSize: 32, iconSpacing: 10 },
    large: { inputHeight: 84, textareaHeight: 130, fontSize: 32, iconSize: 36, iconSpacing: 14 },
}

/**
 * 实际使用的 size 值。
 * 上游优先级为 props.size > u-form.size > 'default',lynx-uview 暂无 u-form,
 * 故退化为 props.size > 'default'。
 */
const actualSize = computed(() => (props.size !== '' ? String(props.size) : 'default'))

/** 实际 size 是否命中预设配置 */
const isInSizeConfig = computed(() => actualSize.value in sizeConfig)

/** 用于查找 sizeConfig(图标大小、默认高度等)的预设 size */
const presetSize = computed(() => (isInSizeConfig.value ? (actualSize.value as SizeType) : 'default'))

/** 当前尺寸配置 */
const currentSizeConfig = computed(() => sizeConfig[presetSize.value])

/** 实际字号:预设值取配置表,非预设值作为自定义字号处理 */
const actualFontSize = computed(() => {
    if (isInSizeConfig.value) return $u.addUnit(currentSizeConfig.value.fontSize)
    return $u.addUnit(actualSize.value)
})

/** 清除 / 密码图标大小 */
const currentIconSize = computed(() => currentSizeConfig.value.iconSize)
/** select 箭头图标大小(比常规图标稍小) */
const selectIconSize = computed(() => currentSizeConfig.value.iconSize - 4)
/** 图标之间的间距 */
const iconSpacing = computed(() => currentSizeConfig.value.iconSpacing)

/** 输入框显示值(统一转字符串) */
const inputValue = computed<string>(() => {
    if (props.modelValue === undefined || props.modelValue === null) return ''
    return String(props.modelValue)
})
const isComposing = ref(false)
let composingValue = ''
let webComposingDetail: InputDetail | null = null
const { nativeInput, syncNativeInput, recordNativeInput, isDisposed } = useNativeInputValue(inputValue, isComposing)

/** Native 整数桥不认识 uni 的 -1 不限长,显式最大值也能清除旧的有限长度过滤器。 */
const inputMaxlength = computed(() => {
    const length = Number(props.maxlength)
    const isWeb = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'web'
    return !isWeb && length === -1 ? 2147483647 : length
})

/** placeholder:lynx-uview 无 useLocale,直接使用上游中文默认值 */
const getPlaceholder = computed(() => props.placeholder || '请输入内容')

/**
 * Lynx <input> 支持的 type 取值。
 * password 时按 showPassword 在 password / text 之间切换(Lynx 无 :password 属性);
 * select、idcard、safe-password 等 Lynx 不支持的类型统一退化为 text。
 */
const nativeInputType = computed(() => {
    if (props.type === 'password') return showPassword.value ? 'text' : 'password'
    const supported = ['text', 'number', 'digit', 'tel', 'email']
    return supported.indexOf(String(props.type)) !== -1 ? String(props.type) : 'text'
})

/** select 类型无 picker,退化为只读输入框:readonly 由 prop 或 select 类型决定 */
const isReadonly = computed(() => props.readonly || props.type === 'select')
// Web's raw HTML InputEvent loses target.value at the Lynx worker boundary.
// The installed web-elements controls bridge value, composition and selection
// through lynxinput; Native keeps its existing registered element names.
const inputElementTag = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'web' ? 'x-input' : 'input'
const textareaElementTag = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'web' ? 'x-textarea' : 'textarea'
const webComposingInput = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'web' ? true : undefined
// Web's HTML boolean attributes are true by presence, including disabled="false".
// Native still receives explicit booleans so unlocking an existing field is preserved.
const inputDisabledAttribute = computed(() =>
    typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'web' && !props.disabled ? undefined : props.disabled,
)
const inputReadonlyAttribute = computed(() => {
    const locked = isReadonly.value || props.disabled
    return typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'web' && !locked ? undefined : locked
})

/** 根节点内边距:textarea 四周留白,其余仅左右留白;无边框时为 0(与上游一致) */
const paddingStyle = computed(() => {
    const gap = props.border ? $u.addUnit(20) : '0'
    if (props.type === 'textarea') {
        return { paddingTop: gap, paddingBottom: gap, paddingLeft: gap, paddingRight: gap }
    }
    return { paddingTop: '0', paddingBottom: '0', paddingLeft: gap, paddingRight: gap }
})

/**
 * 输入区域的最小高度。Web 的 x-textarea 使用 display: contents，单独把
 * min-height 写在内层字段上时，组件根节点不会稳定占据公开 height 对应的高度。
 * 根节点和真实输入字段共用同一计算结果，避免外层卡片按内容塌缩。
 */
const fieldMinHeight = computed(() =>
    props.height
        ? $u.addUnit(props.height)
        : props.type === 'textarea'
          ? $u.addUnit(currentSizeConfig.value.textareaHeight)
          : $u.addUnit(currentSizeConfig.value.inputHeight),
)

/**
 * 根节点样式:Lynx 中组件根元素属于父级 CSS 作用域,自身 scoped 类样式
 * 对根节点不生效,故 .u-input 的 flex 布局、边框、圆角、禁用底色全部内联在此。
 * customStyle 放最后,允许使用方覆盖。
 */
const rootStyle = computed(() =>
    $u.toStyle([
        {
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            position: 'relative',
            boxSizing: 'border-box',
            flexGrow: '1',
            flexShrink: '1',
            flexBasis: 'auto',
            // #ifdef MP-WEIXIN
            // 与标签、按钮并排时，允许根节点小于原生输入控件的固有宽度。
            minWidth: '0px',
            // #endif
            minHeight: fieldMinHeight.value,
        },
        paddingStyle.value,
        props.border
            ? {
                  borderWidth: '1px',
                  borderStyle: 'solid',
                  borderRadius: '4px',
                  // validateState 为 true 时边框变红(上游 .u-input--error)
                  borderColor: validateState.value ? 'var(--u-type-error)' : props.borderColor,
              }
            : {},
        props.disabled ? { backgroundColor: 'var(--u-bg-gray-light)' } : {},
        props.customStyle,
    ]),
)

// #ifdef APP || MP-WEIXIN
const fillField = { width: '100%', minWidth: '0px', flexShrink: 1 }
// #endif

/**
 * input / textarea 自身样式:
 * Lynx 的输入元素不继承父级文字样式,字号、颜色、对齐都必须直接写在元素上。
 */
const getStyle = computed(() =>
    $u.toStyle([
        // #ifdef MP-WEIXIN
        // 微信原生 input 和 textarea 都不带 Vue scoped 属性，直接约束实际文字区。
        fillField,
        // #endif
        // #ifdef APP
        // iOS 单行 auto 宽度按占位文字测量；保留原生多行的布局策略。
        props.type === 'textarea' ? {} : fillField,
        // #endif
        {
            minHeight: fieldMinHeight.value,
            // Web x-input/x-textarea 的 shadow field 只继承宿主 height，
            // 不继承 min-height；显式下发后公开 height 才能作用到真实输入控件。
            height: fieldMinHeight.value,
            fontSize: actualFontSize.value,
            textAlign: props.inputAlign,
            color: props.disabled ? 'var(--u-light-color)' : 'var(--u-main-color)',
        },
        // 上游 .u-input--disabled .u-input__input 的内缩效果
        props.disabled ? { paddingLeft: $u.addUnit(10) } : {},
        props.disabled && props.type === 'textarea' ? { paddingTop: $u.addUnit(10) } : {},
        props.inputStyle,
    ]),
)

const getPlaceholderStyle = computed(() => {
    const style = `font-size:${actualFontSize.value};${props.placeholderStyle || ''}`
    if (!props.placeholderColor) return style
    return `${style.replace(/;?\s*$/, ';')}color:${props.placeholderColor};`
})

/** 右侧图标的左外边距 */
const iconWrapStyle = computed(() => ({ marginLeft: $u.addUnit(iconSpacing.value) }))

/**
 * select 箭头容器样式:旋转写在容器 view 上(容器类里有 transition,
 * 写在 UIcon 的 custom-style 上则过渡动画不会生效)
 */
const selectItemStyle = computed(() =>
    $u.toStyle([iconWrapStyle.value, { transform: props.selectOpen ? 'rotate(-180deg)' : 'rotate(0deg)' }]),
)

/** 是否显示清除图标:上游用 .u-hidden 隐藏,这里合并进显示条件,可见结果一致 */
const showClear = computed(
    () =>
        props.clearable &&
        inputValue.value !== '' &&
        !props.disabled &&
        !props.readonly &&
        (focused.value || props.type === 'select'),
)

/** 统计字数的背景色(禁用时透明,与上游一致) */
const countStyle = computed(() => ({
    backgroundColor: props.disabled ? 'transparent' : 'var(--u-bg-white)',
}))

/**
 * 从 Lynx 事件体中取值:detail.value 优先,兼容 value / target.value;
 * 取不到时返回 null(而不是空串),便于调用方回退到当前 modelValue,
 * 避免把"用户真的清空了"误判成"事件没带值"。
 */
function readEventValue(event: any): string | null {
    const v = event?.detail?.value ?? event?.value ?? event?.target?.value
    return v === undefined || v === null ? null : String(v)
}

/** Do not turn absent/boolean/object values into a fabricated cursor at zero. */
function readSelectionPosition(value: unknown): number | undefined {
    if (typeof value === 'string') {
        const text = value.trim()
        if (!/^\d+(?:\.\d+)?$/.test(text)) return undefined
        value = Number(text)
    }
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function inputDetail(event: any, value: string, composing: boolean): InputDetail {
    const detail: InputDetail = { value, isComposing: composing }
    for (const field of ['selectionStart', 'selectionEnd', 'cursor'] as const) {
        const position = readSelectionPosition(event?.detail?.[field] ?? event?.[field] ?? event?.target?.[field])
        if (position !== undefined) detail[field] = position
    }
    return detail
}

/**
 * 输入事件:去空格 -> 更新 v-model -> 派发 input
 */
function handleInput(event: any) {
    if (isDisposed()) return
    const raw = readEventValue(event)
    if (raw === null) return
    recordNativeInput(raw)
    // Native can deliver an already queued input event after the form is locked.
    if (props.disabled || isReadonly.value) {
        isComposing.value = false
        syncNativeInput()
        return
    }
    isComposing.value = Boolean(event?.detail?.isComposing ?? event?.isComposing)
    composingValue = raw
    const value = !isComposing.value && props.trim ? raw.trim() : raw
    // Notify before v-model changes so editors can compare against the old draft
    // (for example, detect an inserted @ at the native cursor).
    const detail = inputDetail(event, value, isComposing.value)
    if (webComposingInput && isComposing.value) webComposingDetail = detail
    emit('input-detail', detail)
    if (isComposing.value) return
    emit('update:modelValue', value)
    emit('input', value)
    // Also restore rejected edits when a parent's filter keeps modelValue unchanged.
    syncNativeInput()
}

let blurTimer: ReturnType<typeof setTimeout> | null = null

/**
 * 失焦事件:延时 100ms 再收起清除图标,
 * 否则手指点击清除图标时会先触发 blur 导致图标消失、点击落空(与上游一致)。
 */
function handleBlur(event: any) {
    if (isDisposed()) return
    const raw = readEventValue(event)
    if (raw !== null) recordNativeInput(raw)
    const committedValue = finishComposition(event)
    if (blurTimer) clearTimeout(blurTimer)
    blurTimer = setTimeout(() => {
        blurTimer = null
        focused.value = false
    }, 100)
    emit('blur', raw ?? committedValue ?? inputValue.value)
    syncNativeInput()
}

onUnmounted(() => {
    if (blurTimer) clearTimeout(blurTimer)
})

/** 获得焦点 */
function onFocus(event: any) {
    if (isDisposed() || props.disabled || isReadonly.value) return
    if (blurTimer) clearTimeout(blurTimer)
    blurTimer = null
    focused.value = true
    emit('focus', readEventValue(event) ?? inputValue.value)
}

/** 键盘右下角按钮 */
function onConfirm(event: any) {
    if (isDisposed()) return
    const raw = readEventValue(event)
    if (props.disabled || isReadonly.value) {
        if (raw !== null) recordNativeInput(raw)
        isComposing.value = false
        syncNativeInput()
        return
    }
    if (event?.detail?.isComposing || event?.isComposing) return
    // Some keyboards deliver their final text only with confirm. Remember the
    // actual native value so a successful send can clear even an unchanged model.
    if (raw !== null) recordNativeInput(raw)
    const committedValue = finishComposition(event)
    emit('confirm', raw ?? committedValue ?? inputValue.value)
    syncNativeInput()
}

function finishComposition(event: any): string | null {
    if (!isComposing.value) return null
    const raw = readEventValue(event) ?? composingValue
    const committedValue = props.disabled || isReadonly.value ? null : props.trim ? raw.trim() : raw
    handleInput({ detail: inputDetail(event, raw, false) })
    // The parent's v-model / input-detail update may not reach props until the
    // next render. Confirm/blur must report this commit, not that stale prop.
    return committedValue
}

// web-elements 0.12 sends the final IME text with isComposing=true before
// compositionend, but suppresses its own commit when send-composing-input is on.
// Use that last bridged detail (including cursor), not event.target across threads.
function finishWebComposition() {
    if (!webComposingInput) return
    finishComposition({ detail: webComposingDetail })
    webComposingDetail = null
}

watch([() => props.disabled, isReadonly], () => {
    if (!props.disabled && !isReadonly.value) return
    isComposing.value = false
    focused.value = false
    syncNativeInput()
})

watch(
    () => props.type,
    () => {
        // The textarea branch gets a new native node; an old IME session must not
        // keep that node's initial-value synchronization suspended.
        isComposing.value = false
        syncNativeInput()
    },
)

/**
 * 右侧图标点击的抑制窗口。
 * 上游用 @click.stop 阻止冒泡到根节点的 inputClick,vue-lynx 对事件修饰符/
 * stopPropagation 的支持不确定,这里改为时间戳标记:图标先于根节点收到事件,
 * 打上标记后根节点的 inputClick 直接跳过,避免点清除/眼睛时多派发一次 click。
 */
let suppressClickUntil = 0
let selectClearEcho: object | null = null

function markIconClick() {
    suppressClickUntil = Date.now() + 50
}

/** 点击清除控件 */
function onClear() {
    // A select is not keyboard-editable, but its existing clear action is allowed.
    if (isDisposed() || props.disabled || props.readonly) return
    markIconClick()
    isComposing.value = false
    const clearEcho = {}
    selectClearEcho = clearEcho
    nextTick(() => {
        if (selectClearEcho === clearEcho) selectClearEcho = null
    })
    emit('input-detail', { value: '', isComposing: false })
    emit('clear')
    emit('update:modelValue', '')
    emit('input', '')
    syncNativeInput()
}

/** 点击输入框(disabled 时不派发,与上游一致) */
function inputClick() {
    if (isDisposed() || props.disabled) return
    if (Date.now() < suppressClickUntil) return
    emit('click')
}

/** 切换密码明文 */
function togglePassword() {
    if (isDisposed() || props.disabled) return
    markIconClick()
    showPassword.value = !showPassword.value
}

// 监听外部 validateState 变化
watch(
    () => props.validateState,
    val => {
        validateState.value = val
    },
)

// select 类型的输入框为只读,原生不会触发 input 事件,值由外部选择器回写,
// 这里监听值变化补发一次 input,保证使用方的 @input 行为与其它类型一致(与上游一致)
watch(
    () => inputValue.value,
    (nVal, oVal) => {
        if (nVal !== oVal && props.type === 'select') {
            if (!(nVal === '' && selectClearEcho)) emit('input', nVal)
            selectClearEcho = null
        }
    },
)

/** 供后续 u-form-item 调用,设置校验错误态 */
function onFormItemError(status: boolean) {
    validateState.value = status
}

/** focus 属性 / focus() 的延时聚焦任务:等原生节点挂载完成再调(与 u-message-input 同一时序) */
let focusTimer: ReturnType<typeof setTimeout> | null = null
const FOCUS_DELAY = 50
const FOCUS_RETRIES = 4

/**
 * 调用原生输入框的 UI 方法。Lynx 的 input / textarea 提供 focus、blur UI 方法;
 * Web 构建里 ref 是 DOM 元素,直接调同名方法;节点未就绪或已销毁时静默忽略。
 */
function invokeNativeInput(method: 'focus' | 'blur') {
    const element = nativeInput.value
    if (!element) return
    try {
        if (typeof element.invoke === 'function') {
            element.invoke({ method, params: {}, success: () => undefined, fail: () => undefined }).exec()
            return
        }
        const call = element[method]
        if (typeof call === 'function') call.call(element)
    } catch {
        // 忽略:不支持该 UI 方法的运行时,用户仍可点击输入框聚焦
    }
}

function canFocus() {
    return !isDisposed() && !props.disabled && !isReadonly.value
}

/** 聚焦并唤起键盘;禁用 / 只读 / 已卸载时不聚焦,原生节点还没挂上时短暂重试 */
function focusInput() {
    if (focusTimer) clearTimeout(focusTimer)
    focusTimer = null
    if (!canFocus()) return
    let attempts = 0
    const run = () => {
        focusTimer = null
        if (!canFocus()) return
        if (nativeInput.value) {
            invokeNativeInput('focus')
            return
        }
        attempts += 1
        if (attempts <= FOCUS_RETRIES) focusTimer = setTimeout(run, FOCUS_DELAY)
    }
    focusTimer = setTimeout(run, FOCUS_DELAY)
}

/** 失焦并收起键盘,同时取消尚未执行的聚焦任务 */
function blurInput() {
    if (focusTimer) clearTimeout(focusTimer)
    focusTimer = null
    invokeNativeInput('blur')
}

// focus 属性:挂载时或由 false 变为 true 时自动聚焦;变回 false 不主动失焦(与 uni 的 focus 语义一致)。
watch(
    () => props.focus,
    value => {
        if (value) focusInput()
    },
    { immediate: true },
)

onUnmounted(() => {
    if (focusTimer) clearTimeout(focusTimer)
    focusTimer = null
})

defineExpose({ onFormItemError, focus: focusInput, blur: blurInput })
</script>

<template>
    <MzCompatView
        class="u-input"
        :class="[
            border ? 'u-input--border' : '',
            validateState ? 'u-input--error' : '',
            disabled ? 'u-input--disabled' : '',
            customClass,
        ]"
        :style="rootStyle"
        @tap="inputClick"
    >
        <MzCompatTextarea
            v-if="type === 'textarea'"
            v-bind="keyboardAttrs"
            ref="nativeInput"
            class="u-input__input u-input__textarea"
            :style="getStyle"
            :value="inputValue"
            :placeholder="getPlaceholder"
            :placeholder-style="getPlaceholderStyle"
            :placeholder-color="placeholderColor"
            :maxlength="inputMaxlength"
            :readonly="inputReadonlyAttribute"
            :disabled="inputDisabledAttribute"
            :confirm-type="confirmType"
            :send-composing-input="webComposingInput"
            @input="handleInput"
            @blur="handleBlur"
            @focus="onFocus"
            @confirm="onConfirm"
            @compositionend="finishWebComposition"
         />
        <!-- select / idcard 等 Lynx 不支持的 type 会退化为 text,见 nativeInputType -->
        <MzCompatInput
            v-else
            v-bind="keyboardAttrs"
            ref="nativeInput"
            class="u-input__input"
            :type="nativeInputType"
            :style="getStyle"
            :value="inputValue"
            :placeholder="getPlaceholder"
            :placeholder-style="getPlaceholderStyle"
            :placeholder-color="placeholderColor"
            :maxlength="inputMaxlength"
            :readonly="inputReadonlyAttribute"
            :disabled="inputDisabledAttribute"
            :confirm-type="confirmType"
            :send-composing-input="webComposingInput"
            @focus="onFocus"
            @blur="handleBlur"
            @input="handleInput"
            @confirm="onConfirm"
            @compositionend="finishWebComposition"
         />

        <!-- 透明遮罩:readonly / select / disabled 时盖住输入区域,拦截原生输入;
         点击冒泡到根节点由 inputClick 统一处理(不在此处再挂 @tap,否则 click 会派发两次)。
         上游用 @tap.stop,vue-lynx 事件修饰符支持情况不确定,这里改用冒泡方案 -->
        <MzCompatView v-if="isReadonly || disabled" class="u-input__readonly-overlay" />

        <MzCompatView class="u-input__right-icon">
            <!-- 清除控件 -->
            <MzCompatView v-if="showClear" class="u-input__right-icon__item" :style="iconWrapStyle">
                <UIcon :size="currentIconSize" name="close-circle-fill" color="var(--u-light-color)" @click="onClear" />
            </MzCompatView>
            <!-- 密码明文切换 -->
            <MzCompatView v-if="passwordIcon && type === 'password'" class="u-input__right-icon__item" :style="iconWrapStyle">
                <UIcon
                    :size="currentIconSize"
                    :name="!showPassword ? 'eye' : 'eye-fill'"
                    color="var(--u-light-color)"
                    @click="togglePassword"
                />
            </MzCompatView>
            <!-- select 下拉箭头:Lynx 无 picker,仅做视觉标识,由使用方监听 click 自行弹选择器 -->
            <MzCompatView
                v-if="type === 'select'"
                class="u-input__right-icon--select u-input__right-icon__item"
                :style="selectItemStyle"
            >
                <UIcon name="arrow-down-fill" :size="selectIconSize" color="var(--u-light-color)" />
            </MzCompatView>
        </MzCompatView>

        <!-- 字数统计,仅 textarea 有效 -->
        <MzCompatText v-if="type === 'textarea' && count" class="u-input__count" :style="countStyle">
            {{ inputValue.length }}/{{ maxlength }}
        </MzCompatText>
    </MzCompatView>
</template>

<style lang="scss" scoped>
/* .u-input 根节点样式(flex 布局/padding/边框/圆角/禁用底色)全部写在 rootStyle 内联:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效。
   保留 u-input 类名,便于使用方在父作用域中覆盖样式。 */

.u-input {
    &__input {
        flex: 1;
        width: auto;
        align-self: center;
        background-color: transparent;
        border-width: 0;
        padding: 0;
    }

    &__textarea {
        width: auto;
        flex: 1;
    }

    &__readonly-overlay {
        position: absolute;
        top: 0;
        right: 0;
        bottom: 0;
        left: 0;
        background-color: transparent;
        /* Same-layer DOM order keeps the readonly cover above the native input,
     and following right-side controls above the cover without escaping scroll. */
        z-index: 0;
    }

    &__right-icon {
        display: flex;
        flex-direction: row;
        align-items: center;
        position: relative;
        z-index: 0;
    }

    &__right-icon__item {
        display: flex;
        flex-direction: row;
        align-items: center;
    }

    &__right-icon--select {
        transition: transform 0.4s;
    }

    &__count {
        position: absolute;
        right: 1px;
        bottom: 0;
        font-size: 24rpx;
        color: var(--u-tips-color);
        background-color: var(--u-bg-white);
        padding: 1px 4px;
        border-radius: 10px;
        z-index: 0;
    }
}
</style>
