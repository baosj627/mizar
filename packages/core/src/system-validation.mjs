// Shared with the DOM host; does not need a URL constructor in Lynx BG.
export const permissionNames = Object.freeze(['camera', 'microphone', 'photos', 'location', 'notifications', 'videos', 'photos-add-only',
  'location-when-in-use', 'contacts', 'calendar', 'calendar-write-only', 'calendar-full-access', 'reminders', 'speech',
  'app-tracking-transparency', 'bluetooth', 'bluetooth-scan', 'bluetooth-connect', 'bluetooth-advertise']);
function invalid(message) { const error = new Error(message); error.code = 'INVALID_ARGUMENT'; throw error; }
const controls = /[\u0000-\u001f\u007f-\u009f]/;
function malformedUnicode(value) {
  for (let index = 0; index < value.length; index++) {
    const point = value.charCodeAt(index);
    if (point >= 0xD800 && point <= 0xDBFF) {
      const next = value.charCodeAt(++index);
      if (!(next >= 0xDC00 && next <= 0xDFFF)) return true;
    } else if (point >= 0xDC00 && point <= 0xDFFF) return true;
  }
  return false;
}
function object(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) invalid('Unexpected system operation options');
}
function hostname(value) {
  if (value.length > 253) return false;
  if (value.startsWith('[') && value.endsWith(']')) {
    const address = value.slice(1, -1);
    if (!/^[0-9a-f:]+$/i.test(address) || address.includes(':::') || address.split('::').length > 2) return false;
    const groups = address.split(':').filter(Boolean);
    return groups.every(group => group.length <= 4) && (address.includes('::') ? groups.length < 8 : groups.length === 8 && !address.startsWith(':') && !address.endsWith(':'));
  }
  if (/^[0-9.]+$/.test(value)) return value.split('.').length === 4 && value.split('.').every(part => /^(0|[1-9][0-9]{0,2})$/.test(part) && Number(part) <= 255);
  return value.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}
export function validateOpenURL(options) {
  object(options, ['url', 'allowedSchemes']); const url = options.url;
  if (typeof url !== 'string' || url.length > 8192 || /[\s\\\u0000-\u001f\u007f-\u009f]/.test(url) || /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(url) || malformedUnicode(url)) invalid('url must be an absolute external URL without whitespace or controls');
  const scheme = /^([a-z][a-z0-9+.-]*):(.+)$/i.exec(url)?.[1].toLowerCase();
  // External application handoff, not script execution, document rendering,
  // private-file sharing or Android Intent deserialization. No vendor allowlist.
  if (!scheme || ['javascript', 'vbscript', 'data', 'blob', 'file', 'content', 'intent', 'about'].includes(scheme)) invalid('URL scheme is not an external application link');
  if (scheme === 'http' || scheme === 'https') {
    const match = /^https?:\/\/(\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::([0-9]{1,5}))?(?:[/?#][^]*)?$/i.exec(url);
    if (!match || !hostname(match[1]) || match[2] && (Number(match[2]) < 1 || Number(match[2]) > 65535)) invalid('HTTP(S) URL requires a valid host and port without credentials');
  }
  const allowed = options.allowedSchemes;
  if (allowed !== undefined) {
    if (!Array.isArray(allowed) || Array.from(allowed).some(value => typeof value !== 'string' || !/^[a-z][a-z0-9+.-]*$/i.test(value) || /\s/.test(value))) invalid('allowedSchemes must contain protocol names without colons');
    if (!allowed.some(value => value.toLowerCase() === scheme)) invalid('URL scheme is not allowed by this call');
  }
  // The per-call policy is enforced here; hosts receive the untouched URI only.
  return { url };
}
export function validatePhoneCall(options) {
  object(options, ['phoneNumber']); const value = options.phoneNumber;
  if (typeof value !== 'string' || value.length > 64 || controls.test(value) || !/^\+?[0-9 ()-]+$/.test(value)) invalid('phoneNumber may only contain a leading +, digits, spaces, parentheses and hyphens');
  const phoneNumber = value.replace(/[ ()-]/g, '');
  if (!/^\+?[0-9]{1,20}$/.test(phoneNumber)) invalid('phoneNumber requires 1 to 20 digits');
  return { phoneNumber };
}
export function validateComposeEmail(options) {
  object(options, ['to', 'subject', 'body']);
  if (!Array.isArray(options.to) || options.to.length < 1 || options.to.length > 20) invalid('to requires 1 to 20 email addresses');
  for (const address of options.to) {
    if (typeof address !== 'string' || address.length > 254 || /[^\x21-\x7e]/.test(address)) invalid('Invalid email address');
    const match = /^([a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*)@([a-z0-9.-]+)$/i.exec(address);
    if (!match || match[1].length > 64 || !match[2].includes('.') || !hostname(match[2]) || /^[0-9.]+$/.test(match[2])) invalid('Only ASCII dot-atom mailboxes with a DNS domain are supported');
  }
  for (const [key, max] of [['subject', 200], ['body', 10000]]) {
    const value = options[key];
    if (value !== undefined && (typeof value !== 'string' || value.length > max || malformedUnicode(value) || (key === 'subject' ? controls : /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/).test(value))) invalid(`Invalid email ${key}`);
  }
  return { to: [...options.to], ...(options.subject !== undefined ? { subject: options.subject } : {}), ...(options.body !== undefined ? { body: options.body } : {}) };
}
export function composeEmailURI(options) {
  const value = validateComposeEmail(options);
  const encode = text => encodeURIComponent(text).replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  const query = ['subject', 'body'].filter(key => value[key] !== undefined).map(key => `${key}=${encode(value[key])}`);
  return `mailto:${value.to.map(encode).join(',')}${query.length ? `?${query.join('&')}` : ''}`;
}
export function validateComposeSMS(input) {
  const bad = () => invalid('Invalid SMS editor options');
  if (!input || typeof input !== 'object' || Array.isArray(input)) bad();
  const value = {};
  for (const key of Reflect.ownKeys(input)) {
    const field = Object.getOwnPropertyDescriptor(input, key);
    if (typeof key !== 'string' || !['to', 'body'].includes(key) || !field || !Object.prototype.hasOwnProperty.call(field, 'value')) bad();
    value[key] = field.value;
  }
  if (!Array.isArray(value.to) || value.to.length < 1 || value.to.length > 10) bad();
  if (Reflect.ownKeys(value.to).some(key => key !== 'length' && (typeof key !== 'string' || !/^(?:0|[1-9][0-9]*)$/.test(key) || +key >= value.to.length))) bad();
  const to = [];
  for (let index = 0; index < value.to.length; index++) {
    const field = Object.getOwnPropertyDescriptor(value.to, String(index));
    if (!field || !Object.prototype.hasOwnProperty.call(field, 'value')) bad();
    to.push(validatePhoneCall({ phoneNumber: field.value }).phoneNumber);
  }
  if (new Set(to).size !== to.length) bad();
  if (value.body !== undefined && (typeof value.body !== 'string' || value.body.length > 10000 || malformedUnicode(value.body) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(value.body))) bad();
  return { to, ...(value.body !== undefined ? { body: value.body } : {}) };
}
export function validateSystemSettings(options) {
  object(options, ['section']);
  if (!['app', 'wifi', 'wireless', 'location', 'security', 'lock-password', 'bluetooth', 'data-roaming',
    'date', 'display', 'notifications', 'sound', 'storage', 'battery-optimization', 'nfc', 'device',
    'vpn', 'accessibility', 'development', 'hotspot'].includes(options.section)) invalid('Unknown system settings section');
  return { section: options.section };
}
export function validateKeepScreenOn(options) {
  object(options, ['keepScreenOn']);
  if (typeof options.keepScreenOn !== 'boolean') invalid('keepScreenOn must be a boolean');
  return { keepScreenOn: options.keepScreenOn };
}
