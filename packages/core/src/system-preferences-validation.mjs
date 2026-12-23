const failure = (code, message) => Object.assign(new Error(message), { code });
const keys = ['theme', 'language', 'region', 'timeZone', 'utcOffsetMinutes', 'fontScale', 'source', 'timestamp'];
const own = (input, name) => {
  const field = Object.getOwnPropertyDescriptor(input, name);
  if (!field || !Object.prototype.hasOwnProperty.call(field, 'value')) throw failure('SYSTEM_ERROR', 'Invalid system preferences receipt');
  return field.value;
};
/** Null means the source does not expose a field; never derive it from geography. */
export function validateSystemPreferences(input) {
  const bad = () => { throw failure('SYSTEM_ERROR', 'Invalid system preferences receipt'); };
  if (!input || typeof input !== 'object' || Array.isArray(input)) bad();
  const value = {};
  for (const key of keys) value[key] = own(input, key);
  if (!['light', 'dark', null].includes(value.theme)
    || !['android-configuration', 'ios-traits', 'harmony-configuration', 'browser', 'mini-program'].includes(value.source)
    || !Number.isSafeInteger(value.timestamp) || value.timestamp < 0) bad();
  if (value.language !== null && (typeof value.language !== 'string' || !/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(value.language) || value.language.length > 128)) bad();
  if (value.region !== null && (typeof value.region !== 'string' || !/^(?:[A-Z]{2}|[0-9]{3})$/.test(value.region))) bad();
  if (value.timeZone !== null && (typeof value.timeZone !== 'string' || !/^[A-Za-z0-9_+.:/-]{1,128}$/.test(value.timeZone))) bad();
  if (value.utcOffsetMinutes !== null && (!Number.isInteger(value.utcOffsetMinutes) || Math.abs(value.utcOffsetMinutes) > 840)) bad();
  if (value.fontScale !== null && (typeof value.fontScale !== 'number' || !Number.isFinite(value.fontScale) || value.fontScale <= 0 || value.fontScale > 10)) bad();
  return value;
}
export function systemPreferencesKey(value) { return keys.filter(key => key !== 'timestamp').map(key => JSON.stringify(value[key])).join('|'); }
export function systemPreferencesInput(action, input) {
  const bad = () => { throw failure('INVALID_ARGUMENT', 'Invalid system preferences options'); };
  if (!input || typeof input !== 'object' || Array.isArray(input)) bad();
  const fields = Reflect.ownKeys(input);
  if (action === 'getSystemPreferences') { if (fields.length) bad(); return {}; }
  if (!['startSystemPreferencesListener', 'stopSystemPreferencesListener'].includes(action)) throw failure('UNSUPPORTED', 'Unknown system preferences action');
  if (fields.length !== 1 || fields[0] !== 'subscriptionId') bad();
  const descriptor = Object.getOwnPropertyDescriptor(input, 'subscriptionId');
  if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value') || typeof descriptor.value !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(descriptor.value)) bad();
  return { subscriptionId: descriptor.value };
}
