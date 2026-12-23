// Taro-only: this App protocol has no current official provider here.
// Keep the original scalar validators/exports. No native calls, listeners or permissions.
import { MizarError } from '../../packages/core/src/errors.ts';
import { sandboxFields } from '../../packages/core/src/sandbox-files.mjs';
import { validateTransferUrl } from '../../packages/core/src/transfer.ts';
export interface CookieConfiguration { origins: string[]; allowInsecureLocalhost?: boolean }
export interface CookieScope { url: string }
export interface CookieOptions extends CookieScope { name: string; value: string; domain?: string; path?: string; secure?: boolean; httpOnly?: boolean; expiresAt?: number; sameSite?: 'strict' | 'lax' | 'none' }
export interface CookieRecord { name: string; value: string; domain: string; path: string; secure: boolean; httpOnly: false; hostOnly: boolean; expiresAt: number | null; sameSite: 'strict' | 'lax' | 'none' | null }
export interface RequestCookiePort { available(): boolean; prepare?(): Promise<void>; invoke(action: string, input: Record<string, unknown>): Promise<unknown> }
export const cookieOperations = ['configureRequestCookies', 'getRequestCookies', 'setRequestCookie', 'removeRequestCookies'] as const;
const invalid = () => new MizarError('INVALID_ARGUMENT', 'Invalid application Cookie scope');
const namePattern = /^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}$/;
export function cookieScope(input: unknown): { url: string } { const raw = sandboxFields(input, ['url']); return { url: validateTransferUrl(raw.url, true) }; }
export function cookieOptions(input: CookieOptions): CookieOptions {
  const raw = sandboxFields(input, ['url', 'name', 'value', 'domain', 'path', 'secure', 'httpOnly', 'expiresAt', 'sameSite']); const url = validateTransferUrl(raw.url, true);
  if (typeof raw.name !== 'string' || !namePattern.test(raw.name) || typeof raw.value !== 'string' || raw.value.length > 4096 || /[^\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]/.test(raw.value) || raw.domain !== undefined && (typeof raw.domain !== 'string' || raw.domain.length > 253 || !/^\.?[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(raw.domain)) || raw.path !== undefined && (typeof raw.path !== 'string' || !raw.path.startsWith('/') || raw.path.length > 1024 || /[\x00-\x20\x7f;\\]/.test(raw.path)) || raw.secure !== undefined && typeof raw.secure !== 'boolean' || raw.httpOnly !== undefined && typeof raw.httpOnly !== 'boolean' || raw.expiresAt !== undefined && (!Number.isSafeInteger(raw.expiresAt) || Number(raw.expiresAt) < 0 || Number(raw.expiresAt) > 8640000000000000) || raw.sameSite !== undefined && (typeof raw.sameSite !== 'string' || !['strict', 'lax', 'none'].includes(raw.sameSite))) throw invalid();
  if (raw.sameSite === 'none' && raw.secure !== true) throw invalid(); return { ...raw, url } as unknown as CookieOptions;
}
export function cookieConfiguration(input: CookieConfiguration): CookieConfiguration {
  const raw = sandboxFields(input, ['origins', 'allowInsecureLocalhost']); if (!Array.isArray(raw.origins) || raw.origins.length < 1 || raw.origins.length > 16 || raw.allowInsecureLocalhost !== undefined && typeof raw.allowInsecureLocalhost !== 'boolean') throw invalid();
  const origins: string[] = []; for (let index = 0; index < raw.origins.length; index++) { const property = Object.getOwnPropertyDescriptor(raw.origins, String(index)); if (!property || !('value' in property)) throw invalid(); const origin = validateTransferUrl(property.value, raw.allowInsecureLocalhost === true); if (!/^https?:\/\/[^/?]+\/?$/.test(origin)) throw invalid(); origins.push(origin.replace(/\/$/, '')); }
  if (new Set(origins).size !== origins.length) throw invalid(); return { origins, ...(raw.allowInsecureLocalhost === undefined ? {} : { allowInsecureLocalhost: raw.allowInsecureLocalhost as boolean }) };
}
export function createRequestCookieAPI(_port: RequestCookiePort | undefined, assertActive: () => void, development = false) {
  let disposed = false; const active = () => { assertActive(); if (disposed) throw new MizarError('CANCELLED', 'Cookie runtime retired'); };
  const unsupported = () => new MizarError('UNSUPPORTED', 'This target has no application-private Cookie manager');
  return { getCookieCapabilities() { active(); return { manage: false, private: true as const, persistent: false as const, httpOnlyVisible: false as const }; },
    async configureCookies(input: CookieConfiguration): Promise<void> { active(); const value = cookieConfiguration(input); if (value.allowInsecureLocalhost && !development) throw invalid(); throw unsupported(); },
    async setCookie(input: CookieOptions): Promise<void> { active(); cookieOptions(input); throw unsupported(); },
    async getCookies(input: CookieScope): Promise<CookieRecord[]> { active(); cookieScope(input); throw unsupported(); },
    async removeCookies(input: CookieScope & { name?: string }): Promise<void> { active(); const raw = sandboxFields(input, ['url', 'name']); if (raw.name !== undefined && (typeof raw.name !== 'string' || !namePattern.test(raw.name))) throw invalid(); validateTransferUrl(raw.url, true); throw unsupported(); },
    dispose() { disposed = true; } };
}
export type RequestCookieAPI = Pick<ReturnType<typeof createRequestCookieAPI>, 'getCookieCapabilities' | 'configureCookies' | 'setCookie' | 'getCookies' | 'removeCookies'>;

