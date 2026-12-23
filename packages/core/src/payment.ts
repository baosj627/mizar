import { MizarError } from './errors.ts';

export type PaymentProvider = 'weixin' | 'alipay';
export type PaymentScene = 'mini-program' | 'app' | 'h5' | 'jsapi';
export interface WeixinPaymentOrder { timeStamp: string; nonceStr: string; package: string; signType: 'RSA' | 'MD5' | 'HMAC-SHA256'; paySign: string }
export interface WeixinAppPaymentOrder { appId: string; partnerId: string; prepayId: string; nonceStr: string; timeStamp: string; packageValue: string; sign: string; signType?: string; extData?: string }
interface PaymentControl { timeout?: number; signal?: AbortSignal }
export type RequestPaymentOptions = PaymentControl & (
  | { provider: 'weixin'; scene: 'mini-program'; orderInfo: WeixinPaymentOrder }
  | { provider: 'weixin'; scene: 'jsapi'; orderInfo: WeixinPaymentOrder & { appId: string } }
  | { provider: 'weixin'; scene: 'app'; orderInfo: WeixinAppPaymentOrder }
  | { provider: 'weixin'; scene: 'h5'; orderInfo: { url: string; returnUrl?: string } }
  | { provider: 'alipay'; scene: 'mini-program' | 'jsapi'; orderInfo: { tradeNO: string; orderStr?: never } | { orderStr: string; tradeNO?: never } }
  | { provider: 'alipay'; scene: 'app'; orderInfo: { orderStr: string } }
  | { provider: 'alipay'; scene: 'h5'; orderInfo: { url: string } }
);
/** Transport feedback only. Confirm the actual order through the merchant backend. */
export interface PaymentResult { provider: PaymentProvider; scene: PaymentScene; status: 'client-completed' | 'pending' | 'redirected'; requiresOrderQuery: true }
export type PaymentCapabilities = Partial<Record<PaymentProvider, Partial<Record<PaymentScene, boolean>>>>;
export interface PaymentPort { requestPayment?(options: RequestPaymentOptions & { timeout: number }): Promise<PaymentResult> }
export interface PaymentAPI { requestPayment(options: RequestPaymentOptions): Promise<PaymentResult> }

/** Snapshot data properties only; SDK credentials must not invoke application getters. */
export function commerceFields(value: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new MizarError('INVALID_ARGUMENT', 'Expected commerce options');
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Object.keys(descriptors).some(key => !allowed.includes(key) || !Object.prototype.hasOwnProperty.call(descriptors[key], 'value'))) throw new MizarError('INVALID_ARGUMENT', 'Invalid commerce options');
  return Object.fromEntries(Object.entries(descriptors).map(([key, descriptor]) => [key, descriptor.value]));
}
export function commerceText(value: unknown, max = 4096): string {
  if (typeof value !== 'string' || !value || value !== value.trim() || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) throw new MizarError('INVALID_ARGUMENT', 'Invalid commerce parameter');
  return value;
}
export function commerceSignal(value: unknown): AbortSignal | undefined {
  if (value !== undefined && (!value || typeof value !== 'object' || typeof (value as AbortSignal).aborted !== 'boolean' || typeof (value as AbortSignal).addEventListener !== 'function' || typeof (value as AbortSignal).removeEventListener !== 'function')) throw new MizarError('INVALID_ARGUMENT', 'Invalid cancellation signal');
  return value as AbortSignal | undefined;
}
export function paymentOptions(input: RequestPaymentOptions): RequestPaymentOptions & { timeout: number } {
  const fields = commerceFields(input, ['provider', 'scene', 'orderInfo', 'timeout', 'signal']);
  const { provider, scene } = fields;
  if ((provider !== 'weixin' && provider !== 'alipay') || typeof scene !== 'string' || !['mini-program', 'app', 'h5', 'jsapi'].includes(scene)) throw new MizarError('INVALID_ARGUMENT', 'Invalid payment provider or scene');
  const timeout = fields.timeout ?? 300000;
  if (!Number.isInteger(timeout) || (timeout as number) < 1 || (timeout as number) > 600000) throw new MizarError('INVALID_ARGUMENT', 'Payment timeout must be 1 to 600000ms');
  let order: Record<string, unknown>;
  if (scene === 'h5') {
    order = commerceFields(fields.orderInfo, provider === 'weixin' ? ['url', 'returnUrl'] : ['url']);
    commerceText(order.url, 131072);
    if (order.returnUrl !== undefined) commerceText(order.returnUrl, 8192);
    if (!/^https:\/\//i.test(order.url as string)) throw new MizarError('INVALID_ARGUMENT', 'Payment handoff requires HTTPS');
  } else if (provider === 'alipay') {
    order = commerceFields(fields.orderInfo, scene === 'app' ? ['orderStr'] : ['tradeNO', 'orderStr']);
    if ((order.tradeNO !== undefined) === (order.orderStr !== undefined)) throw new MizarError('INVALID_ARGUMENT', 'Provide exactly one Alipay payment credential');
    commerceText(order.tradeNO ?? order.orderStr, order.orderStr === undefined ? 128 : 131072);
  } else if (scene === 'app') {
    order = commerceFields(fields.orderInfo, ['appId', 'partnerId', 'prepayId', 'nonceStr', 'timeStamp', 'packageValue', 'sign', 'signType', 'extData']);
    for (const field of ['appId', 'partnerId', 'prepayId', 'nonceStr', 'timeStamp', 'packageValue', 'sign']) commerceText(order[field]);
    if (order.signType !== undefined) commerceText(order.signType, 32);
    if (order.extData !== undefined) commerceText(order.extData, 1024);
  } else {
    order = commerceFields(fields.orderInfo, ['timeStamp', 'nonceStr', 'package', 'signType', 'paySign', ...(scene === 'jsapi' ? ['appId'] : [])]);
    for (const field of ['timeStamp', 'nonceStr', 'package', 'signType', 'paySign', ...(scene === 'jsapi' ? ['appId'] : [])]) commerceText(order[field]);
    if (!['RSA', 'MD5', 'HMAC-SHA256'].includes(order.signType as string) || !/^prepay_id=\S+$/.test(order.package as string)) throw new MizarError('INVALID_ARGUMENT', 'Invalid WeChat signed payment fields');
  }
  if (provider === 'weixin' && scene !== 'h5' && !/^\d{1,16}$/.test(order.timeStamp as string)) throw new MizarError('INVALID_ARGUMENT', 'Invalid payment timestamp');
  return { provider, scene, orderInfo: order, timeout, signal: commerceSignal(fields.signal) } as RequestPaymentOptions & { timeout: number };
}
export function paymentResult(value: unknown, options: Pick<RequestPaymentOptions, 'provider' | 'scene'>): PaymentResult {
  try {
    const fields = commerceFields(value, ['provider', 'scene', 'status', 'requiresOrderQuery']);
    if (fields.provider !== options.provider || fields.scene !== options.scene || !['client-completed', 'pending', 'redirected'].includes(fields.status as string) || fields.requiresOrderQuery !== true || (fields.status === 'redirected' && options.scene !== 'h5')) throw new Error();
    return fields as unknown as PaymentResult;
  } catch { throw new MizarError('SYSTEM_ERROR', 'Invalid payment transport receipt', { operation: 'requestPayment' }); }
}
export function createPaymentAPI(port: PaymentPort | undefined, available: (options: RequestPaymentOptions) => boolean): PaymentAPI & { dispose(): void } {
  let disposed = false, busy = false;
  const cancellations = new Set<() => void>();
  return {
    async requestPayment(input) {
      if (disposed) throw new MizarError('CANCELLED', 'Payment owner was disposed');
      const options = paymentOptions(input);
      if (options.signal?.aborted) throw new MizarError('CANCELLED', 'Payment wait was cancelled');
      if (!available(options) || !port?.requestPayment) throw new MizarError('UNSUPPORTED', 'Payment is unavailable for this provider and scene');
      if (busy) throw new MizarError('RESOURCE_EXHAUSTED', 'A payment is already in progress');
      busy = true;
      return new Promise<PaymentResult>((resolve, reject) => {
        let settled = false;
        const cleanup = () => { clearTimeout(timer); cancellations.delete(cancel); options.signal?.removeEventListener('abort', cancel); };
        const fail = (error: unknown) => {
          if (settled) return;
          settled = true; cleanup();
          // Never attach SDK packets, order strings, signatures, or raw diagnostics.
          const code = error instanceof MizarError ? error.code : 'SYSTEM_ERROR';
          reject(new MizarError(code, 'Payment did not complete; query the order before retrying', { operation: 'requestPayment' }));
        };
        const cancel = () => fail(new MizarError('CANCELLED', 'Payment wait was cancelled'));
        const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Payment wait timed out')), options.timeout);
        cancellations.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
        if (options.signal?.aborted) { busy = false; cancel(); return; }
        // Cancellation only ends this wait. The provider may still be showing its cashier.
        Promise.resolve().then(() => { if (settled) return; return port.requestPayment!(options); }).then(value => {
          busy = false;
          if (settled) return;
          try { const result = paymentResult(value, options); settled = true; cleanup(); resolve(result); } catch (error) { fail(error); }
        }, error => { busy = false; fail(error); });
      });
    },
    dispose() { disposed = true; for (const cancel of [...cancellations]) cancel(); },
  };
}
