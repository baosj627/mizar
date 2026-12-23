import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import { validateTransferUrl } from './transfer.ts';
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
export function createRequestCookieAPI(port: RequestCookiePort | undefined, assertActive: () => void, development = false) {
  let disposed = false;
  const active = () => { assertActive(); if (disposed) throw new MizarError('CANCELLED', 'Cookie runtime retired'); };
  const invoke = async (action: string, input: Record<string, unknown>) => { active(); if (!port) throw new MizarError('UNSUPPORTED', 'This target has no application-private Cookie manager'); await port.prepare?.(); active(); if (!port.available()) throw new MizarError('UNSUPPORTED', 'Cookie manager is not declared by this host'); const result = await port.invoke(action, input); active(); return result; };
  return {
    getCookieCapabilities() { active(); return { manage: port?.available() === true, private: true as const, persistent: false as const, httpOnlyVisible: false as const }; },
    async configureCookies(input: CookieConfiguration): Promise<void> { active(); const options = cookieConfiguration(input); if (options.allowInsecureLocalhost && !development) throw invalid(); if ((await invoke('configureRequestCookies', { ...options })) !== null) throw new MizarError('SYSTEM_ERROR', 'Cookie configuration was not acknowledged'); },
    async setCookie(input: CookieOptions): Promise<void> { active(); const options = cookieOptions(input); if ((await invoke('setRequestCookie', { ...options })) !== null) throw new MizarError('SYSTEM_ERROR', 'Cookie write was not acknowledged'); },
    async getCookies(input: CookieScope): Promise<CookieRecord[]> {
      active(); const result = await invoke('getRequestCookies', cookieScope(input)); if (!Array.isArray(result) || result.length > 128) throw new MizarError('SYSTEM_ERROR', 'Invalid Cookie response');
      return result.map(input => { const raw = sandboxFields(input, ['name', 'value', 'domain', 'path', 'secure', 'httpOnly', 'hostOnly', 'expiresAt', 'sameSite']); if (Object.keys(raw).length !== 9 || typeof raw.domain !== 'string' || !raw.domain || typeof raw.path !== 'string' || raw.httpOnly !== false || typeof raw.hostOnly !== 'boolean' || typeof raw.secure !== 'boolean' || raw.expiresAt !== null && !Number.isSafeInteger(raw.expiresAt) || raw.sameSite !== null && (typeof raw.sameSite !== 'string' || !['strict', 'lax', 'none'].includes(raw.sameSite))) throw new MizarError('SYSTEM_ERROR', 'Protected or invalid Cookie response');
        const ipv6 = raw.hostOnly && /^(?:\[[0-9a-f:]+\]|[0-9a-f:]+)$/i.test(raw.domain) && raw.domain.includes(':'); try { if (ipv6) validateTransferUrl(`https://[${raw.domain.replace(/^\[|\]$/g, '')}]/`); cookieOptions({ url: 'https://example.invalid/', name: raw.name as string, value: raw.value as string, domain: ipv6 ? undefined : raw.domain, path: raw.path, secure: raw.secure, httpOnly: false, expiresAt: raw.expiresAt === null ? undefined : raw.expiresAt as number, sameSite: raw.sameSite === null ? undefined : raw.sameSite as CookieOptions['sameSite'] }); } catch { throw new MizarError('SYSTEM_ERROR', 'Invalid Cookie response attributes'); } return { ...raw } as unknown as CookieRecord; });
    },
    async removeCookies(input: CookieScope & { name?: string }): Promise<void> { active(); const raw = sandboxFields(input, ['url', 'name']); if (raw.name !== undefined && (typeof raw.name !== 'string' || !namePattern.test(raw.name))) throw invalid(); const url = validateTransferUrl(raw.url, true); if ((await invoke('removeRequestCookies', { ...raw, url })) !== null) throw new MizarError('SYSTEM_ERROR', 'Cookie deletion was not acknowledged'); },
    dispose() { disposed = true; },
  };
}
export type RequestCookieAPI = Pick<ReturnType<typeof createRequestCookieAPI>, 'getCookieCapabilities' | 'configureCookies' | 'setCookie' | 'getCookies' | 'removeCookies'>;
