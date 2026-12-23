import type { RequestPaymentOptions, PaymentResult, PaymentCapabilities } from '../../core/src/payment.ts';
import type { AuthorizeOptions, AuthorizeResult, GetAuthorizeResultOptions, AuthorizeCallbackResult, AuthorizationCapabilities } from '../../core/src/authorization.ts';
export interface WebCommerceCapabilities { payment: PaymentCapabilities; authorization: AuthorizationCapabilities; authorizationCallback: boolean }
export function createWebCommerce(browser: Window | undefined): {
  capabilities(): WebCommerceCapabilities;
  requestPayment(options: RequestPaymentOptions, requestId?: string): Promise<PaymentResult>;
  authorize(options: AuthorizeOptions): Promise<AuthorizeResult>;
  getAuthorizeResult(options: GetAuthorizeResultOptions): Promise<AuthorizeCallbackResult | null>;
  cancel(requestId: string): void;
  dispose(): void;
};
