import { MizarError } from '@mizar/core';
import type { Mizar } from '@mizar/core';
type Services = Pick<Mizar, 'digest' | 'hmac' | 'encodeUTF8' | 'getCryptoCapabilities'>;
/** Public fixed vectors only. No account/keychain data or custom JS hashes. */
export async function runCryptoExpansionDemo(api: Services, assertOwner: () => void = () => {}) {
  const deadline = Date.now() + 15000;
  function check() { assertOwner(); if (Date.now() >= deadline) throw new MizarError('TIMEOUT', 'Fixed crypto suite original deadline exceeded'); }
  function timeout() { check(); return Math.max(1, Math.min(5000, deadline - Date.now())); }
  const data = api.encodeUTF8('abc'), message = api.encodeUTF8('Hi There'), key = new Uint8Array(20).fill(11);
  const results: { algorithm: string; byteLength: number; hex: string; matched: boolean }[] = [];
  const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
  function record(algorithm: string, actual: ArrayBuffer, expected: string) {
    check(); const value = hex(actual), matched = value === expected;
    results.push({ algorithm, byteLength: actual.byteLength, hex: value, matched });
    if (!matched) throw new MizarError('SYSTEM_ERROR', 'The actual crypto output did not match its fixed vector');
  }
  try {
    record('SHA-384', await api.digest({ algorithm: 'SHA-384', data, timeout: timeout() }), 'cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7');
    record('SHA-512', await api.digest({ algorithm: 'SHA-512', data, timeout: timeout() }), 'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f');
    record('HMAC-SHA256', await api.hmac({ algorithm: 'HMAC-SHA256', key: key.buffer, data: message, timeout: timeout() }), 'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7');
    check(); const source = api.getCryptoCapabilities().tasks?.source;
    if (!source) throw new MizarError('SYSTEM_ERROR', 'No actual crypto task source was declared');
    return { operation: 'crypto.fixedVectors', source, verified: true, results };
  } finally { new Uint8Array(data).fill(0); new Uint8Array(message).fill(0); key.fill(0); }
}
