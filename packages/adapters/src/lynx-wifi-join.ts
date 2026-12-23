import { MizarError } from '../../core/src/errors.ts';
import { snapshotWifiJoinOptions } from '../../core/src/wifi-join.ts';
import type { WifiJoinPort, NormalizedWifiJoinOptions } from '../../core/src/wifi-join.ts';
import type { MizarRuntimeBridge } from './shared.ts';
import type { MizarErrorCode } from '../../core/src/types.ts';
/** Original callbacks only: cancellation marks native work, never refunds its physical slot or rolls back OS state. */
export function createLynxWifiJoin(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>): WifiJoinPort & { dispose(): void } {
  const owner = `wifi-join-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`; let sequence = 0, physical = false, disposed = false;
  const cancels = new Set<() => void>();
  const cancelNative = (id: string) => { try { bridge?.invoke?.('cancelWifiJoin', JSON.stringify({ requestId: id }), () => undefined); } catch { /* Original OS result still owns the native slot. */ } };
  async function invoke(operation: string, input?: NormalizedWifiJoinOptions): Promise<unknown> {
    const started = Date.now(); await ready;
    if (disposed || input?.signal?.aborted) throw new MizarError('CANCELLED', 'Wi-Fi join owner was retired');
    const query = operation === 'getWifiJoinCapabilities', timeout = input ? input.timeout - (Date.now() - started) : 5000;
    if (timeout <= 0) throw new MizarError('TIMEOUT', 'Wi-Fi join waiting budget ended');
    if (!bridge?.invoke || !operations.has(operation) || !query && !operations.has('cancelWifiJoin')) throw new MizarError('UNSUPPORTED', 'Wi-Fi join contract is absent');
    if (!query && physical) throw new MizarError('RESOURCE_EXHAUSTED', 'An original Wi-Fi join is still pending');
    if (!query) physical = true;
    const requestId = `${owner}-${++sequence}`;
    return new Promise<unknown>((resolve, reject) => {
      let finished = false, timer: ReturnType<typeof setTimeout> | undefined, marked: MizarErrorCode | undefined;
      const mark = (code: MizarErrorCode) => { if (finished || marked) return; marked = code; if (!query) cancelNative(requestId); };
      const cancel = () => mark('CANCELLED');
      const end = () => { if (finished) return false; finished = true; if (!query) physical = false; if (timer) clearTimeout(timer); cancels.delete(cancel); try { input?.signal?.removeEventListener('abort', cancel); } catch {} return true; };
      try { input?.signal?.addEventListener('abort', cancel, { once: true }); } catch { end(); reject(new MizarError('INVALID_ARGUMENT', 'Wi-Fi join signal failed')); return; }
      cancels.add(cancel); timer = setTimeout(() => { mark('TIMEOUT'); if (query && end()) reject(new MizarError('TIMEOUT', 'Wi-Fi join metadata timed out')); }, timeout);
      if (disposed || input?.signal?.aborted) { end(); reject(new MizarError('CANCELLED', 'Wi-Fi join cancelled before dispatch')); return; }
      const payload = query ? {} : { mode: input!.mode, ssid: input!.ssid, security: input!.security, ...(input!.passphrase === undefined ? {} : { passphrase: input!.passphrase }), ...(input!.acknowledgeSystemStorage === undefined ? {} : { acknowledgeSystemStorage: true }), timeout, requestId };
      try { bridge!.invoke!(operation, JSON.stringify(payload), reply => {
        if (!end()) return;
        if (marked || disposed) { reject(new MizarError(marked ?? 'CANCELLED', 'Wi-Fi join public wait ended')); return; }
        try {
          const error = reply && typeof reply === 'object' ? Object.getOwnPropertyDescriptor(reply, 'error') : undefined;
          if (error && 'value' in error && error.value) { const descriptor = typeof error.value === 'object' ? Object.getOwnPropertyDescriptor(error.value, 'code') : undefined, value = descriptor && 'value' in descriptor ? descriptor.value : undefined; const code = ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'PERMISSION_DENIED', 'NETWORK_ERROR'].includes(value) ? value : 'NETWORK_ERROR'; reject(new MizarError(code, 'Wi-Fi join did not complete')); return; }
          const data = reply && typeof reply === 'object' ? Object.getOwnPropertyDescriptor(reply, 'data') : undefined;
          if (!data || !('value' in data)) throw new MizarError('NETWORK_ERROR', 'Malformed Wi-Fi join receipt'); resolve(data.value);
        } catch { reject(new MizarError('NETWORK_ERROR', 'Malformed Wi-Fi join receipt')); }
      }); } catch {
        // A throwing bridge might already have dispatched; retain the physical slot until a late original callback.
        if (query) { end(); reject(new MizarError('NETWORK_ERROR', 'Wi-Fi join dispatch failed')); }
        else { mark('NETWORK_ERROR'); }
      }
    });
  }
  return { getWifiJoinCapabilities: () => invoke('getWifiJoinCapabilities'), requestWifiJoin: input => invoke('requestWifiJoin', snapshotWifiJoinOptions(input)), dispose() { if (disposed) return; disposed = true; for (const cancel of [...cancels]) cancel(); } };
}
