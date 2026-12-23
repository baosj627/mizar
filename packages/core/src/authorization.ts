import { MizarError } from './errors.ts';
import { commerceFields, commerceText } from './payment.ts';
import type { PaymentProvider } from './payment.ts';

export interface AuthorizeOptions { provider: PaymentProvider; appId: string; redirectUri: string; scope?: 'snsapi_base' | 'snsapi_userinfo' | 'auth_base' | 'auth_user' }
export interface AuthorizeResult { redirected: true }
export interface GetAuthorizeResultOptions { provider: PaymentProvider }
export interface AuthorizeCallbackResult { code: string; state: string }
export interface AuthorizationAPI {
  authorize(options: AuthorizeOptions): Promise<AuthorizeResult>;
  getAuthorizeResult(options: GetAuthorizeResultOptions): Promise<AuthorizeCallbackResult | null>;
}
export type AuthorizationPort = Partial<AuthorizationAPI>;
export type AuthorizationCapabilities = Partial<Record<PaymentProvider, boolean>>;
export function authorizeProvider(input: GetAuthorizeResultOptions): GetAuthorizeResultOptions {
  const fields = commerceFields(input, ['provider']);
  if (fields.provider !== 'weixin' && fields.provider !== 'alipay') throw new MizarError('INVALID_ARGUMENT', 'Invalid authorization provider');
  return { provider: fields.provider };
}
export function authorizeOptions(input: AuthorizeOptions): AuthorizeOptions {
  const fields = commerceFields(input, ['provider', 'appId', 'redirectUri', 'scope']);
  const { provider } = authorizeProvider({ provider: fields.provider as PaymentProvider });
  const appId = commerceText(fields.appId, 128), redirectUri = commerceText(fields.redirectUri, 8192);
  const scope = fields.scope ?? (provider === 'weixin' ? 'snsapi_base' : 'auth_base');
  if (!(provider === 'weixin' ? ['snsapi_base', 'snsapi_userinfo'] : ['auth_base', 'auth_user']).includes(scope as string)) throw new MizarError('INVALID_ARGUMENT', 'Invalid authorization scope');
  return { provider, appId, redirectUri, scope: scope as AuthorizeOptions['scope'] };
}
export function authorizeCallbackResult(input: unknown): AuthorizeCallbackResult | null {
  if (input === null) return null;
  try {
    const fields = commerceFields(input, ['code', 'state']);
    return { code: commerceText(fields.code), state: commerceText(fields.state, 128) };
  } catch { throw new MizarError('SYSTEM_ERROR', 'Invalid authorization callback'); }
}
