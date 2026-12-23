import type { CryptoPort } from '../../core/src/crypto.ts';
export function createWebCrypto(browser: Window | undefined): Required<CryptoPort> & { capabilities(): { random: boolean; sha256: boolean }; dispose(): void };
