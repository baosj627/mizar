import { MizarError } from '../../core/src/errors.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';
import type { CryptoPort } from '../../core/src/crypto.ts';
export function createLynxCrypto(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>) {
  const caller = bridge ? createBridgeCaller(bridge, 5000) : undefined; let disposed = false;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Crypto adapter was disposed'); };
  const available = (operation: string) => !disposed && !!caller && typeof bridge?.invoke === 'function' && operations.has(operation);
  async function call(operation: string, input: unknown) { active(); await ready; active(); if (!available(operation)) throw new MizarError('UNSUPPORTED', 'Secure crypto is not declared by this host'); const result = await caller!.call('invoke', [operation, JSON.stringify(input)]); active(); return result; }
  return {
    capabilities: () => ({ random: available('getRandomValues'), sha256: available('digestSHA256') }),
    getRandomValues: input => call('getRandomValues', input), digestSHA256: input => call('digestSHA256', input),
    dispose() { if (disposed) return; disposed = true; caller?.dispose(); },
  } as Required<Pick<CryptoPort, 'getRandomValues' | 'digestSHA256'>> & { capabilities(): { random: boolean; sha256: boolean }; dispose(): void };
}
