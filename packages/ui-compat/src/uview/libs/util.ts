/**
 * lynx-uview 工具函数
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * 适配 Lynx:默认单位为 rpx(750 设计稿宽)
 */

/**
 * 数值(或数值字符串)追加单位,默认按 rpx 语义处理;非数值原样返回。
 * Mizar 的基础元素统一通过 rpx renderer 处理动态样式；保持 rpx 到该边界，
 * 使用当前 pane 的真实比例，避免 vw 将折叠屏子栏错误放大到整屏。
 */
export function addUnit(value?: string | number, unit = 'rpx'): string {
  if (value === undefined || value === null || value === '') return ''
  const v = String(value)
  if (!/^[+-]?(\d+)?\.?\d+$/.test(v)) return v
  if (unit === 'rpx') {
    return v + 'rpx'
  }
  return v + unit
}

/** Only CSS length tokens are converted. Quoted text and URL payloads are opaque. */
function normalizeInlineLengths(value: unknown): unknown {
  if (typeof value !== 'string' || !/rpx/i.test(value)) return value
  return value.replace(
    /url\((?:"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\\[\s\S]|[^)"'\\])*\)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|(^|[^\w.#\\\u0080-\uFFFF-])([+-]?(?:\d+\.?\d*|\.\d+))rpx(?![\w\u0080-\uFFFF-])/gi,
    (match, prefix: string | undefined, number: string | undefined) =>
      number === undefined ? match : `${prefix || ''}${addUnit(Number(number))}`,
  )
}

/** Semicolons in a data URL, quoted value or function are not declarations. */
function styleDeclarations(value: string): string[] {
  const declarations: string[] = []
  let start = 0
  let depth = 0
  let quote = ''
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index]
    if (character === '\\') { index += 1; continue }
    if (quote) {
      if (character === quote) quote = ''
    } else if (character === '"' || character === "'") quote = character
    else if (character === '(') depth += 1
    else if (character === ')') depth = Math.max(0, depth - 1)
    else if (character === ';' && depth === 0) {
      declarations.push(value.slice(start, index))
      start = index + 1
    }
  }
  declarations.push(value.slice(start))
  return declarations
}

/**
 * Normalize customStyle/inputStyle without mutating caller-owned objects.
 * Runtime styles do not pass through the rpx CSS build transform. Accept the
 * original uView rpx values here so every component gets the same Native/Web size.
 */
export function toStyle(
  style?: string | Record<string, any> | Array<string | Record<string, any>>,
): Record<string, any> {
  if (!style) return {}
  if (Array.isArray(style)) {
    return style.reduce<Record<string, any>>((acc, source) => {
      const next = toStyle(source)
      for (const key of Object.keys(next)) acc[key] = next[key]
      return acc
    }, {})
  }
  if (typeof style === 'string') {
    const obj: Record<string, any> = {}
    for (const seg of styleDeclarations(style)) {
      const i = seg.indexOf(':')
      if (i > 0) obj[seg.slice(0, i).trim()] = normalizeInlineLengths(seg.slice(i + 1).trim())
    }
    return obj
  }
  const obj: Record<string, any> = {}
  for (const key of Object.keys(style)) obj[key] = normalizeInlineLengths(style[key])
  return obj
}

let guidIndex = 0

/** 生成组件实例级别的唯一 id(静态自增,避免使用 Math.random) */
export function guid(prefix = 'u-'): string {
  guidIndex += 1
  return `${prefix}${guidIndex}`
}
