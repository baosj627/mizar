import { MizarError, normalizeMizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';

export interface LoginOptions {
  provider: 'weixin' | 'alipay'; timeout?: number; signal?: AbortSignal;
  /** Backend-signed authorization string; Alipay Android/iOS App only. */ authInfo?: string;
  /** Backend-created official minimal authorization URL; Alipay Harmony App only. */ authUrl?: string;
}
/** A short-lived provider credential, not an application token or a logged-in session. */
export interface LoginResult { code: string }
export interface LoginAPI { login(options: LoginOptions): Promise<LoginResult> }
export interface LoginPort { login?(options: LoginOptions & { timeout: number }): Promise<LoginResult> }

/** Portable validation: the native Harmony SDK owns the per-request OAuth state. */
function validHarmonyAuthUrl(value: unknown): value is string {
  const prefix = 'https://authweb.alipay.com/auth?';
  if (typeof value !== 'string' || value.length > 8192 || !value.startsWith(prefix) || /[\u0000-\u0020\u007f\\#]/.test(value)) return false;
  const params: Record<string, string> = Object.create(null);
  try {
    for (const item of value.slice(prefix.length).split('&')) {
      const separator = item.indexOf('=');
      if (separator < 1) return false;
      const key = decodeURIComponent(item.slice(0, separator).replace(/\+/g, ' '));
      const text = decodeURIComponent(item.slice(separator + 1).replace(/\+/g, ' '));
      if (!['auth_type', 'app_id', 'scope', 'state'].includes(key) || Object.prototype.hasOwnProperty.call(params, key) || /[\u0000-\u001f\u007f]/.test(text)) return false;
      params[key] = text;
    }
  } catch { return false; }
  return params.auth_type === 'PURE_OAUTH_SDK' && /^\d{16}$/.test(params.app_id ?? '')
    && ['auth_base', 'auth_user'].includes(params.scope)
    && (params.state === undefined || (params.state.length > 0 && params.state.length <= 100));
}

export function loginOptions(input: LoginOptions, defaultTimeout = 10000): LoginOptions & { timeout: number } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new MizarError('INVALID_ARGUMENT', 'Login options must be an object');
  const fields = Object.getOwnPropertyDescriptors(input);
  if (Object.keys(fields).some(key => !['provider', 'timeout', 'signal', 'authInfo', 'authUrl'].includes(key) || !Object.prototype.hasOwnProperty.call(fields[key], 'value'))) throw new MizarError('INVALID_ARGUMENT', 'Invalid login options');
  const provider = fields.provider?.value, timeout = fields.timeout?.value ?? defaultTimeout, signal = fields.signal?.value;
  if (provider !== 'weixin' && provider !== 'alipay' || !Number.isInteger(timeout) || timeout < 1 || timeout > 120000) throw new MizarError('INVALID_ARGUMENT', 'Login requires provider weixin or alipay and an integer timeout from 1 to 120000ms');
  if (signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw new MizarError('INVALID_ARGUMENT', 'Login signal must be an AbortSignal');
  const authInfo = fields.authInfo?.value;
  if (authInfo !== undefined && (provider !== 'alipay' || typeof authInfo !== 'string' || !authInfo.trim() || authInfo !== authInfo.trim() || authInfo.length > 131072 || /[\u0000-\u001f\u007f]/.test(authInfo))) throw new MizarError('INVALID_ARGUMENT', 'Invalid App authorization credential');
  const authUrl = fields.authUrl?.value;
  if (authUrl !== undefined && (provider !== 'alipay' || authInfo !== undefined || !validHarmonyAuthUrl(authUrl))) throw new MizarError('INVALID_ARGUMENT', 'Invalid Harmony authorization URL');
  return { provider, timeout, signal, ...(authInfo === undefined ? {} : { authInfo }), ...(authUrl === undefined ? {} : { authUrl }) };
}

export function loginResult(value: unknown): LoginResult {
  const descriptor = value && typeof value === 'object' && !Array.isArray(value) ? Object.getOwnPropertyDescriptor(value, 'code') : undefined;
  const code = descriptor && Object.prototype.hasOwnProperty.call(descriptor, 'value') ? descriptor.value : undefined;
  if (typeof code !== 'string' || !code.trim() || code !== code.trim() || code.length > 4096 || /[\u0000-\u001f\u007f]/.test(code)) throw new MizarError('SYSTEM_ERROR', 'Provider returned an invalid login credential');
  return { code };
}

/** No retries, storage, server exchange or automatic account/session mutation. */
export function createLoginAPI(port?: LoginPort, available = (_options: LoginOptions) => typeof port?.login === 'function'): LoginAPI & { dispose(): void } {
  let disposed = false;
  const pending = new Set<() => void>();
  return {
    async login(input) {
      if (disposed) throw new MizarError('CANCELLED', 'Login owner was disposed');
      const options = loginOptions(input);
      if (!available(options) || !port?.login) throw new MizarError('UNSUPPORTED', 'The requested login provider is unavailable');
      return new Promise<LoginResult>((resolve, reject) => {
        let settled = false;
        const controller = createCancellationController();
        const cleanup = () => { clearTimeout(timer); pending.delete(cancel); options.signal?.removeEventListener('abort', cancel); };
        const fail = (error: unknown) => { if (settled) return; settled = true; cleanup(); controller.abort(); reject(normalizeMizarError(error, 'SYSTEM_ERROR', 'login')); };
        const cancel = () => fail(new MizarError('CANCELLED', 'Login wait was cancelled'));
        const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Login timed out')), options.timeout);
        pending.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
        if (options.signal?.aborted) { cancel(); return; }
        Promise.resolve().then(() => { if (settled) return; return port.login!({ ...options, signal: controller.signal }); }).then(value => {
          if (settled) return;
          try { const result = loginResult(value); settled = true; cleanup(); resolve(result); } catch (error) { fail(error); }
        }, fail);
      });
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...pending]) cancel(); pending.clear(); },
  };
}
