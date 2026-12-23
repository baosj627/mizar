import { MizarError } from '../../core/src/errors.ts';
import { clipboardHTMLOperations, snapshotClipboardHTMLRead, snapshotClipboardHTMLWrite, validateClipboardHTMLRead, validateClipboardHTMLWritten } from '../../core/src/clipboard-html.ts';
import type { ClipboardHTMLPort } from '../../core/src/clipboard-html.ts';
import type { MizarRuntimeBridge } from './shared.ts';

// Only a valid physical native callback retires a token. JS timeout/dispose,
// dispatch exceptions and malformed envelopes are not permission to retry an
// unknown OS mutation or to consume an unbounded native job registry.
const physical = new Set<object>();
function packetFields(value: unknown, allowed: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw 0;
  const snapshot: Record<string, unknown> = Object.create(null);
  for (const key of Reflect.ownKeys(value)) { const d = Object.getOwnPropertyDescriptor(value, key); if (typeof key !== 'string' || !allowed.includes(key) || !d || !Object.prototype.hasOwnProperty.call(d, 'value')) throw 0; snapshot[key] = d.value; }
  return snapshot;
}
export function createLynxClipboardHTML(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>): ClipboardHTMLPort & { capabilities(): Record<typeof clipboardHTMLOperations[number], boolean>; dispose(): void } {
  let disposed = false; const waiting = new Set<() => void>();
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Raw HTML clipboard adapter was retired'); };
  const available = (op: typeof clipboardHTMLOperations[number]) => !disposed && typeof bridge?.invoke === 'function' && operations.has(op);
  const gate = async (op: typeof clipboardHTMLOperations[number]) => { await ready; active(); if (!available(op)) throw new MizarError('UNSUPPORTED', 'Host raw HTML clipboard operation is not declared'); };
  const invoke = async (operation: typeof clipboardHTMLOperations[number], input: object): Promise<unknown> => {
    await gate(operation); if (physical.size >= 4) throw new MizarError('RESOURCE_EXHAUSTED', 'Original OS clipboard callbacks remain physically pending');
    const token = {}; physical.add(token);
    return new Promise((resolve, reject) => {
      let delivered = false, ended = false;
      const retireWaiting = () => { clearTimeout(timer); waiting.delete(cancel); };
      const cancel = () => { if (delivered) return; delivered = true; retireWaiting(); reject(new MizarError('CANCELLED', 'Clipboard waiting retired; actual OS operation retains its slot')); };
      const timer = setTimeout(() => { if (delivered) return; delivered = true; retireWaiting(); reject(new MizarError('TIMEOUT', 'Actual OS clipboard callback remains pending; do not retry blindly')); }, 5000);
      waiting.add(cancel);
      try {
        bridge!.invoke!(operation, JSON.stringify(input), packet => {
          if (ended) return; let value: unknown, error: MizarError | undefined;
          try {
            const raw = packetFields(packet, ['data', 'error']);
            if (raw.error !== undefined && raw.error !== null) {
              const failed = packetFields(raw.error, ['code', 'message']);
              if (typeof failed.code !== 'string' || typeof failed.message !== 'string' || raw.data !== undefined && raw.data !== null) throw 0;
              const allowed = ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'NOT_INITIALIZED', 'PERMISSION_DENIED', 'SYSTEM_ERROR'];
              error = new MizarError(allowed.includes(failed.code) ? failed.code as 'SYSTEM_ERROR' : 'SYSTEM_ERROR', 'The actual OS raw HTML clipboard operation failed');
            } else {
              if (!Object.prototype.hasOwnProperty.call(raw, 'data')) throw 0;
              value = operation === 'getClipboardHTML' ? validateClipboardHTMLRead(raw.data, (input as { maxBytes: number }).maxBytes) : validateClipboardHTMLWritten(raw.data);
            }
            ended = true; physical.delete(token);
          } catch { error = new MizarError('SYSTEM_ERROR', 'Malformed clipboard callback; original physical state remains unknown'); }
          if (delivered) return; delivered = true; retireWaiting();
          try { active(); if (error) reject(error); else resolve(value); } catch (retired) { reject(retired); }
        });
      } catch { if (!delivered) { delivered = true; retireWaiting(); reject(new MizarError('SYSTEM_ERROR', 'Clipboard dispatch failed; physical completion is unknown')); } }
    });
  };
  return {
    capabilities: () => Object.fromEntries(clipboardHTMLOperations.map(op => [op, available(op)])) as Record<typeof clipboardHTMLOperations[number], boolean>,
    async getClipboardHTML(input) { const snapshot = snapshotClipboardHTMLRead(input); return invoke('getClipboardHTML', snapshot); },
    async setClipboardHTML(input) { const snapshot = snapshotClipboardHTMLWrite(input); return invoke('setClipboardHTML', snapshot); },
    // Ending JS waiting is not OS cancellation or permission to erase a clip.
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...waiting]) cancel(); },
  };
}
