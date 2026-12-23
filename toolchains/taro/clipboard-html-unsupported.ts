import { MizarError } from '../../packages/core/src/errors.ts';
import { sandboxFields, sandboxUtf8Size } from '../../packages/core/src/sandbox-files.mjs';
import type { ClipboardHTMLAPI, ClipboardHTMLPort, SetClipboardHTMLOptions } from '../../packages/core/src/clipboard-html.ts';
import type { MizarErrorCode } from '../../packages/core/src/types.ts';
export type { ClipboardHTMLAPI, ClipboardHTMLPort, GetClipboardHTMLOptions, SetClipboardHTMLOptions, ClipboardHTMLRead, ClipboardHTMLWritten } from '../../packages/core/src/clipboard-html.ts';
export const clipboardHTMLOperations = ['getClipboardHTML', 'setClipboardHTML'] as const;
// This exact target leaf always rejects both operations, even with a supplied
// provider. Its fine capabilities cannot be forged into executable support.
export function getClipboardHTMLSupport(_port: ClipboardHTMLPort | undefined, _details: object | undefined): Record<typeof clipboardHTMLOperations[number], boolean> {
  return { getClipboardHTML: false, setClipboardHTML: false };
}
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
const invalid = (code: MizarErrorCode = 'INVALID_ARGUMENT'): never => { throw new MizarError(code, 'Invalid HTML clipboard options'); };
function fields(input: unknown, allowed: string[]) {
  try { if (!input || typeof input !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) return invalid(); return Object.assign(Object.create(null), sandboxFields(input, allowed)) as Record<string, unknown>; } catch { return invalid(); }
}
function bytes(value: unknown): number {
  if (typeof value !== 'string') return invalid(); if (value.length > 65536) return invalid('RESOURCE_EXHAUSTED');
  try { return sandboxUtf8Size(value); } catch { return invalid(); }
}
export function snapshotClipboardHTMLRead(input: unknown = {}): Readonly<{ maxBytes: number }> {
  const raw = fields(input, ['maxBytes']), maxBytes = raw.maxBytes === undefined ? 65536 : raw.maxBytes;
  if (typeof maxBytes !== 'number' || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 65536) return invalid(); return Object.freeze({ maxBytes });
}
export function snapshotClipboardHTMLWrite(input: unknown): Readonly<SetClipboardHTMLOptions> {
  const raw = fields(input, ['html', 'text']); if (bytes(raw.html) + bytes(raw.text) > 65536) return invalid('RESOURCE_EXHAUSTED'); return Object.freeze({ html: raw.html as string, text: raw.text as string });
}
/** Exact target-only leaf. Preserve admission, capture and original hooks; no
 * clipboard read/write, markup parse, plain-text fallback or fake OS receipt. */
export function createClipboardHTMLAPI(_port: ClipboardHTMLPort | undefined, run: Runner, assertActive: () => void): ClipboardHTMLAPI {
  // One actual async admission path keeps both wrappers Promise-returning even
  // for invalid options or retirement, without duplicating transpiled helpers.
  async function invoke(operation: typeof clipboardHTMLOperations[number], input?: unknown): Promise<never> {
    assertActive(); if (operation === 'getClipboardHTML') snapshotClipboardHTMLRead(input); else snapshotClipboardHTMLWrite(input);
    return run(operation, 'SYSTEM_ERROR', () => { assertActive(); throw new MizarError('UNSUPPORTED', 'Raw HTML clipboard unavailable'); });
  }
  return { getClipboardHTML: input => invoke('getClipboardHTML', input), setClipboardHTML: input => invoke('setClipboardHTML', input) };
}
