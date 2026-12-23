import { MizarError } from '../../core/src/errors.ts';
import { paymentOptions, paymentResult } from '../../core/src/payment.ts';
import type { RequestPaymentOptions, PaymentResult, PaymentPort, PaymentCapabilities } from '../../core/src/payment.ts';
import { authorizeOptions, authorizeProvider } from '../../core/src/authorization.ts';
import type { AuthorizeOptions, AuthorizeResult, GetAuthorizeResultOptions, AuthorizeCallbackResult, AuthorizationPort, AuthorizationCapabilities } from '../../core/src/authorization.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';

type Capabilities = { payment: PaymentCapabilities; authorization: AuthorizationCapabilities; authorizationCallback: boolean };
const empty = (): Capabilities => ({ payment: {}, authorization: {}, authorizationCallback: false });
/** Browser-owned SDKs are never read from the Lynx background worker. */
export function createWebCommerceBridge(bridge: MizarRuntimeBridge): PaymentPort & AuthorizationPort & { capabilities(): Capabilities; ready: Promise<void>; dispose(): void } {
  const caller = createBridgeCaller(bridge, 5000);
  let disposed = false, sequence = 0, snapshot = empty();
  const owner = `web-commerce-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const pending = new Map<string, () => void>();
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Browser commerce adapter was disposed'); };
  const ready = caller.call<Capabilities>('invoke', ['getWebCommerceCapabilities', '{}']).then(value => {
    if (disposed) return;
    // Capabilities are bounded booleans; never trust arbitrary host records.
    snapshot = { payment: {}, authorization: {}, authorizationCallback: value?.authorizationCallback === true };
    for (const provider of ['weixin', 'alipay'] as const) {
      snapshot.payment[provider] = { h5: value?.payment?.[provider]?.h5 === true, jsapi: value?.payment?.[provider]?.jsapi === true };
      snapshot.authorization[provider] = value?.authorization?.[provider] === true;
    }
  }).catch(() => { snapshot = empty(); });
  const detach = (requestId: string) => { try { bridge.invoke?.('cancelWebCommerce', JSON.stringify({ requestId }), () => undefined); } catch {} };
  return {
    ready,
    capabilities: () => disposed ? empty() : { payment: { weixin: { ...snapshot.payment.weixin }, alipay: { ...snapshot.payment.alipay } }, authorization: { ...snapshot.authorization }, authorizationCallback: snapshot.authorizationCallback },
    async requestPayment(input: RequestPaymentOptions): Promise<PaymentResult> {
      active(); const options = paymentOptions(input);
      if (options.signal?.aborted) throw new MizarError('CANCELLED', 'Payment wait was cancelled');
      await ready; active();
      if (!snapshot.payment[options.provider]?.[options.scene]) throw new MizarError('UNSUPPORTED', 'Browser payment method is unavailable');
      const requestId = `${owner}-${++sequence}`, { signal, ...wire } = options;
      let rejectCancelled: (error: MizarError) => void = () => {};
      const cancelled = new Promise<never>((_, reject) => { rejectCancelled = reject; });
      const cancel = () => { detach(requestId); rejectCancelled(new MizarError('CANCELLED', 'Payment wait was cancelled')); };
      pending.set(requestId, cancel); signal?.addEventListener('abort', cancel, { once: true });
      try {
        if (signal?.aborted) { cancel(); return await cancelled; }
        const raw = await Promise.race([caller.call('invoke', ['webRequestPayment', JSON.stringify({ requestId, options: wire })], options.timeout), cancelled]);
        active(); return paymentResult(raw, options);
      } catch (failure) { detach(requestId); throw failure; }
      finally { pending.delete(requestId); signal?.removeEventListener('abort', cancel); }
    },
    async authorize(input: AuthorizeOptions): Promise<AuthorizeResult> {
      active(); const options = authorizeOptions(input); await ready; active();
      if (!snapshot.authorization[options.provider]) throw new MizarError('UNSUPPORTED', 'Web authorization is unavailable');
      const result = await caller.call<AuthorizeResult>('invoke', ['webAuthorize', JSON.stringify(options)]);
      active(); if (result?.redirected !== true) throw new MizarError('SYSTEM_ERROR', 'Invalid authorization receipt'); return { redirected: true };
    },
    async getAuthorizeResult(input: GetAuthorizeResultOptions): Promise<AuthorizeCallbackResult | null> {
      active(); const options = authorizeProvider(input); await ready; active();
      // Callback reading is still valid if the provider browser UA changed after redirect.
      return caller.call<AuthorizeCallbackResult | null>('invoke', ['webGetAuthorizeResult', JSON.stringify(options)]);
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...pending.values()]) cancel(); pending.clear(); caller.dispose(); snapshot = empty(); },
  };
}
