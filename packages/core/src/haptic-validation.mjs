import { sandboxFields } from './sandbox-files.mjs';
const invalid = message => { throw Object.assign(new Error(message), { code: 'INVALID_ARGUMENT' }); };

export function validateVibrateShort(input = {}) {
  const value = sandboxFields(input, ['type']);
  const type = value.type === undefined ? 'medium' : value.type;
  if (!['light', 'medium', 'heavy'].includes(type)) invalid('Unknown haptic type');
  return { type };
}
/** A single finite request only. No patterns, repeats or amplitude overrides. */
export function validateVibration(input) {
  const value = sandboxFields(input, ['duration']);
  if (!Number.isInteger(value.duration) || value.duration < 1 || value.duration > 1000) invalid('Vibration duration must be an integer within 1..1000ms');
  return { duration: value.duration };
}
export function validateScreenBrightness(input) {
  const value = sandboxFields(input, ['value']);
  if (typeof value.value !== 'number' || !Number.isFinite(value.value) || value.value < 0 || value.value > 1) invalid('Brightness must be within 0..1');
  return { value: value.value };
}
export function validateFeedbackNoArgs(input) {
  if (input !== undefined) sandboxFields(input, []);
}
export function validateNotificationFeedback(input) {
  const value = sandboxFields(input, ['type']);
  if (!['success', 'warning', 'error'].includes(value.type)) invalid('Unknown notification feedback type');
  return { type: value.type };
}
function styles(value, allowed) {
  if (!Array.isArray(value) || value.length > allowed.length
    || Reflect.ownKeys(value).some(key => key !== 'length' && (typeof key !== 'string' || !/^\d+$/.test(key) || String(Number(key)) !== key || Number(key) >= value.length))) invalid('Invalid haptic capability styles');
  const result = [];
  for (let index = 0; index < value.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value') || !allowed.includes(descriptor.value) || result.includes(descriptor.value)) invalid('Invalid haptic capability styles');
    result.push(descriptor.value);
  }
  return result;
}
/** A complete new receipt or fully absent legacy extension; never partial inference. */
export function validateHapticCapabilities(input, declared = {}) {
  const value = sandboxFields(input, ['platform', 'vibrateShort', 'vibrateLong', 'shortTypes', 'intensityControl', 'hardware', 'selectionFeedback', 'notificationFeedback', 'notificationTypes']);
  if (!['android', 'ios', 'harmony', 'web', 'mp-weixin', 'mp-alipay'].includes(value.platform)
    || ['vibrateShort', 'vibrateLong', 'intensityControl'].some(key => typeof value[key] !== 'boolean')
    || !(value.hardware === null || typeof value.hardware === 'boolean')) invalid('Invalid haptic capability receipt');
  const shortTypes = styles(value.shortTypes, ['light', 'medium', 'heavy']);
  if (value.vibrateShort !== (shortTypes.length > 0)
    || value.hardware === false && (value.vibrateShort || value.vibrateLong || value.intensityControl)) invalid('Invalid haptic capability receipt');
  const present = ['selectionFeedback', 'notificationFeedback', 'notificationTypes'].filter(key => Object.prototype.hasOwnProperty.call(value, key));
  let selectionFeedback = false, notificationFeedback = false, notificationTypes = [];
  if (present.length) {
    if (present.length !== 3 || typeof value.selectionFeedback !== 'boolean' || typeof value.notificationFeedback !== 'boolean') invalid('Incomplete semantic haptic capabilities');
    selectionFeedback = value.selectionFeedback; notificationFeedback = value.notificationFeedback;
    notificationTypes = styles(value.notificationTypes, ['success', 'warning', 'error']);
    if (notificationFeedback !== (notificationTypes.length > 0)
      || value.hardware === false && (selectionFeedback || notificationFeedback)) invalid('Invalid semantic haptic capabilities');
    const actual = sandboxFields(declared, ['selectionFeedback', 'notificationFeedback']);
    if (selectionFeedback && actual.selectionFeedback !== true || notificationFeedback && actual.notificationFeedback !== true) invalid('Semantic feedback lacks its actual operation declaration');
  }
  return { platform: value.platform, vibrateShort: value.vibrateShort, vibrateLong: value.vibrateLong, shortTypes,
    intensityControl: value.intensityControl, hardware: value.hardware, selectionFeedback, notificationFeedback, notificationTypes };
}
