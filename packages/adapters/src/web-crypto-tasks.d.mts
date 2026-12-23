import type { CryptoTaskPort } from '../../core/src/crypto-tasks.ts';
export function createWebCryptoTasks(browser: Window | undefined): Required<CryptoTaskPort> & { dispose(): void };
