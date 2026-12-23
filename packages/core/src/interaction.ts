import { MizarError } from './errors.ts';

export interface ActionSheetOptions { itemList: string[]; title?: string; cancelText?: string }
/** Cancellation is a result; a cancelled sheet never invents a selected index. */
export interface ActionSheetResult { tapIndex: number | null; cancel: boolean }
export interface PromptOptions {
  title: string; content?: string; value?: string; placeholder?: string;
  maxlength?: number; confirmText?: string; cancelText?: string;
}
/** Cancelled input is not returned to callers. This is not a password-entry API. */
export interface PromptResult { confirm: boolean; cancel: boolean; value: string | null }
function invalid(message: string): never { throw new MizarError('INVALID_ARGUMENT', message); }
function fields(input: unknown, keys: string[]): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('Interaction options must be an object');
  const descriptors = Object.getOwnPropertyDescriptors(input);
  if (Reflect.ownKeys(descriptors).some(key => typeof key !== 'string' || !keys.includes(key) || !('value' in descriptors[key]))) invalid('Unknown interaction option or accessor');
  return Object.fromEntries(Object.entries(descriptors).map(([key, descriptor]) => [key, descriptor.value]));
}
function text(value: unknown, fallback: string, maximum: number, name: string): string {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || value.length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) invalid(`Invalid ${name}`);
  return value;
}
export function normalizeActionSheet(input: unknown): Required<ActionSheetOptions> {
  const value = fields(input, ['itemList', 'title', 'cancelText']);
  if (!Array.isArray(value.itemList) || value.itemList.length < 1 || value.itemList.length > 6) invalid('itemList must contain 1..6 choices');
  const items: string[] = [];
  for (let index = 0; index < value.itemList.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value.itemList, String(index));
    if (!descriptor || !('value' in descriptor)) invalid('itemList must not contain holes or accessors');
    const item = text(descriptor.value, '', 120, 'choice');
    if (!item.trim()) invalid('Choices must not be empty');
    items.push(item);
  }
  const cancelText = text(value.cancelText, '取消', 32, 'cancelText');
  if (!cancelText.trim()) invalid('cancelText must not be empty');
  return { itemList: items, title: text(value.title, '', 120, 'title'), cancelText };
}
export function normalizePrompt(input: unknown): Required<PromptOptions> {
  const value = fields(input, ['title', 'content', 'value', 'placeholder', 'maxlength', 'confirmText', 'cancelText']);
  if (typeof value.title !== 'string') invalid('Prompt title is required');
  const maxlength = value.maxlength === undefined ? 256 : value.maxlength;
  if (!Number.isInteger(maxlength) || Number(maxlength) < 1 || Number(maxlength) > 4096) invalid('maxlength must be an integer in 1..4096');
  const initial = text(value.value, '', Number(maxlength), 'value');
  const confirmText = text(value.confirmText, '确定', 32, 'confirmText');
  const cancelText = text(value.cancelText, '取消', 32, 'cancelText');
  if (!confirmText.trim() || !cancelText.trim()) invalid('Button labels must not be empty');
  return { title: text(value.title, '', 120, 'title'), content: text(value.content, '', 2048, 'content'), value: initial,
    placeholder: text(value.placeholder, '', 120, 'placeholder'), maxlength: Number(maxlength), confirmText, cancelText };
}
export function actionSheetResult(result: unknown, count: number): ActionSheetResult {
  const value = result as ActionSheetResult | undefined;
  if (!value || typeof value.cancel !== 'boolean' || (value.cancel ? value.tapIndex !== null : !Number.isInteger(value.tapIndex) || Number(value.tapIndex) < 0 || Number(value.tapIndex) >= count)) {
    throw new MizarError('SYSTEM_ERROR', 'Invalid ActionSheet receipt');
  }
  return { tapIndex: value.tapIndex, cancel: value.cancel };
}
export function promptResult(result: unknown, maxlength: number): PromptResult {
  const value = result as PromptResult | undefined;
  if (!value || typeof value.confirm !== 'boolean' || typeof value.cancel !== 'boolean' || value.confirm === value.cancel
      || (value.cancel ? value.value !== null : typeof value.value !== 'string' || value.value.length > maxlength)) {
    throw new MizarError('SYSTEM_ERROR', 'Invalid prompt receipt');
  }
  return { confirm: value.confirm, cancel: value.cancel, value: value.value };
}
