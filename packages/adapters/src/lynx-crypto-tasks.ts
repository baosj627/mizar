import { MizarError } from '../../core/src/errors.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import { cryptoTaskWire, cryptoCancelWire, validateCryptoTaskCapabilities, validateCryptoTaskReceipt } from '../../core/src/crypto-task-contract.mjs';
import type { CryptoTaskCapabilities, CryptoDigestWire, CryptoHmacWire } from '../../core/src/crypto-task-contract.mjs';
import type { CryptoTaskPort } from '../../core/src/crypto-tasks.ts';
import type { MizarRuntimeBridge } from './shared.ts';
import { createBridgeCaller } from './shared.ts';

/** Raw computation callbacks are physical receipts. The ordinary bridge
 * timeout/dispose helper is only used for the cancellation request, never to
 * terminate an original OS crypto call or refund its admission token. */
export function createLynxCryptoTasks(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, metadata: () => unknown): CryptoTaskPort & { dispose(): void } {
  const cancellations = bridge ? createBridgeCaller(bridge, 5000) : undefined;
  const pending = new Set<string>(); let disposed = false;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'The original crypto adapter retired'); };
  function snapshot(): CryptoTaskCapabilities | null {
    if (disposed || typeof bridge?.invoke !== 'function' || !operations.has('getCryptoTaskCapabilities') || !operations.has('cancelCryptoTask')) return null;
    let value: CryptoTaskCapabilities; try { value = validateCryptoTaskCapabilities(metadata()); } catch { return null; }
    // The Lynx Web bridge shares this adapter and declares its real WebCrypto
    // source. Never infer a backend from UA/target or mere invoke existence.
    if (value.digest.length && !operations.has('cryptoDigest') || value.hmac.length && !operations.has('cryptoHmac')) return null;
    return value;
  }
  async function cancel(input: { requestId: string }): Promise<unknown> {
    const requestId = cryptoCancelWire(input); await ready;
    if (!bridge || !cancellations || typeof bridge.invoke !== 'function' || !operations.has('cancelCryptoTask')) throw new MizarError('UNSUPPORTED', 'This host has no exact crypto cancellation');
    const value = sandboxFields(await cancellations.call('invoke', ['cancelCryptoTask', JSON.stringify({ requestId })]), ['requested']);
    if (typeof value.requested !== 'boolean') throw new MizarError('SYSTEM_ERROR', 'Invalid actual crypto cancellation receipt'); return { requested: value.requested };
  }
  async function execute(input: CryptoDigestWire | CryptoHmacWire, hmac: boolean): Promise<unknown> {
    const entered = Date.now(), wire = hmac ? cryptoTaskWire(input, true) : cryptoTaskWire(input, false), deadline = entered + wire.timeout;
    active(); await ready; active();
    const declared = snapshot(), operation = hmac ? 'cryptoHmac' : 'cryptoDigest', algorithm = wire.algorithm, size = wire.size, id = wire.requestId;
    if (!declared || !(hmac ? declared.hmac.includes(algorithm as 'HMAC-SHA256') : declared.digest.includes(algorithm as 'SHA-384' | 'SHA-512'))) throw new MizarError('UNSUPPORTED', 'No actual native cryptographic algorithm is declared');
    if (Date.now() >= deadline) throw new MizarError('TIMEOUT', 'The original crypto deadline expired before native dispatch');
    if (pending.has(id)) throw new MizarError('INVALID_ARGUMENT', 'The original crypto task ID is still pending');
    if (pending.size >= 4) throw new MizarError('RESOURCE_EXHAUSTED', 'Actual native crypto callbacks are still pending');
    const source = declared.source, remaining = Math.max(1, Math.ceil(deadline - Date.now())); let serialized = JSON.stringify({ ...wire, timeout: Math.min(remaining, wire.timeout) });
    if (Date.now() >= deadline) throw new MizarError('TIMEOUT', 'The original crypto deadline expired before native dispatch');
    pending.add(id);
    return new Promise((resolve, reject) => {
      let complete = false;
      const callback = (reply: unknown) => {
        if (complete) return; complete = true; pending.delete(id);
        try {
          // Accessors/extra envelope fields cannot run under an OS completion.
          const outer = sandboxFields(reply, ['data', 'error']);
          if (outer.error !== undefined) {
            const error = sandboxFields(outer.error, ['code', 'message']);
            const code = typeof error.code === 'string' && ['UNSUPPORTED','INVALID_ARGUMENT','CANCELLED','TIMEOUT','RESOURCE_EXHAUSTED','SYSTEM_ERROR'].includes(error.code) ? error.code as 'UNSUPPORTED'|'INVALID_ARGUMENT'|'CANCELLED'|'TIMEOUT'|'RESOURCE_EXHAUSTED'|'SYSTEM_ERROR' : 'SYSTEM_ERROR';
            throw new MizarError(code, 'Owned native cryptographic work or cleanup did not complete');
          }
          active(); if (Date.now() >= deadline) throw new MizarError('TIMEOUT', 'The original crypto deadline expired');
          const hash = validateCryptoTaskReceipt(outer.data, algorithm, size, source); resolve({ algorithm, hash, size, source });
        } catch (error) { reject(error instanceof MizarError ? error : new MizarError('SYSTEM_ERROR', 'Invalid exact native crypto receipt')); }
      };
      try { bridge!.invoke!(operation, serialized, callback); }
      catch { /* Acceptance is unknown: retain callback and slot until a real
        * receipt. Core's original timer/cancel remains responsible for waiting. */ }
      finally { serialized = ''; }
    });
  }
  return {
    getCryptoTaskCapabilitiesSnapshot: snapshot,
    async prepareCryptoTasks() { active(); await ready; active(); },
    cryptoDigest: wire => execute(wire, false), cryptoHmac: wire => execute(wire, true), cancelCryptoTask: cancel,
    dispose() { if (disposed) return; disposed = true; for (const requestId of pending) void cancel({ requestId }).catch(() => {}); /* No early callback/slot settlement and no cancel-caller.dispose(). */ },
  };
}
