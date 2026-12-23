import { MizarError } from '../../core/src/errors.ts';
import { paymentOptions } from '../../core/src/payment.ts';
import type { PaymentCapabilities, PaymentProvider, PaymentResult, RequestPaymentOptions } from '../../core/src/payment.ts';
import type { TaroRuntime } from './taro.ts';

const occupied = new WeakMap<object, symbol>();
export function createTaroPayment(taro: TaroRuntime) {
  let disposed = false;
  const cancellations = new Set<() => void>();
  function available(provider: PaymentProvider): boolean {
    if (disposed) return false;
    try {
      return provider === 'weixin'
        ? taro.getEnv?.() === 'WEAPP' && typeof taro.requestPayment === 'function' && taro.canIUse?.('requestPayment') !== false
        : taro.getEnv?.() === 'ALIPAY' && typeof taro.tradePay === 'function' && taro.canIUse?.('tradePay') === true;
    } catch { return false; }
  }
  return {
    capabilities(): PaymentCapabilities { return { weixin: { 'mini-program': available('weixin') }, alipay: { 'mini-program': available('alipay') } }; },
    async requestPayment(input: RequestPaymentOptions): Promise<PaymentResult> {
      if (disposed) throw new MizarError('CANCELLED', 'Payment adapter was disposed');
      const options = paymentOptions(input);
      if (options.scene !== 'mini-program' || !available(options.provider)) throw new MizarError('UNSUPPORTED', 'Mini-program payment is unavailable');
      if (options.signal?.aborted) throw new MizarError('CANCELLED', 'Payment wait was cancelled');
      if (occupied.has(taro)) throw new MizarError('RESOURCE_EXHAUSTED', 'The platform cashier is already in use');
      const ownership = Symbol('payment');
      occupied.set(taro, ownership);
      const release = () => { if (occupied.get(taro) === ownership) occupied.delete(taro); };
      return new Promise<PaymentResult>((resolve, reject) => {
        let settled = false;
        const cleanup = () => { clearTimeout(timer); cancellations.delete(cancel); options.signal?.removeEventListener('abort', cancel); };
        const fail = (code: 'CANCELLED' | 'TIMEOUT' | 'NETWORK_ERROR' | 'PERMISSION_DENIED' | 'SYSTEM_ERROR') => {
          if (settled) return;
          settled = true; cleanup(); reject(new MizarError(code, 'Mini-program payment did not complete; query the order before retrying', { operation: 'requestPayment' }));
        };
        const cancel = () => fail('CANCELLED');
        const timer = setTimeout(() => fail('TIMEOUT'), options.timeout);
        const finish = (value: unknown, success: boolean) => {
          release();
          if (settled) return;
          const packet = value && typeof value === 'object' ? Object.getOwnPropertyDescriptors(value) : {};
          let status: PaymentResult['status'] | undefined;
          if (options.provider === 'alipay') {
            const resultCode = String(packet.resultCode?.value ?? '');
            if (resultCode === '6001' || resultCode === '99') { fail('CANCELLED'); return; }
            if (resultCode === '6002') { fail('NETWORK_ERROR'); return; }
            if (success && resultCode === '9000') status = 'client-completed';
            if (success && ['8000', '6004'].includes(resultCode)) status = 'pending';
          } else {
            const message = typeof packet.errMsg?.value === 'string' ? packet.errMsg.value : '';
            if (/cancel/i.test(message)) { fail('CANCELLED'); return; }
            if (/deny|denied/i.test(message)) { fail('PERMISSION_DENIED'); return; }
            if (success && /^requestPayment:ok(?:\s|$)/.test(message)) status = 'client-completed';
          }
          if (!status) { fail('SYSTEM_ERROR'); return; }
          settled = true; cleanup(); resolve({ provider: options.provider, scene: options.scene, status, requiresOrderQuery: true });
        };
        cancellations.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
        if (options.signal?.aborted) { release(); cancel(); return; }
        try {
          const callbacks = { success: (value: unknown) => finish(value, true), fail: (value: unknown) => finish(value, false) };
          const work = options.provider === 'weixin'
            ? taro.requestPayment!({ ...options.orderInfo, ...callbacks } as Parameters<NonNullable<TaroRuntime['requestPayment']>>[0])
            : taro.tradePay!({ ...options.orderInfo, ...callbacks });
          if (work && typeof work.then === 'function') Promise.resolve(work).then(callbacks.success, callbacks.fail);
        } catch { release(); fail('SYSTEM_ERROR'); }
      });
    },
    dispose() { disposed = true; for (const cancel of [...cancellations]) cancel(); },
  };
}
