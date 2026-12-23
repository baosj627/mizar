import { renderStyle } from './render-style.ts';

/** 小程序 text 不识别 Lynx 行数属性，统一转换为真实的 CSS 省略规则。 */
export function taroTextAttrs<T extends Record<string, unknown>>(attrs: T): T {
  const value = attrs['text-maxline'] ?? attrs.textMaxline ?? attrs['max-lines'] ?? attrs.maxLines;
  const lines = typeof value === 'number' || typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isInteger(lines) || lines < 1) return attrs;
  // 不裁切文案或固定文本高度，保留推荐标签缩进、字体和卡片已有的尺寸约束。
  const clamp = lines === 1
    ? { display: 'block', 'white-space': 'nowrap' }
    : { display: '-webkit-box', 'white-space': 'normal', '-webkit-box-orient': 'vertical', '-webkit-line-clamp': String(lines) };
  // WebView 使用 CSS；支持 max-lines 的小程序渲染器同时接收规范属性。
  return { ...attrs, 'max-lines': lines, overflow: 'ellipsis', style: renderStyle([attrs.style, { ...clamp, overflow: 'hidden', 'text-overflow': 'ellipsis' }]) };
}
