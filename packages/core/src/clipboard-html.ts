import { MizarError } from './errors.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
import type { ClipboardSource } from './clipboard-images.ts';
import type { MizarErrorCode } from './types.ts';

export interface GetClipboardHTMLOptions { maxBytes?: number }
export interface SetClipboardHTMLOptions { html: string; text: string }
export interface ClipboardHTMLRead { html: string | null; source: ClipboardSource }
export interface ClipboardHTMLWritten { written: true; source: ClipboardSource }
export interface ClipboardHTMLAPI {
  getClipboardHTML(options?: GetClipboardHTMLOptions): Promise<ClipboardHTMLRead>;
  setClipboardHTML(options: SetClipboardHTMLOptions): Promise<ClipboardHTMLWritten>;
}
export interface ClipboardHTMLPort {
  getClipboardHTML?(options: { maxBytes: number }): Promise<unknown>;
  setClipboardHTML?(options: SetClipboardHTMLOptions): Promise<unknown>;
}
export const clipboardHTMLOperations = ['getClipboardHTML', 'setClipboardHTML'] as const;
export function getClipboardHTMLSupport(adapter: ClipboardHTMLPort | undefined, details: object | undefined): Record<typeof clipboardHTMLOperations[number], boolean> {
  return Object.fromEntries(clipboardHTMLOperations.map(operation => {
    const family = details && Object.getOwnPropertyDescriptor(details, 'clipboardHTML');
    const flag = family && Object.prototype.hasOwnProperty.call(family, 'value') && family.value && Object.getOwnPropertyDescriptor(family.value, operation);
    return [operation, typeof adapter?.[operation] === 'function' && !!flag && Object.prototype.hasOwnProperty.call(flag, 'value') && flag.value === true];
  })) as Record<typeof clipboardHTMLOperations[number], boolean>;
}
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
function fields(input: unknown, allowed: string[], code: MizarErrorCode) {
  try { if (!input || typeof input !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) throw 0; return Object.assign(Object.create(null), sandboxFields(input, allowed)) as Record<string, unknown>; }
  catch { throw new MizarError(code, 'Invalid raw HTML clipboard fields'); }
}
function bytes(value: unknown, code: MizarErrorCode): number {
  if (typeof value !== 'string') throw new MizarError(code, 'Raw clipboard HTML and fallback must be strings');
  if (value.length > 65536) throw new MizarError('RESOURCE_EXHAUSTED', 'HTML clipboard text exceeds 64KiB');
  try { return sandboxUtf8Size(value); } catch { throw new MizarError(code, 'Clipboard text must contain valid UTF-8 Unicode'); }
}
function source(input: unknown): ClipboardSource {
  if (typeof input !== 'string' || !['android-clipboard', 'ios-pasteboard', 'harmony-pasteboard'].includes(input)) throw new MizarError('SYSTEM_ERROR', 'HTML clipboard requires an actual declared OS source');
  return input as ClipboardSource;
}
export function snapshotClipboardHTMLRead(input: unknown = {}): Readonly<{ maxBytes: number }> {
  const raw = fields(input, ['maxBytes'], 'INVALID_ARGUMENT'), maxBytes = raw.maxBytes === undefined ? 65536 : raw.maxBytes;
  if (typeof maxBytes !== 'number' || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 65536) throw new MizarError('INVALID_ARGUMENT', 'HTML clipboard read budget is 1..65536 UTF-8 bytes');
  return Object.freeze({ maxBytes });
}
export function snapshotClipboardHTMLWrite(input: unknown): Readonly<SetClipboardHTMLOptions> {
  const raw = fields(input, ['html', 'text'], 'INVALID_ARGUMENT');
  if (bytes(raw.html, 'INVALID_ARGUMENT') + bytes(raw.text, 'INVALID_ARGUMENT') > 65536) throw new MizarError('RESOURCE_EXHAUSTED', 'HTML plus explicit plain fallback exceeds 64KiB');
  return Object.freeze({ html: raw.html as string, text: raw.text as string });
}
export function validateClipboardHTMLRead(input: unknown, maxBytes: number): ClipboardHTMLRead {
  const raw = fields(input, ['html', 'source'], 'SYSTEM_ERROR'), backend = source(raw.source);
  if (raw.html !== null && bytes(raw.html, 'SYSTEM_ERROR') > maxBytes) throw new MizarError('RESOURCE_EXHAUSTED', 'Actual clipboard HTML exceeds the captured byte budget');
  return Object.freeze({ html: raw.html as string | null, source: backend });
}
export function validateClipboardHTMLWritten(input: unknown): ClipboardHTMLWritten {
  const raw = fields(input, ['written', 'source'], 'SYSTEM_ERROR'), backend = source(raw.source);
  if (raw.written !== true) throw new MizarError('SYSTEM_ERROR', 'The OS did not confirm raw HTML clipboard writing');
  return Object.freeze({ written: true, source: backend });
}
async function provider(work: () => Promise<unknown>) {
  try { return await work(); } catch (error) {
    let code: MizarErrorCode = 'SYSTEM_ERROR';
    try { const d = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined; if (d && 'value' in d && ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'PERMISSION_DENIED', 'SYSTEM_ERROR'].includes(d.value)) code = d.value; } catch {}
    throw new MizarError(code, 'The OS raw HTML clipboard operation did not complete');
  }
}
/** Manual foreground raw strings only. Never parse HTML, fetch a URL, inspect
 * unrelated clipboard records, or substitute plain text for missing HTML.
 */
export function createClipboardHTMLAPI(adapter: ClipboardHTMLPort | undefined, run: Runner, assertActive: () => void): ClipboardHTMLAPI {
  return {
    async getClipboardHTML(input = {}) {
      assertActive(); const snapshot = snapshotClipboardHTMLRead(input);
      return run('getClipboardHTML', 'SYSTEM_ERROR', async () => { assertActive(); if (!adapter?.getClipboardHTML) throw new MizarError('UNSUPPORTED', 'This target has no declared raw HTML clipboard reader'); const raw = await provider(() => adapter.getClipboardHTML!(snapshot)); assertActive(); return validateClipboardHTMLRead(raw, snapshot.maxBytes); });
    },
    async setClipboardHTML(input) {
      assertActive(); const snapshot = snapshotClipboardHTMLWrite(input);
      return run('setClipboardHTML', 'SYSTEM_ERROR', async () => { assertActive(); if (!adapter?.setClipboardHTML) throw new MizarError('UNSUPPORTED', 'This target has no declared raw HTML clipboard writer'); const raw = await provider(() => adapter.setClipboardHTML!(snapshot)); assertActive(); return validateClipboardHTMLWritten(raw); });
    },
  };
}
