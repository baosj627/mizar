import { MizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
import type { CaptureOptions, MizarErrorCode } from './types.ts';

export type WifiJoinMode = 'device-configuration' | 'temporary-device' | 'app-local';
export type WifiJoinSource = 'android-system-wifi-settings' | 'ios-hotspot-configuration' | 'harmony-wifi-candidate';
export type WifiJoinSecurity = 'open' | 'wpa2-personal' | 'wpa3-personal';
export interface WifiJoinOptions extends CaptureOptions {
  mode: WifiJoinMode; ssid: string; security: WifiJoinSecurity; passphrase?: string; acknowledgeSystemStorage?: true;
}
export interface WifiJoinCapabilities {
  source: WifiJoinSource; modes: Exclude<WifiJoinMode, 'app-local'>[]; conditions: string[];
  appLocal: false; connectionVerification: false; defaultRequestRouting: 'unchanged';
  /** Absent on legacy hosts; absence never declares WPA3. */
  securityTypes?: WifiJoinSecurity[];
}
export interface WifiJoinReceipt {
  source: WifiJoinSource; scope: Exclude<WifiJoinMode, 'app-local'>;
  configuration: 'accepted' | 'already-existing'; persistence: 'os-managed' | 'os-temporary';
  connection: 'not-verified'; internet: 'not-verified'; defaultRequestRouting: 'unchanged';
}
export type NormalizedWifiJoinOptions = WifiJoinOptions & { timeout: number };
export interface WifiJoinPort {
  getWifiJoinCapabilities?(): Promise<unknown>;
  /** Must settle only at actual OS completion, not at a logical cancellation deadline. */
  requestWifiJoin?(options: NormalizedWifiJoinOptions): Promise<unknown>;
}
export interface WifiJoinAPI { getWifiJoinCapabilities(): Promise<WifiJoinCapabilities>; requestWifiJoin(options: WifiJoinOptions): Promise<WifiJoinReceipt> }
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
const sources: WifiJoinSource[] = ['android-system-wifi-settings', 'ios-hotspot-configuration', 'harmony-wifi-candidate'];
function fields(value: unknown, allowed: string[], code: MizarErrorCode): Record<string, unknown> {
  try { return sandboxFields(value, allowed); } catch { throw new MizarError(code, 'Invalid Wi-Fi join fields'); }
}
const source = (value: unknown): value is WifiJoinSource => typeof value === 'string' && sources.includes(value as WifiJoinSource);
function safeList(value: unknown, maximum: number): unknown[] {
  if (!Array.isArray(value) || value.length > maximum) throw new MizarError('NETWORK_ERROR', 'Malformed Wi-Fi join metadata');
  const entries: unknown[] = [];
  for (let index = 0; index < value.length; index++) {
    const entry = Object.getOwnPropertyDescriptor(value, String(index));
    if (!entry || !('value' in entry)) throw new MizarError('NETWORK_ERROR', 'Malformed Wi-Fi join metadata'); entries.push(entry.value);
  }
  if (new Set(entries).size !== entries.length) throw new MizarError('NETWORK_ERROR', 'Duplicate Wi-Fi join metadata'); return entries;
}
export function validateWifiJoinCapabilities(value: unknown): WifiJoinCapabilities {
  const raw = fields(value, ['source', 'modes', 'conditions', 'appLocal', 'connectionVerification', 'defaultRequestRouting', 'securityTypes'], 'NETWORK_ERROR');
  const extended = Object.prototype.hasOwnProperty.call(raw, 'securityTypes');
  if (Object.keys(raw).length !== (extended ? 7 : 6) || !source(raw.source) || raw.appLocal !== false || raw.connectionVerification !== false || raw.defaultRequestRouting !== 'unchanged') throw new MizarError('NETWORK_ERROR', 'Malformed Wi-Fi join capabilities');
  const expected = raw.source === 'ios-hotspot-configuration' ? 'temporary-device' : 'device-configuration';
  const modes = safeList(raw.modes, 1); if (modes.some(value => value !== expected)) throw new MizarError('NETWORK_ERROR', 'Malformed Wi-Fi join modes');
  const conditions = safeList(raw.conditions, 8);
  if (conditions.some(value => typeof value !== 'string' || !/^[a-z0-9-]{1,80}$/.test(value))) throw new MizarError('NETWORK_ERROR', 'Malformed Wi-Fi join conditions');
  const securityTypes = extended ? safeList(raw.securityTypes, 3) : undefined;
  if (securityTypes && (securityTypes.some(value => !['open', 'wpa2-personal', 'wpa3-personal'].includes(value as string)) || !modes.length && securityTypes.length || raw.source === 'ios-hotspot-configuration' && securityTypes.includes('wpa3-personal'))) throw new MizarError('NETWORK_ERROR', 'Malformed Wi-Fi security metadata');
  return Object.freeze({ source: raw.source, modes: Object.freeze(modes.slice()) as unknown as WifiJoinCapabilities['modes'], conditions: Object.freeze(conditions.slice()) as unknown as string[], appLocal: false, connectionVerification: false, defaultRequestRouting: 'unchanged', ...(securityTypes === undefined ? {} : { securityTypes: Object.freeze(securityTypes.slice()) as unknown as WifiJoinSecurity[] }) });
}
export function snapshotWifiJoinOptions(value: unknown): NormalizedWifiJoinOptions {
  const raw = fields(value, ['mode', 'ssid', 'security', 'passphrase', 'acknowledgeSystemStorage', 'timeout', 'signal'], 'INVALID_ARGUMENT');
  if (!['device-configuration', 'temporary-device', 'app-local'].includes(raw.mode as string) || !['open', 'wpa2-personal', 'wpa3-personal'].includes(raw.security as string)) throw new MizarError('INVALID_ARGUMENT', 'Invalid Wi-Fi join mode or security');
  let validSsid = false;
  try { validSsid = typeof raw.ssid === 'string' && raw.ssid.length > 0 && sandboxUtf8Size(raw.ssid) <= 32 && !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(raw.ssid); } catch { /* Do not forward ill-formed Unicode. */ }
  if (!validSsid || raw.security === 'open' && raw.passphrase !== undefined || raw.security !== 'open' && (typeof raw.passphrase !== 'string' || !/^[\x20-\x7e]{8,63}$/.test(raw.passphrase))) throw new MizarError('INVALID_ARGUMENT', 'Invalid Wi-Fi join credentials');
  if (raw.mode === 'device-configuration' ? raw.acknowledgeSystemStorage !== true : raw.acknowledgeSystemStorage !== undefined) throw new MizarError('INVALID_ARGUMENT', 'OS credential storage requires explicit acknowledgement');
  const timeout = raw.timeout === undefined ? 120000 : raw.timeout;
  if (!Number.isInteger(timeout) || (timeout as number) < 1 || (timeout as number) > 300000) throw new MizarError('INVALID_ARGUMENT', 'Invalid Wi-Fi join timeout');
  const signal = raw.signal as AbortSignal | undefined;
  if (signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw new MizarError('INVALID_ARGUMENT', 'Invalid Wi-Fi join signal');
  return Object.freeze({ mode: raw.mode as WifiJoinMode, ssid: raw.ssid as string, security: raw.security as WifiJoinOptions['security'], ...(raw.passphrase === undefined ? {} : { passphrase: raw.passphrase as string }), ...(raw.acknowledgeSystemStorage === undefined ? {} : { acknowledgeSystemStorage: true as const }), timeout: timeout as number, ...(signal === undefined ? {} : { signal }) });
}
export function validateWifiJoinReceipt(value: unknown, mode: WifiJoinMode): WifiJoinReceipt {
  const raw = fields(value, ['source', 'scope', 'configuration', 'persistence', 'connection', 'internet', 'defaultRequestRouting'], 'NETWORK_ERROR');
  if (Object.keys(raw).length !== 7 || !source(raw.source) || mode === 'app-local' || raw.scope !== mode || raw.scope !== (raw.source === 'ios-hotspot-configuration' ? 'temporary-device' : 'device-configuration') || raw.persistence !== (mode === 'temporary-device' ? 'os-temporary' : 'os-managed') || (raw.configuration !== 'accepted' && (raw.configuration !== 'already-existing' || raw.source !== 'android-system-wifi-settings')) || raw.connection !== 'not-verified' || raw.internet !== 'not-verified' || raw.defaultRequestRouting !== 'unchanged') throw new MizarError('NETWORK_ERROR', 'Malformed Wi-Fi join receipt');
  return Object.freeze({ source: raw.source, scope: raw.scope as WifiJoinReceipt['scope'], configuration: raw.configuration as WifiJoinReceipt['configuration'], persistence: raw.persistence as WifiJoinReceipt['persistence'], connection: 'not-verified', internet: 'not-verified', defaultRequestRouting: 'unchanged' });
}
function failureCode(error: unknown): MizarErrorCode {
  try { const descriptor = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined; if (descriptor && 'value' in descriptor && ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'PERMISSION_DENIED', 'NETWORK_ERROR'].includes(descriptor.value)) return descriptor.value as MizarErrorCode; } catch { /* No credential-bearing cause/message. */ } return 'NETWORK_ERROR';
}
/** Public deadline is logical. The single physical slot ends only with the original provider promise. */
export function createWifiJoinAPI(ports: WifiJoinPort, run: Runner, assertActive: () => void): WifiJoinAPI & { dispose(): void } {
  let disposed = false, physical = false; const cancels = new Set<() => void>();
  function execute<T>(operation: string, timeout: number, input: NormalizedWifiJoinOptions | undefined, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    assertActive(); if (disposed) return Promise.reject(new MizarError('CANCELLED', 'Wi-Fi join owner was retired'));
    const start = Date.now(), controller = createCancellationController();
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const cleanup = () => { clearTimeout(timer); cancels.delete(cancel); try { input?.signal?.removeEventListener('abort', cancel); } catch {} };
      const fail = (error: unknown) => { if (settled) return; settled = true; cleanup(); controller.abort(); reject(new MizarError(failureCode(error), 'Wi-Fi join did not complete')); };
      const cancel = () => fail(new MizarError('CANCELLED', 'Wi-Fi join cancelled'));
      const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Wi-Fi join deadline ended')), timeout); cancels.add(cancel);
      try { input?.signal?.addEventListener('abort', cancel, { once: true }); } catch { fail(new MizarError('INVALID_ARGUMENT', 'Wi-Fi join signal failed')); }
      if (disposed || input?.signal?.aborted) cancel();
      const actual = Promise.resolve().then(() => run(operation, 'NETWORK_ERROR', async () => {
        if (settled || disposed || controller.signal.aborted) throw new MizarError('CANCELLED', 'Wi-Fi join cancelled before dispatch');
        if (Date.now() - start >= timeout) throw new MizarError('TIMEOUT', 'Wi-Fi join deadline ended before dispatch');
        return work(controller.signal);
      }));
      actual.then(result => { if (settled) return; if (disposed || input?.signal?.aborted) { cancel(); return; } if (Date.now() - start >= timeout) { fail(new MizarError('TIMEOUT', 'Wi-Fi join deadline ended')); return; } settled = true; cleanup(); resolve(result); }, fail);
    });
  }
  return {
    getWifiJoinCapabilities() { return execute('getWifiJoinCapabilities', 5000, undefined, async () => { if (!ports.getWifiJoinCapabilities) throw new MizarError('UNSUPPORTED', 'Wi-Fi join host is absent'); return validateWifiJoinCapabilities(await ports.getWifiJoinCapabilities()); }); },
    requestWifiJoin(value) {
      const input = snapshotWifiJoinOptions(value), start = Date.now();
      return execute('requestWifiJoin', input.timeout, input, async signal => {
        if (input.mode === 'app-local' || !ports.requestWifiJoin) throw new MizarError('UNSUPPORTED', 'This Wi-Fi join mode is not implemented');
        if (physical) throw new MizarError('RESOURCE_EXHAUSTED', 'An original Wi-Fi join is still pending');
        let timeout = input.timeout - (Date.now() - start); if (timeout <= 0) throw new MizarError('TIMEOUT', 'Wi-Fi join deadline ended before dispatch');
        physical = true;
        // No facade race is passed as physical completion. Ports retain the OS operation after signal abortion.
        try {
          if (input.security === 'wpa3-personal') {
            if (!ports.getWifiJoinCapabilities) throw new MizarError('UNSUPPORTED', 'This host does not declare WPA3');
            const caps = validateWifiJoinCapabilities(await ports.getWifiJoinCapabilities());
            if (!caps.securityTypes?.includes('wpa3-personal') || !caps.modes.includes(input.mode as WifiJoinReceipt['scope'])) throw new MizarError('UNSUPPORTED', 'This host does not declare WPA3');
            if (disposed || signal.aborted) throw new MizarError('CANCELLED', 'Wi-Fi join ended before dispatch');
            timeout = input.timeout - (Date.now() - start); if (timeout <= 0) throw new MizarError('TIMEOUT', 'Wi-Fi join deadline ended before dispatch');
          }
          return validateWifiJoinReceipt(await ports.requestWifiJoin({ ...input, timeout, signal }), input.mode);
        }
        catch (error) { throw new MizarError(failureCode(error), 'Wi-Fi join did not complete'); }
        finally { physical = false; }
      });
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...cancels]) cancel(); }
  };
}
