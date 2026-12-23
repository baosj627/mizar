/**
 * lynx-uview 简化版表单校验器
 * 对标 uview-pro 0.6.15 内置的 async-validator(libs/util/async-validator.js)
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/form.html
 *
 * 与 async-validator 的差异清单:
 * - 上游打包了完整的 async-validator(压缩版 UMD),lynx-uview 不引入第三方依赖,
 *   这里按 async-validator 的核心语义手写实现,覆盖 required / type / pattern /
 *   min / max / len / whitespace / enum / transform / validator / asyncValidator;
 * - 保留 async-validator 的关键行为:
 *   1) 规则对象里写了 validator(或 asyncValidator)时,该条规则只跑自定义校验,
 *      同一对象里的 required/pattern/min 等内置校验不再执行(与上游 getValidationMethod 一致);
 *   2) 值为空且 required 不为 true 时,该条规则直接通过(不做 min/max/pattern 校验);
 *   3) 规则命中错误且写了 message 时,一律用 message 覆盖内置提示文案;
 *   4) 正则用 pattern.lastIndex = 0 复位,兼容官方示例里带 /g 的写法;
 *   5) 一个字段的多条规则串行执行,遇到第一条错误即停(等价上游 firstFields: true);
 * - 未实现的上游能力:嵌套 fields / defaultField 递归校验、date 类型、
 *   自定义 messages 覆盖、i18n 文案;内置兜底文案沿用 async-validator 的英文模板
 *   (实际使用请在规则里写 message,uview 官方示例也都是这么写的);
 * - 不依赖任何 uni/wx API。
 */

/** 规则触发方式:blur-失去焦点触发,change-值变化触发 */
export type FormRuleTrigger = 'blur' | 'change'

/** 规则校验类型(与 async-validator 的 type 对齐,保留常用项) */
export type FormRuleType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'integer'
  | 'float'
  | 'array'
  | 'object'
  | 'method'
  | 'email'
  | 'url'
  | 'hex'
  | 'pattern'

/** 自定义校验函数的回调:传入 Error / 字符串表示校验失败,不传表示通过 */
export type FormValidatorCallback = (error?: string | Error) => void

/** 单条校验规则 */
export interface FormRuleItem {
  /** 是否必填 */
  required?: boolean
  /** 校验失败时的提示文案 */
  message?: string
  /** 触发方式,可为单个或数组,如 'blur' / ['blur', 'change'] */
  trigger?: FormRuleTrigger | FormRuleTrigger[] | string | string[]
  /** 校验类型,默认 string(写了 pattern 且未写 type 时默认 pattern) */
  type?: FormRuleType
  /** 正则校验 */
  pattern?: RegExp
  /** 最小值(数值类型比大小,字符串/数组比长度) */
  min?: number
  /** 最大值(数值类型比大小,字符串/数组比长度) */
  max?: number
  /** 精确长度(数值类型比相等,字符串/数组比长度) */
  len?: number
  /** 值为纯空格时是否算错误 */
  whitespace?: boolean
  /** 枚举值列表 */
  enum?: any[]
  /** 校验前对值做转换 */
  transform?: (value: any) => any
  /** 自定义同步校验:返回 true 通过,返回 false/Error 失败,也可调用 callback */
  validator?: (rule: FormRuleItem, value: any, callback: FormValidatorCallback) => boolean | Error | void | Promise<any>
  /** 自定义异步校验:调用 callback 或返回 Promise */
  asyncValidator?: (rule: FormRuleItem, value: any, callback: FormValidatorCallback) => void | Promise<any>
}

/** 单个字段的规则:一条或多条 */
export type FormRule = FormRuleItem | FormRuleItem[]

/** 表单规则集合:字段名 -> 规则 */
export type FormRules = Record<string, FormRule>

/* ------------------------------ 内置正则 ------------------------------ */

const EMAIL_RE =
  /^(([^<>()[\]\\.,;:\s@"]+(\.[^<>()[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/

const URL_RE =
  /^(?!mailto:)(?:(?:http|https|ftp):\/\/|\/\/)(?:\S+(?::\S*)?@)?(?:(?:(?:[1-9]\d?|1\d\d|2[01]\d|22[0-3])(?:\.(?:1?\d{1,2}|2[0-4]\d|25[0-5])){2}(?:\.(?:[0-9]\d?|1\d\d|2[0-4]\d|25[0-4]))|(?:(?:[a-z¡-￿0-9]+-*)*[a-z¡-￿0-9]+)(?:\.(?:[a-z¡-￿0-9]+-*)*[a-z¡-￿0-9]+)*(?:\.(?:[a-z¡-￿]{2,})))|localhost)(?::\d{2,5})?(?:(\/|\?|#)[^\s]*)?$/i

const HEX_RE = /^#?([a-f0-9]{6}|[a-f0-9]{3})$/i

/* ------------------------------ 工具函数 ------------------------------ */

/** 字符串语义的类型(这些类型下空字符串视为"空值") */
function isNativeStringType(type: FormRuleType): boolean {
  return type === 'string' || type === 'url' || type === 'hex' || type === 'email' || type === 'pattern'
}

/** 判断值是否为空(与 async-validator 的 isEmptyValue 等价) */
function isEmptyValue(value: any, type: FormRuleType): boolean {
  if (value === undefined || value === null) return true
  if (type === 'array' && Array.isArray(value) && value.length === 0) return true
  if (isNativeStringType(type) && typeof value === 'string' && value === '') return true
  return false
}

/** 获取规则的校验类型:未写 type 时,有 pattern 视为 pattern,否则 string */
function getRuleType(rule: FormRuleItem): FormRuleType {
  if (rule.type) return rule.type
  if (rule.pattern instanceof RegExp) return 'pattern'
  return 'string'
}

/** 类型校验(与 async-validator 的 types 表等价,去掉 date/regexp) */
function isTypeValid(value: any, type: FormRuleType): boolean {
  switch (type) {
    case 'number':
      return typeof value === 'number' && !isNaN(value)
    case 'integer':
      return typeof value === 'number' && !isNaN(value) && parseInt(String(value), 10) === value
    case 'float':
      return typeof value === 'number' && !isNaN(value) && parseInt(String(value), 10) !== value
    case 'array':
      return Array.isArray(value)
    case 'object':
      return typeof value === 'object' && !Array.isArray(value)
    case 'method':
      return typeof value === 'function'
    case 'boolean':
      return typeof value === 'boolean'
    case 'email':
      return typeof value === 'string' && EMAIL_RE.test(value) && value.length < 255
    case 'url':
      return typeof value === 'string' && URL_RE.test(value)
    case 'hex':
      return typeof value === 'string' && HEX_RE.test(value)
    case 'string':
      return typeof value === 'string'
    case 'pattern':
      // pattern 类型只做正则校验,类型本身不校验
      return true
    default:
      return true
  }
}

/**
 * 长度/大小校验。
 * 与 async-validator 的 range 一致:数值比大小,字符串比长度(代理对算 1 个字符),数组比长度。
 */
function checkRange(rule: FormRuleItem, value: any, field: string): string {
  const hasLen = typeof rule.len === 'number'
  const hasMin = typeof rule.min === 'number'
  const hasMax = typeof rule.max === 'number'
  if (!hasLen && !hasMin && !hasMax) return ''

  let key: 'number' | 'string' | 'array' | '' = ''
  if (typeof value === 'number') key = 'number'
  else if (typeof value === 'string') key = 'string'
  else if (Array.isArray(value)) key = 'array'
  if (!key) return ''

  let val: number = value
  if (key === 'array') val = (value as any[]).length
  // 字符串长度:把 UTF-16 代理对折算成 1 个字符,与 async-validator 一致
  if (key === 'string') val = (value as string).replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '_').length

  const unit = key === 'number' ? '' : key === 'array' ? ' in length' : ' characters'

  if (hasLen && val !== rule.len) {
    return key === 'number' ? `${field} must equal ${rule.len}` : `${field} must be exactly ${rule.len}${unit}`
  }
  if (hasMin && !hasMax && val < (rule.min as number)) {
    return key === 'number'
      ? `${field} cannot be less than ${rule.min}`
      : `${field} must be at least ${rule.min}${unit}`
  }
  if (hasMax && !hasMin && val > (rule.max as number)) {
    return key === 'number'
      ? `${field} cannot be greater than ${rule.max}`
      : `${field} cannot be longer than ${rule.max}${unit}`
  }
  if (hasMin && hasMax && (val < (rule.min as number) || val > (rule.max as number))) {
    return key === 'number'
      ? `${field} must be between ${rule.min} and ${rule.max}`
      : `${field} must be between ${rule.min} and ${rule.max}${unit}`
  }
  return ''
}

/** 内置校验(不含自定义 validator/asyncValidator),返回错误文案,空串表示通过 */
function builtinValidate(rule: FormRuleItem, value: any, field: string): string {
  const type = getRuleType(rule)
  const empty = isEmptyValue(value, type)

  // 必填
  if (rule.required && empty) return rule.message || `${field} is required`
  // 非必填且为空:后续规则一律跳过(与 async-validator 行为一致)
  if (empty) return ''

  // 纯空格
  if (rule.whitespace === true && typeof value === 'string' && /^\s+$/.test(value)) {
    return rule.message || `${field} cannot be empty`
  }

  // 类型
  if (!isTypeValid(value, type)) return rule.message || `${field} is not a valid ${type}`

  // 长度/大小
  const rangeMessage = checkRange(rule, value, field)
  if (rangeMessage) return rule.message || rangeMessage

  // 正则:lastIndex 复位,兼容 uview 官方示例里带 /g 的正则
  if (rule.pattern instanceof RegExp) {
    rule.pattern.lastIndex = 0
    if (!rule.pattern.test(String(value))) {
      return rule.message || `${field} value ${value} does not match pattern ${rule.pattern}`
    }
  }

  // 枚举
  if (Array.isArray(rule.enum) && rule.enum.indexOf(value) === -1) {
    return rule.message || `${field} must be one of ${rule.enum.join(',')}`
  }

  return ''
}

/** 把 callback 收到的各种错误形态归一为文案 */
function normalizeError(error: any, rule: FormRuleItem, field: string): string {
  let err = error
  if (Array.isArray(err)) err = err[0]
  if (!err) return ''
  if (err instanceof Error) return err.message || rule.message || `${field} fails`
  if (typeof err === 'string') return err || rule.message || `${field} fails`
  if (typeof err === 'object' && typeof err.message === 'string') return err.message
  return rule.message || `${field} fails`
}

/** 执行自定义校验(validator / asyncValidator) */
function runCustomValidator(
  fn: (rule: FormRuleItem, value: any, callback: FormValidatorCallback) => any,
  rule: FormRuleItem,
  value: any,
  field: string,
  done: (message: string) => void,
) {
  let finished = false
  const callback: FormValidatorCallback = (error?: string | Error) => {
    if (finished) return
    finished = true
    done(normalizeError(error, rule, field))
  }
  const result = fn(rule, value, callback)
  // 与 async-validator 一致:返回 true 通过,false 失败,Error 失败,Promise 按 resolve/reject 处理
  if (result === true) callback()
  else if (result === false) callback(new Error(rule.message || `${field} fails`))
  else if (result instanceof Error) callback(result)
  else if (result && typeof result.then === 'function') {
    result.then(
      () => callback(),
      (e: any) => callback(e),
    )
  }
  // 其余情况(返回 undefined)等待使用方主动调用 callback
}

/** 校验单条规则 */
function validateRule(rule: FormRuleItem, value: any, field: string, done: (message: string) => void) {
  let val = value
  if (typeof rule.transform === 'function') val = rule.transform(val)

  if (typeof rule.asyncValidator === 'function') {
    runCustomValidator(rule.asyncValidator, rule, val, field, done)
    return
  }
  if (typeof rule.validator === 'function') {
    runCustomValidator(rule.validator, rule, val, field, done)
    return
  }
  done(builtinValidate(rule, val, field))
}

/** 把用户写的规则(单对象/数组/函数)归一为规则数组 */
export function normalizeRules(rules: any): FormRuleItem[] {
  if (!rules) return []
  const list = Array.isArray(rules) ? rules : [rules]
  return list
    .filter((item: any) => !!item)
    .map((item: any) => (typeof item === 'function' ? ({ validator: item } as FormRuleItem) : (item as FormRuleItem)))
}

/**
 * 校验某个字段的一组规则:串行执行,遇到第一条错误即停(等价 async-validator 的 firstFields)
 * @param field 字段名(用于兜底文案)
 * @param value 字段值
 * @param rules 规则数组
 * @param callback 回调,参数为错误文案,空串表示校验通过
 */
export function validateRules(
  field: string,
  value: any,
  rules: FormRuleItem[],
  callback: (message: string) => void,
) {
  const list = normalizeRules(rules)
  if (list.length === 0) {
    callback('')
    return
  }
  let index = 0
  const next = () => {
    if (index >= list.length) {
      callback('')
      return
    }
    const rule = list[index]
    index += 1
    validateRule(rule, value, field, message => {
      if (message) callback(message)
      else next()
    })
  }
  next()
}
