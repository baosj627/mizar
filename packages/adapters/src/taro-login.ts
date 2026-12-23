import { MizarError } from '../../core/src/errors.ts';
import { loginOptions, loginResult } from '../../core/src/login.ts';
import type { LoginOptions, LoginResult } from '../../core/src/login.ts';
import type { TaroRuntime } from './taro.ts';

/** Provider login has no abort task: cancellation stops waiting, never revokes authorization. */
export function createTaroLogin(taro: TaroRuntime) {
  let disposed = false;
  const pending = new Set<() => void>();
  const available = (provider: 'weixin' | 'alipay' = 'weixin') => {
    if (disposed || typeof taro.login !== 'function' || typeof taro.getEnv !== 'function') return false;
    try { return provider === 'weixin'
      ? taro.getEnv() === 'WEAPP' && taro.canIUse?.('login') !== false
      : taro.getEnv() === 'ALIPAY' && taro.canIUse?.('getAuthCode') === true; } catch { return false; }
  };
  return {
    available,
    async login(input: LoginOptions): Promise<LoginResult> {
      if (disposed) throw new MizarError('CANCELLED', 'Login adapter was disposed');
      const options = loginOptions(input);
      if (options.authInfo !== undefined || options.authUrl !== undefined) throw new MizarError('INVALID_ARGUMENT', 'App authorization credentials cannot be used in a mini-program');
      if (!available(options.provider)) throw new MizarError('UNSUPPORTED', 'The selected mini-program login provider is unavailable');
      return new Promise<LoginResult>((resolve, reject) => {
        let settled = false;
        const cleanup = () => { clearTimeout(timer); pending.delete(cancel); options.signal?.removeEventListener('abort', cancel); };
        const fail = (error: unknown) => {
          if (settled) return;
          settled = true; cleanup();
          if (error instanceof MizarError) { reject(error); return; }
          const field = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'errMsg') ?? Object.getOwnPropertyDescriptor(error, 'errorMessage') : undefined;
          const message = field && typeof field.value === 'string' ? field.value : '';
          const code = /timeout|time out/i.test(message) ? 'TIMEOUT' : /cancel|abort/i.test(message) ? 'CANCELLED' : /deny|denied|auth deny/i.test(message) ? 'PERMISSION_DENIED' : 'SYSTEM_ERROR';
          // Provider diagnostics can contain credentials; do not forward raw packets or text.
          reject(new MizarError(code, 'Mini-program login failed', { operation: 'login' }));
        };
        const cancel = () => fail(new MizarError('CANCELLED', 'Login wait was cancelled'));
        const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Login timed out')), options.timeout);
        const success = (value: unknown) => {
          if (settled) return;
          try { const result = loginResult(value); settled = true; cleanup(); resolve(result); } catch (error) { fail(error); }
        };
        pending.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
        if (options.signal?.aborted) { cancel(); return; }
        try {
          const work = taro.login!({ timeout: options.timeout, success, fail });
          if (work && typeof work.then === 'function') Promise.resolve(work).then(success, fail);
        } catch (error) { fail(error); }
      });
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...pending]) cancel(); pending.clear(); },
  };
}
