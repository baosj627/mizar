/** 只处理打包时的可信配置。原生门禁在业务 Bundle 与 SDK 初始化之前读取独立资源。 */
const DEFAULT_STYLE = Object.freeze({
  backgroundColor: '#FFFFFF', titleColor: '#1F2329', textColor: '#555E6C', linkColor: '#E5484D',
  acceptBackgroundColor: '#F34F5E', acceptTextColor: '#FFFFFF',
  refuseBackgroundColor: '#F5F5F7', refuseTextColor: '#687080',
  borderRadius: 20, maxWidth: 360, titleFontSize: 20, textFontSize: 15, buttonFontSize: 16,
});
const styleBounds = { borderRadius: [0, 48], maxWidth: [240, 640], titleFontSize: [14, 32], textFontSize: [12, 24], buttonFontSize: [12, 24] };
function fail(message) { throw Object.assign(new Error(`隐私弹窗配置错误：${message}`), { code: 'MIZAR_PRIVACY_CONFIG' }); }
function record(value, name, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail(`${name} 必须是普通对象`);
  if (Object.keys(value).some(key => !allowed.includes(key))) fail(`${name} 含有不支持的字段`);
  return value;
}
function text(value, name, maximum, multiline = false) {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum
      || (multiline ? /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/ : /[\x00-\x1F\x7F]/).test(value)) fail(`${name} 不是有效文本`);
  return value;
}
function agreement(value) {
  record(value, 'agreements', ['id', 'title', 'url']);
  if (typeof value.id !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/.test(value.id)) fail('协议 id 必须是唯一的短英文标识');
  const title = text(value.title, '协议标题', 80), raw = text(value.url, '协议地址', 2048);
  if (/[\s\\]/.test(raw)) fail('协议地址不能含空白或反斜杠');
  let url;
  try { url = new URL(raw); } catch { fail('协议地址必须是 HTTPS URL'); }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) fail('协议地址只允许无账号密码的 HTTPS URL');
  return { id: value.id, title, url: url.href };
}

export function normalizePrivacyPrompt(input, { appName = '本应用' } = {}) {
  if (input === undefined) return { schema: 1, enabled: false };
  record(input, 'native.privacy', ['enabled', 'version', 'title', 'content', 'agreements', 'acceptText', 'refuseText', 'style']);
  if (input.enabled !== undefined && typeof input.enabled !== 'boolean') fail('enabled 必须是布尔值');
  if (input.enabled === false) return { schema: 1, enabled: false };
  const version = text(input.version, 'version', 64);
  if (version.trim() !== version) fail('version 不能包含首尾空白');
  if (!Array.isArray(input.agreements) || input.agreements.length < 1 || input.agreements.length > 8) fail('启用时需配置 1 至 8 份真实协议');
  const agreements = input.agreements.map(agreement), ids = new Set(agreements.map(item => item.id));
  if (ids.size !== agreements.length) fail('协议 id 不能重复');
  const acceptText = text(input.acceptText ?? '同意并进入', 'acceptText', 24);
  const refuseText = text(input.refuseText ?? '暂不同意', 'refuseText', 24);
  if (acceptText.trim() === refuseText.trim()) fail('同意和拒绝按钮文案不能相同');
  const defaultContent = [{ text: `欢迎使用${text(appName, '应用名', 120)}。我们重视您的个人信息与隐私保护。开始使用前，请仔细阅读并充分理解` }];
  agreements.forEach((item, index) => {
    if (index > 0) defaultContent.push({ text: index === agreements.length - 1 ? '和' : '、' });
    defaultContent.push({ link: item.id });
  });
  defaultContent.push({ text: `。\n点击“${acceptText}”后继续使用；选择“${refuseText}”将退出应用。` });
  const source = input.content ?? defaultContent;
  if (!Array.isArray(source) || source.length < 1 || source.length > 50) fail('content 需为 1 至 50 个文本或链接片段');
  const linked = new Set();
  const content = source.map(item => {
    record(item, 'content 片段', ['text', 'link']);
    const hasText = Object.prototype.hasOwnProperty.call(item, 'text');
    if (hasText === Object.prototype.hasOwnProperty.call(item, 'link')) fail('每个 content 片段只能包含 text 或 link');
    if (hasText) return { text: text(item.text, '正文', 12000, true) };
    if (typeof item.link !== 'string' || !ids.has(item.link)) fail('content 引用了不存在的协议 id');
    linked.add(item.link); return { link: item.link };
  });
  if (linked.size !== agreements.length) fail('正文必须展示所有已配置协议的链接');
  const title = text(input.title ?? '服务协议与隐私政策', 'title', 120);
  const style = { ...DEFAULT_STYLE };
  if (input.style !== undefined) {
    record(input.style, 'style', Object.keys(DEFAULT_STYLE));
    for (const [key, value] of Object.entries(input.style)) {
      if (key in styleBounds) {
        const [min, max] = styleBounds[key];
        if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) fail(`${key} 必须在 ${min} 至 ${max} 之间`);
      } else if (typeof value !== 'string' || !/^#[a-fA-F0-9]{6}$/.test(value)) fail(`${key} 必须是 #RRGGBB 颜色`);
      style[key] = value;
    }
  }
  const output = { schema: 1, enabled: true, version, title, content, agreements, acceptText, refuseText, style };
  if (new TextEncoder().encode(JSON.stringify(output)).length > 65536
      || content.reduce((total, item) => total + (item.text?.length ?? 0), 0) > 12000) fail('配置内容超过长度限制');
  return output;
}
