import { MizarError } from '../../core/src/errors.ts';
import { loginOptions, loginResult } from '../../core/src/login.ts';
import type { LoginOptions, LoginResult } from '../../core/src/login.ts';
import { paymentOptions } from '../../core/src/payment.ts';
import type { PaymentCapabilities, PaymentProvider, PaymentResult, RequestPaymentOptions } from '../../core/src/payment.ts';

export interface NativeCommerceModule {
  getState?(): string | null;
  invoke(action: string, payload: string, success: (value: string) => void, fail: (value: string) => void): boolean | number | null | void;
}
export type NativeCommerceModules = Partial<Record<PaymentProvider, NativeCommerceModule>>;
const occupied = new WeakMap<object, symbol>();
function parse(value: unknown): Record<string, unknown> {
  try { const parsed = typeof value === 'string' ? JSON.parse(value) : null; return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}; } catch { return {}; }
}
function failure(raw: unknown): MizarError {
  const code = parse(raw).errCode;
  const normalized = ['-2', '6001', '99', 'CANCELLED'].includes(String(code)) ? 'CANCELLED'
    : ['408', 'TIMEOUT'].includes(String(code)) ? 'TIMEOUT'
    : ['409', '5000', 'RESOURCE_EXHAUSTED'].includes(String(code)) ? 'RESOURCE_EXHAUSTED'
    : ['403', 'PERMISSION_DENIED'].includes(String(code)) ? 'PERMISSION_DENIED'
    : ['404', 'UNSUPPORTED'].includes(String(code)) ? 'UNSUPPORTED'
    : String(code) === '6002' ? 'NETWORK_ERROR' : 'SYSTEM_ERROR';
  return new MizarError(normalized, 'Native authorization or payment did not complete');
}
/** Only explicitly supplied host bridges may report a capability. */
export function createLynxCommerce(injected?: NativeCommerceModules) {
  let disposed = false;
  const resolvedModules = new Map<PaymentProvider, NativeCommerceModule>();
  const states = new Map<PaymentProvider, Record<string, unknown>>();
  const probes = new Map<PaymentProvider, { module: NativeCommerceModule; promise: Promise<void>; finish(state?: Record<string, unknown>): void }>();
  const cancellations = new Set<() => void>();
  function resolveModule(provider: PaymentProvider): NativeCommerceModule | undefined {
    try { return injected?.[provider]; } catch { return undefined; }
  }
  function readSync(provider: PaymentProvider, module: NativeCommerceModule): boolean {
    try {
      const raw = module.getState?.();
      if (typeof raw === 'string') { states.set(provider, parse(raw)); return true; }
    } catch { /* An async-only bridge can reject direct getState calls; its receipt remains authoritative. */ }
    return false;
  }
  function read(provider: PaymentProvider) {
    if (disposed) return {};
    return states.get(provider) ?? {};
  }
  function refresh(provider: PaymentProvider): Promise<void> {
    if (disposed) return Promise.resolve();
    const module = resolveModule(provider);
    const existing = probes.get(provider);
    if (existing && existing.module === module) return existing.promise;
    existing?.finish();
    if (!module || typeof module.invoke !== 'function') { resolvedModules.delete(provider); states.delete(provider); return Promise.resolve(); }
    resolvedModules.set(provider, module);
    if (readSync(provider, module)) return Promise.resolve();
    let complete!: () => void, settled = false;
    const promise = new Promise<void>(resolve => { complete = resolve; });
    const finish = (state?: Record<string, unknown>) => {
      if (settled) return;
      settled = true; clearTimeout(timer); probes.delete(provider);
      // Failed refreshes revoke stale positive capabilities; late receipts cannot revive them.
      if (!disposed && state) states.set(provider, state); else states.delete(provider);
      complete();
    };
    const timer = setTimeout(() => finish(), 5000);
    probes.set(provider, { module, promise, finish });
    try {
      const accepted = module.invoke('getState', '{}', value => {
        const packet = parse(value), data = packet.data;
        finish(packet.ok === true && data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : undefined);
      }, () => finish());
      if (accepted === false || (typeof accepted === 'number' && accepted !== 1)) finish();
    } catch { finish(); }
    return promise;
  }
  if (injected) for (const provider of ['weixin', 'alipay'] as const) void refresh(provider);
  function available(provider: PaymentProvider, action: 'pay' | 'login') {
    const module = resolvedModules.get(provider), state = read(provider);
    return !disposed && typeof module?.invoke === 'function' && state.supported === true && state.configured === true
      && (provider !== 'weixin' || state.installed === true)
      && state[action] === true;
  }
  function invoke(provider: PaymentProvider, action: 'pay' | 'login', payload: object, timeout: number, signal?: AbortSignal): Promise<unknown> {
    if (disposed) return Promise.reject(new MizarError('CANCELLED', 'Native commerce owner was disposed'));
    if (signal?.aborted) return Promise.reject(new MizarError('CANCELLED', 'Native commerce wait was cancelled'));
    if (!available(provider, action)) return Promise.reject(new MizarError('UNSUPPORTED', 'The requested SDK is not configured or installed'));
    const module = resolvedModules.get(provider)!;
    if (occupied.has(module)) return Promise.reject(new MizarError('RESOURCE_EXHAUSTED', 'The native SDK already has an active request'));
    const ownership = Symbol('commerce');
    occupied.set(module, ownership);
    const release = () => { if (occupied.get(module) === ownership) occupied.delete(module); };
    return new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => { clearTimeout(timer); cancellations.delete(cancel); signal?.removeEventListener('abort', cancel); };
      const fail = (error: MizarError) => { if (settled) return; settled = true; cleanup(); reject(error); };
      const cancel = () => fail(new MizarError('CANCELLED', 'Native commerce wait was cancelled'));
      const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Native commerce wait timed out')), timeout);
      const finish = (raw: string, success: boolean) => {
        release();
        if (settled) return;
        const packet = parse(raw);
        if (!success || packet.ok !== true) { fail(failure(raw)); return; }
        settled = true; cleanup(); resolve(packet.data);
      };
      cancellations.add(cancel); signal?.addEventListener('abort', cancel, { once: true });
      if (signal?.aborted) { release(); cancel(); return; }
      try {
        const accepted = module.invoke(action, JSON.stringify(payload), raw => finish(raw, true), raw => finish(raw, false));
        if (accepted === false || (typeof accepted === 'number' && accepted !== 1)) { release(); fail(new MizarError('SYSTEM_ERROR', 'Native SDK refused dispatch')); }
      } catch { release(); fail(new MizarError('SYSTEM_ERROR', 'Native SDK dispatch failed')); }
    });
  }
  return {
    /** 宿主 ready 只补未确认状态；不永久缓存未注册/未初始化模块。 */
    async refreshUnready() {
      if (disposed) return;
      await Promise.all((['weixin', 'alipay'] as const)
        .filter(provider => { const state = states.get(provider); return state?.supported !== true || state.configured !== true; })
        .map(refresh));
    },
    /** 应用离开前台即作废展示快照；不取消已经交给 SDK 的支付或登录。 */
    invalidate() {
      if (disposed) return;
      for (const probe of [...probes.values()]) probe.finish();
      states.clear(); resolvedModules.clear();
    },
    async prepare() {
      if (disposed) throw new MizarError('CANCELLED', 'Native commerce owner was disposed');
      await Promise.all([refresh('weixin'), refresh('alipay')]);
      if (disposed) throw new MizarError('CANCELLED', 'Native commerce owner was disposed');
    },
    loginCapabilities() { return { weixin: available('weixin', 'login'), alipay: available('alipay', 'login') }; },
    paymentCapabilities(): PaymentCapabilities { return { weixin: { app: available('weixin', 'pay') }, alipay: { app: available('alipay', 'pay') } }; },
    async login(input: LoginOptions): Promise<LoginResult> {
      const options = loginOptions(input);
      if (options.provider === 'alipay') {
        const platform = read('alipay').platform;
        if (!['android', 'ios', 'harmony'].includes(platform as string)) throw new MizarError('UNSUPPORTED', 'Alipay App authorization platform is unavailable');
        if (platform === 'harmony' ? !options.authUrl || options.authInfo !== undefined : !options.authInfo || options.authUrl !== undefined) throw new MizarError('INVALID_ARGUMENT', 'Alipay authorization credential does not match this App platform');
      }
      const payload = options.provider !== 'alipay' ? {} : options.authUrl ? { authUrl: options.authUrl } : { authInfo: options.authInfo };
      return loginResult(await invoke(options.provider, 'login', payload, options.timeout, options.signal));
    },
    async requestPayment(input: RequestPaymentOptions): Promise<PaymentResult> {
      const options = paymentOptions(input);
      if (options.scene !== 'app') throw new MizarError('UNSUPPORTED', 'Native payment requires the app scene');
      const payload = options.provider === 'weixin' ? options.orderInfo : { orderInfo: options.orderInfo.orderStr };
      const result = await invoke(options.provider, 'pay', payload, options.timeout, options.signal) as Record<string, unknown> | undefined;
      if (!result || typeof result !== 'object') throw new MizarError('SYSTEM_ERROR', 'Invalid native payment receipt');
      let status: PaymentResult['status'] = 'client-completed';
      if (options.provider === 'weixin') {
        if (result.cancelled === true) throw new MizarError('CANCELLED', 'Payment was cancelled');
        if (result.requiresOrderQuery !== true) throw new MizarError('SYSTEM_ERROR', 'Invalid native payment receipt');
      } else {
        const resultStatus = String(result.resultStatus ?? '');
        if (['8000', '6004'].includes(resultStatus)) status = 'pending';
        else if (resultStatus !== '9000') throw failure(JSON.stringify({ errCode: resultStatus }));
      }
      return { provider: options.provider, scene: 'app', status, requiresOrderQuery: true };
    },
    dispose() { disposed = true; states.clear(); resolvedModules.clear(); for (const probe of [...probes.values()]) probe.finish(); for (const cancel of [...cancellations]) cancel(); },
  };
}
