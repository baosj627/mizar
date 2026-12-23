export interface PrivacyAgreement { id: string; title: string; url: string }
export interface PrivacyContentPart { text?: string; link?: string }
export interface PrivacyPromptStyle {
  backgroundColor: string; titleColor: string; textColor: string; linkColor: string;
  acceptBackgroundColor: string; acceptTextColor: string; refuseBackgroundColor: string; refuseTextColor: string;
  borderRadius: number; maxWidth: number; titleFontSize: number; textFontSize: number; buttonFontSize: number;
}
export interface PrivacyPromptConfig {
  schema: number; enabled: boolean; version: string; title: string; content: PrivacyContentPart[];
  agreements: PrivacyAgreement[]; acceptText: string; refuseText: string; style: PrivacyPromptStyle;
}

export function privacyPromptDefaults(): PrivacyPromptConfig {
  return { schema: 1, enabled: false, version: '', title: '温馨提示', content: [], agreements: [],
    acceptText: '同意并进入', refuseText: '暂不同意', style: {
      backgroundColor: '#FFFFFF', titleColor: '#1F2329', textColor: '#555E6C', linkColor: '#E5484D',
      acceptBackgroundColor: '#F34F5E', acceptTextColor: '#FFFFFF', refuseBackgroundColor: '#F5F5F7', refuseTextColor: '#687080',
      borderRadius: 20, maxWidth: 360, titleFontSize: 20, textFontSize: 15, buttonFontSize: 16
    } };
}
function object(value: object, names: string[], count: number): boolean {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === count &&
    Object.keys(value).every((name: string): boolean => names.includes(name));
}
function text(value: string, maximum: number, multiline: boolean = false): boolean {
  if (typeof value !== 'string' || value.length > maximum || (multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/ : /[\u0000-\u001f\u007f-\u009f]/).test(value)) return false;
  for (let index = 0; index < value.length; index++) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      if (++index >= value.length || value.charCodeAt(index) < 0xdc00 || value.charCodeAt(index) > 0xdfff) return false;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) return false;
  }
  return true;
}
export function privacyAgreementURL(value: string): boolean {
  if (!text(value, 4096) || /[\s\\]/u.test(value)) return false;
  if (!/^https:\/\/(?:[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?|\[[A-Fa-f0-9:.]+\])(?::[0-9]{1,5})?(?:[/?#][^\s]*)?$/.test(value)) return false;
  try { return !/[\u0000-\u001f\u007f-\u009f\\]/.test(decodeURIComponent(value)); } catch (_) { return false; }
}
function range(value: number, minimum: number, maximum: number): boolean { return typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum; }
function validStyle(style: PrivacyPromptStyle): boolean {
  const colors = ['backgroundColor', 'titleColor', 'textColor', 'linkColor', 'acceptBackgroundColor', 'acceptTextColor', 'refuseBackgroundColor', 'refuseTextColor'];
  if (!object(style, colors.concat(['borderRadius', 'maxWidth', 'titleFontSize', 'textFontSize', 'buttonFontSize']), 13)) return false;
  const values = [style.backgroundColor, style.titleColor, style.textColor, style.linkColor, style.acceptBackgroundColor, style.acceptTextColor, style.refuseBackgroundColor, style.refuseTextColor];
  return values.every((value: string): boolean => typeof value === 'string' && /^#[0-9A-Fa-f]{6}$/.test(value)) &&
    range(style.borderRadius, 0, 48) && range(style.maxWidth, 240, 640) && range(style.titleFontSize, 14, 32) &&
    range(style.textFontSize, 12, 24) && range(style.buttonFontSize, 12, 24);
}

/** 只解析打包内的声明；坏 JSON、未知字段和无效 HTTPS 协议都不能当成“关闭门禁”。 */
export function parsePrivacyPrompt(raw: string): PrivacyPromptConfig {
  if (typeof raw !== 'string' || raw.length > 131072) throw new Error('隐私提示配置过大。');
  const value = JSON.parse(raw) as PrivacyPromptConfig;
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.schema !== 1 || typeof value.enabled !== 'boolean') throw new Error('隐私提示配置无效。');
  if (!value.enabled) {
    if (!object(value, ['schema', 'enabled'], 2)) throw new Error('关闭状态的隐私提示配置无效。');
    return privacyPromptDefaults();
  }
  if (!object(value, ['schema', 'enabled', 'version', 'title', 'content', 'agreements', 'acceptText', 'refuseText', 'style'], 9) ||
    !text(value.version, 64) || !value.version.trim() || !text(value.title, 200) || !value.title.trim() ||
    !text(value.acceptText, 200) || !value.acceptText.trim() || !text(value.refuseText, 200) || !value.refuseText.trim() ||
    !validStyle(value.style) || !Array.isArray(value.agreements) || value.agreements.length < 1 || value.agreements.length > 8 ||
    !Array.isArray(value.content) || value.content.length < 1 || value.content.length > 50) throw new Error('隐私提示字段无效。');
  const ids: string[] = [];
  for (const agreement of value.agreements) {
    if (!object(agreement, ['id', 'title', 'url'], 3) || typeof agreement.id !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(agreement.id) || ids.includes(agreement.id) ||
      !text(agreement.title, 200) || !agreement.title.trim() || !privacyAgreementURL(agreement.url)) throw new Error('隐私协议链接无效。');
    ids.push(agreement.id);
  }
  let characters = 0;
  for (const part of value.content) {
    if (object(part, ['text'], 1) && text(part.text!, 12000, true)) characters += part.text!.length;
    else if (!(object(part, ['link'], 1) && typeof part.link === 'string' && ids.includes(part.link))) throw new Error('隐私提示正文无效。');
  }
  if (characters > 12000) throw new Error('隐私提示正文过大。');
  return value;
}
