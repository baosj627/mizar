export type CryptoTaskSource = 'android-security' | 'ios-security' | 'harmony-crypto' | 'browser-web-crypto';
export type ExpandedDigestAlgorithm = 'SHA-384' | 'SHA-512';
export interface CryptoTaskCapabilities { readonly digest: readonly ExpandedDigestAlgorithm[]; readonly hmac: readonly 'HMAC-SHA256'[]; readonly source: CryptoTaskSource; readonly maxMessageBytes: 2097152; readonly maxKeyBytes: 4096; readonly maxPhysicalTasks: 4 }
export interface CryptoDigestWire { algorithm: ExpandedDigestAlgorithm; data: string; size: number; requestId: string; timeout: number }
export interface CryptoHmacWire { algorithm: 'HMAC-SHA256'; data: string; size: number; key: string; keySize: number; requestId: string; timeout: number }
export interface CryptoTaskReceipt { algorithm: ExpandedDigestAlgorithm | 'HMAC-SHA256'; hash: string; size: number; source: CryptoTaskSource }
export const CRYPTO_MESSAGE_BYTES: 2097152;
export const CRYPTO_KEY_BYTES: 4096;
export const CRYPTO_PHYSICAL_TASKS: 4;
export function validateCryptoTaskCapabilities(input: unknown): CryptoTaskCapabilities;
export function validateCryptoTaskReceipt(input: unknown, algorithm: ExpandedDigestAlgorithm | 'HMAC-SHA256', size: number, source: CryptoTaskSource): string;
export function cryptoTaskOutputBytes(algorithm: ExpandedDigestAlgorithm | 'HMAC-SHA256'): 32 | 48 | 64;
export function cryptoTaskWire(input: unknown, hmac: false): Readonly<CryptoDigestWire>;
export function cryptoTaskWire(input: unknown, hmac: true): Readonly<CryptoHmacWire>;
export function cryptoCancelWire(input: unknown): string;
