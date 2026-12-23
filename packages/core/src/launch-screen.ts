import { MizarError } from './errors.ts';
import { validateTransferUrl } from './transfer.ts';
import type { LaunchScreenOptions, LaunchScreenResult, LaunchScreenUpdateOptions } from './types.ts';

export type NormalizedLaunchScreenOptions = Required<Omit<LaunchScreenOptions, 'image' | 'logo' | 'actionText'>> & Pick<LaunchScreenOptions, 'image' | 'logo' | 'actionText'>;
const imageFields = ['title', 'description', 'image', 'logo', 'actionText', 'brandFallback', 'backgroundColor', 'skipText'] as const;
function validateFields(input: unknown, allowed: readonly string[]): asserts input is Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.includes(key))) throw new MizarError('INVALID_ARGUMENT', 'Invalid launch screen options');
}
function copyText(value: unknown, name: string, limit: number, empty = false): string {
  if (typeof value !== 'string' || value.length > limit || (!empty && !value.trim()) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) throw new MizarError('INVALID_ARGUMENT', `Invalid launch screen ${name}`);
  return value;
}
function bitmap(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 2 * 1024 * 1024) throw new MizarError('INVALID_ARGUMENT', 'Invalid launch screen image');
  if (/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/]+=*$/i.test(value)) return value;
  if (/^(?:\.\/|\/)[a-z0-9_./-]+\.(?:png|jpe?g|webp|gif)$/i.test(value) && !value.split('/').includes('..')) return value;
  return validateTransferUrl(value);
}
export function normalizeLaunchScreenUpdate(input: LaunchScreenUpdateOptions): LaunchScreenUpdateOptions {
  validateFields(input, imageFields);
  const output: LaunchScreenUpdateOptions = {};
  for (const name of ['title', 'description', 'actionText', 'skipText'] as const) if (input[name] !== undefined) {
    output[name] = copyText(input[name], name, name === 'title' ? 60 : name === 'description' ? 240 : 20, name === 'description');
  }
  for (const name of ['image', 'logo'] as const) if (input[name] !== undefined) output[name] = bitmap(input[name]);
  if (input.brandFallback !== undefined) {
    if (typeof input.brandFallback !== 'boolean') throw new MizarError('INVALID_ARGUMENT', 'Invalid launch screen brandFallback');
    output.brandFallback = input.brandFallback;
  }
  if (input.backgroundColor !== undefined) {
    if (typeof input.backgroundColor !== 'string' || !/^#(?:[a-f0-9]{3}|[a-f0-9]{6}|[a-f0-9]{8})$/i.test(input.backgroundColor)) throw new MizarError('INVALID_ARGUMENT', 'Launch screen backgroundColor must be a hex colour');
    output.backgroundColor = input.backgroundColor;
  }
  return output;
}

/** Runtime content only; no ad network, tracking, navigation or OS splash. */
export function normalizeLaunchScreen(input: LaunchScreenOptions): NormalizedLaunchScreenOptions {
  const invalid = (message: string): never => { throw new MizarError('INVALID_ARGUMENT', message); };
  validateFields(input, [...imageFields, 'presentation', 'duration', 'skipAfter']);
  const { presentation: requested, duration: inputDuration, skipAfter: inputSkipAfter, ...fields } = input;
  // Image presentations have an internal empty heading when normalized again
  // by the provider; content presentations still require a nonempty heading.
  const values = normalizeLaunchScreenUpdate(fields.title === '' ? { ...fields, title: undefined } : fields);
  const title = values.title ?? '';
  const presentation = requested ?? (title ? 'content' : 'image');
  if (presentation !== 'content' && presentation !== 'image') return invalid('Invalid launch screen presentation');
  if (presentation === 'content' && !title) invalid('Content launch screen requires a title');
  if (presentation === 'image' && !values.image) invalid('Image launch screen requires an image');
  const duration = inputDuration ?? 5000;
  const skipAfter = inputSkipAfter ?? 0;
  if (typeof duration !== 'number' || !Number.isInteger(duration) || duration < 1000 || duration > 60000) return invalid('Launch screen duration must be 1000..60000 ms');
  if (typeof skipAfter !== 'number' || !Number.isInteger(skipAfter) || skipAfter < 0 || skipAfter >= duration) return invalid('Launch screen skipAfter must be smaller than duration');
  return { ...values, title, description: values.description ?? '', image: values.image, logo: values.logo, actionText: values.actionText,
    presentation, brandFallback: values.brandFallback ?? false, backgroundColor: values.backgroundColor ?? '#ffffff', skipText: values.skipText ?? '跳过', duration, skipAfter };
}
export function validateLaunchResult(value: LaunchScreenResult): LaunchScreenResult {
  if (!value || !['skip', 'timeout', 'action', 'dismiss', 'back'].includes(value.reason)) throw new MizarError('SYSTEM_ERROR', 'Invalid launch screen result');
  return { reason: value.reason };
}
