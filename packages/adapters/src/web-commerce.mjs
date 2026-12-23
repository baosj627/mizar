/** DOM-owned payment and OAuth handoffs. No signing, merchant requests or HTML execution. */
const paymentOwners = new WeakMap();
const oauthPrefix = 'mizar:oauth:v1:';
const oauthTTL = 10 * 60 * 1000;
const providers = ['weixin', 'alipay'];
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
const error = (code, message) => Object.assign(new Error(message), { code });
function fields(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('INVALID_ARGUMENT', 'Expected an options object');
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Object.keys(descriptors).some(key => !allowed.includes(key) || !('value' in descriptors[key]))) fail('INVALID_ARGUMENT', 'Unsupported options');
  return Object.fromEntries(Object.entries(descriptors).map(([key, descriptor]) => [key, descriptor.value]));
}
function text(value, maximum = 4096) {
  if (typeof value !== 'string' || !value.length || value.length > maximum || value !== value.trim() || /[\u0000-\u001f\u007f]/.test(value)) fail('INVALID_ARGUMENT', 'Invalid text parameter');
  return value;
}
function https(value) {
  text(value, 32768);
  let url; try { url = new URL(value); } catch { fail('INVALID_ARGUMENT', 'A valid HTTPS URL is required'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) fail('INVALID_ARGUMENT', 'Only HTTPS URLs without credentials or custom ports are accepted');
  return url;
}
function provider(value) { if (!providers.includes(value)) fail('INVALID_ARGUMENT', 'Unknown authorization provider'); return value; }
function signalCheck(signal) { if (signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) fail('INVALID_ARGUMENT', 'Invalid abort signal'); }
function payment(input) {
  const value = fields(input, ['provider', 'scene', 'orderInfo', 'timeout', 'signal']);
  provider(value.provider); signalCheck(value.signal);
  if (!['h5', 'jsapi'].includes(value.scene)) fail('UNSUPPORTED', 'This browser only supports H5 and JSAPI payment');
  value.timeout ??= 300000;
  if (!Number.isInteger(value.timeout) || value.timeout < 1 || value.timeout > 600000) fail('INVALID_ARGUMENT', 'Invalid payment timeout');
  if (value.scene === 'h5') {
    value.orderInfo = fields(value.orderInfo, value.provider === 'weixin' ? ['url', 'returnUrl'] : ['url']);
    const url = https(value.orderInfo.url);
    if (url.hash) fail('INVALID_ARGUMENT', 'Payment URLs cannot contain a fragment');
    if (value.provider === 'weixin') {
      if (url.hostname !== 'wx.tenpay.com' || url.pathname !== '/cgi-bin/mmpayweb-bin/checkmweb' || !url.searchParams.get('prepay_id') || !url.searchParams.get('sign')) fail('INVALID_ARGUMENT', 'Expected a signed WeChat H5 payment URL');
      if (value.orderInfo.returnUrl !== undefined) https(value.orderInfo.returnUrl);
    } else {
      if (!['openapi.alipay.com', 'openapi.alipaydev.com', 'openapi-sandbox.dl.alipaydev.com'].includes(url.hostname) || url.pathname !== '/gateway.do' || url.searchParams.get('method') !== 'alipay.trade.wap.pay' || !url.searchParams.get('app_id') || !url.searchParams.get('sign')) fail('INVALID_ARGUMENT', 'Expected a signed Alipay mobile website payment URL');
    }
  } else if (value.provider === 'weixin') {
    value.orderInfo = fields(value.orderInfo, ['appId', 'timeStamp', 'nonceStr', 'package', 'signType', 'paySign']);
    for (const name of ['appId', 'timeStamp', 'nonceStr', 'package', 'paySign']) text(value.orderInfo[name]);
    if (!['RSA', 'MD5', 'HMAC-SHA256'].includes(value.orderInfo.signType) || !/^\d{1,16}$/.test(value.orderInfo.timeStamp) || !/^prepay_id=\S+$/.test(value.orderInfo.package)) fail('INVALID_ARGUMENT', 'Invalid signed WeChat payment parameters');
  } else {
    value.orderInfo = fields(value.orderInfo, ['tradeNO', 'orderStr']);
    if ((value.orderInfo.tradeNO !== undefined) === (value.orderInfo.orderStr !== undefined)) fail('INVALID_ARGUMENT', 'Provide exactly one Alipay payment credential');
    text(value.orderInfo.tradeNO ?? value.orderInfo.orderStr, value.orderInfo.tradeNO !== undefined ? 64 : 32768);
  }
  return value;
}

export function createWebCommerce(browser) {
  let disposed = false;
  const activeRequests = new Map();
  let sequence = 0;
  const active = () => { if (disposed) fail('CANCELLED', 'Browser commerce owner was disposed'); };
  const canRedirect = () => !!browser && typeof browser.location?.assign === 'function';
  const ua = () => String(browser?.navigator?.userAgent ?? '');
  const weixin = () => /MicroMessenger/i.test(ua()) || typeof browser?.WeixinJSBridge?.invoke === 'function';
  const alipay = () => /AlipayClient/i.test(ua()) || typeof browser?.AlipayJSBridge?.call === 'function';
  const browserOrigin = () => { try { return new URL(browser?.location?.href).origin; } catch { return null; } };
  function sameOrigin(value) { const url = https(value); if (url.origin !== browserOrigin()) fail('INVALID_ARGUMENT', 'The return URL must stay on this application origin'); return url; }
  function storage() {
    try { const value = browser?.sessionStorage; if (value && ['getItem', 'setItem', 'removeItem'].every(name => typeof value[name] === 'function')) return value; } catch {}
    fail('UNSUPPORTED', 'Session storage is required for secure web authorization');
  }
  function authAvailable(which) {
    if (disposed || !canRedirect() || typeof browser?.crypto?.getRandomValues !== 'function' || !browserOrigin()) return false;
    if (which === 'weixin' && !weixin()) return false;
    if (which === 'alipay' && !alipay()) return false;
    try { storage(); return true; } catch { return false; }
  }
  function capabilities() {
    return {
      payment: {
        weixin: { h5: !disposed && canRedirect() && !weixin(), jsapi: !disposed && weixin() },
        alipay: { h5: !disposed && canRedirect(), jsapi: !disposed && alipay() },
      },
      authorization: { weixin: authAvailable('weixin'), alipay: authAvailable('alipay') },
      authorizationCallback: !disposed && !!browser?.location?.href && (() => { try { storage(); return true; } catch { return false; } })(),
    };
  }
  function requestPayment(input, requestId) {
    active();
    const options = payment(input);
    const id = requestId ?? `web-pay-${++sequence}`;
    text(id, 200);
    if (options.signal?.aborted) return Promise.reject(error('CANCELLED', 'Payment wait was cancelled'));
    if (!capabilities().payment[options.provider][options.scene]) return Promise.reject(error('UNSUPPORTED', 'This payment method is unavailable in the current browser'));
    if (paymentOwners.has(browser) || activeRequests.has(id)) return Promise.reject(error('RESOURCE_EXHAUSTED', 'A payment is already pending; query its order before trying again'));
    const owner = {};
    paymentOwners.set(browser, owner);
    return new Promise((resolve, reject) => {
      let settled = false, dispatched = false, readyHandler;
      const document = browser.document;
      const readyEvent = options.provider === 'weixin' ? 'WeixinJSBridgeReady' : 'AlipayJSBridgeReady';
      const release = () => { if (paymentOwners.get(browser) === owner) paymentOwners.delete(browser); clearTimeout(timer); };
      const detach = () => { if (readyHandler) document?.removeEventListener?.(readyEvent, readyHandler); readyHandler = undefined; options.signal?.removeEventListener('abort', cancel); activeRequests.delete(id); };
      const finish = (value, failure) => { release(); if (settled) return; settled = true; detach(); failure ? reject(failure) : resolve(value); };
      const receipt = status => ({ provider: options.provider, scene: options.scene, status, requiresOrderQuery: true });
      const abandon = failure => {
        if (settled) return;
        settled = true; detach(); reject(failure);
        // A timeout/cancel is not proof that the cashier closed. Only its actual
        // callback may release a dispatched slot; a page reload starts a new owner.
        if (!dispatched) release();
      };
      const cancel = () => abandon(error('CANCELLED', 'Payment wait was cancelled; this does not cancel the transaction'));
      const timer = setTimeout(() => abandon(error('TIMEOUT', 'Payment result is unknown; query the order on your server')), options.timeout);
      activeRequests.set(id, cancel);
      options.signal?.addEventListener('abort', cancel, { once: true });
      if (options.signal?.aborted) { cancel(); return; }
      const callback = result => {
        // SDK diagnostics may contain signed data: never expose the raw packet.
        const code = options.provider === 'weixin' ? result?.err_msg : String(result?.resultCode ?? '');
        if (code === 'get_brand_wcpay_request:ok' || code === '9000') finish(receipt('client-completed'));
        else if (code === '8000' || code === '6004') finish(receipt('pending'));
        else if (code === 'get_brand_wcpay_request:cancel' || code === '6001' || code === '99') finish(undefined, error('CANCELLED', 'Payment was cancelled'));
        else if (code === '6002') finish(undefined, error('NETWORK_ERROR', 'Payment network error; query the order on your server'));
        else finish(undefined, error('SYSTEM_ERROR', 'Payment did not return a successful receipt; query the order on your server'));
      };
      const dispatch = () => {
        if (settled || dispatched) return;
        const bridge = options.provider === 'weixin' ? browser.WeixinJSBridge : browser.AlipayJSBridge;
        if (typeof bridge?.[options.provider === 'weixin' ? 'invoke' : 'call'] !== 'function') return;
        dispatched = true;
        if (readyHandler) document?.removeEventListener?.(readyEvent, readyHandler);
        try {
          if (options.provider === 'weixin') bridge.invoke('getBrandWCPayRequest', options.orderInfo, callback);
          else bridge.call('tradePay', options.orderInfo, callback);
        } catch { finish(undefined, error('SYSTEM_ERROR', 'Payment bridge dispatch failed')); }
      };
      try {
        if (options.scene === 'h5') {
          const url = https(options.orderInfo.url);
          const embeddedReturn = options.provider === 'weixin' ? 'redirect_url' : 'return_url';
          const returns = url.searchParams.getAll(embeddedReturn);
          if (returns.length > 1) fail('INVALID_ARGUMENT', 'Ambiguous payment return URL');
          if (returns.length) sameOrigin(returns[0]);
          let target = options.orderInfo.url;
          if (options.orderInfo.returnUrl !== undefined) {
            sameOrigin(options.orderInfo.returnUrl);
            if (returns.length) fail('INVALID_ARGUMENT', 'A payment return URL was already signed into the URL');
            target += `${url.search ? '&' : '?'}redirect_url=${encodeURIComponent(options.orderInfo.returnUrl)}`;
          }
          dispatched = true; browser.location.assign(target); finish(receipt('redirected')); return;
        }
        readyHandler = dispatch;
        document?.addEventListener?.(readyEvent, readyHandler);
        dispatch();
      } catch (failure) { finish(undefined, failure?.code ? failure : error('SYSTEM_ERROR', 'Payment handoff failed')); }
    });
  }
  async function authorize(input) {
    active();
    const value = fields(input, ['provider', 'appId', 'redirectUri', 'scope']); provider(value.provider); text(value.appId, 128);
    const scopes = value.provider === 'weixin' ? ['snsapi_base', 'snsapi_userinfo'] : ['auth_base', 'auth_user'];
    const scope = value.scope ?? scopes[0];
    if (!scopes.includes(scope)) fail('INVALID_ARGUMENT', 'Unsupported web authorization scope');
    const redirect = sameOrigin(value.redirectUri);
    if (['code', 'auth_code', 'state'].some(name => redirect.searchParams.has(name))) fail('INVALID_ARGUMENT', 'Authorization redirect URL already contains callback fields');
    if (!authAvailable(value.provider)) fail('UNSUPPORTED', 'Web authorization is unavailable in this browser');
    const key = oauthPrefix + value.provider, store = storage();
    let state;
    try { state = Array.from(browser.crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join(''); }
    catch { fail('SYSTEM_ERROR', 'Secure authorization state could not be generated'); }
    const entry = JSON.stringify({ provider: value.provider, appId: value.appId, redirectUri: redirect.href, state, expiresAt: Date.now() + oauthTTL });
    try { store.setItem(key, entry); if (store.getItem(key) !== entry) throw new Error(); }
    catch { fail('STORAGE_ERROR', 'Authorization state could not be preserved'); }
    const url = new URL(value.provider === 'weixin' ? 'https://open.weixin.qq.com/connect/oauth2/authorize' : 'https://openauth.alipay.com/oauth2/publicAppAuthorize.htm');
    url.searchParams.set(value.provider === 'weixin' ? 'appid' : 'app_id', value.appId);
    url.searchParams.set('redirect_uri', redirect.href);
    if (value.provider === 'weixin') url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', scope); url.searchParams.set('state', state);
    if (value.provider === 'weixin') url.hash = 'wechat_redirect';
    try { browser.location.assign(url.href); }
    catch { try { store.removeItem(key); } catch {} fail('SYSTEM_ERROR', 'Authorization navigation failed'); }
    return { redirected: true };
  }
  async function getAuthorizeResult(input) {
    active();
    const value = fields(input, ['provider']); provider(value.provider);
    if (!browser?.location?.href) fail('UNSUPPORTED', 'Authorization callback requires a browser');
    const current = new URL(browser.location.href), parameter = value.provider === 'weixin' ? 'code' : 'auth_code';
    const codes = current.searchParams.getAll(parameter), states = current.searchParams.getAll('state');
    if (!codes.length && !states.length) return null;
    if (codes.length !== 1 || states.length !== 1) fail('INVALID_ARGUMENT', 'Incomplete or ambiguous authorization callback');
    const code = text(codes[0]), state = text(states[0], 128), store = storage(), key = oauthPrefix + value.provider;
    let entry;
    try { entry = JSON.parse(store.getItem(key) ?? 'null'); } catch { fail('STORAGE_ERROR', 'Authorization state is unavailable'); }
    if (!entry || entry.provider !== value.provider || !Number.isFinite(entry.expiresAt) || entry.expiresAt <= Date.now() || entry.expiresAt > Date.now() + oauthTTL) fail('PERMISSION_DENIED', 'Authorization state is missing or expired');
    if (entry.state !== state) fail('PERMISSION_DENIED', 'Authorization state does not match');
    const expected = https(entry.redirectUri);
    if (expected.origin !== current.origin || expected.pathname !== current.pathname || expected.hash !== current.hash) fail('PERMISSION_DENIED', 'Authorization returned to a different page');
    for (const name of new Set(expected.searchParams.keys())) if (JSON.stringify(expected.searchParams.getAll(name)) !== JSON.stringify(current.searchParams.getAll(name))) fail('PERMISSION_DENIED', 'Authorization return parameters do not match');
    if (value.provider === 'alipay' && current.searchParams.has('app_id') && (current.searchParams.getAll('app_id').length !== 1 || current.searchParams.get('app_id') !== entry.appId)) fail('PERMISSION_DENIED', 'Authorization returned for a different application');
    try { store.removeItem(key); if (store.getItem(key) !== null) throw new Error(); }
    catch { fail('STORAGE_ERROR', 'Authorization state could not be consumed'); }
    // Remove one-time credentials from the current address before application requests.
    current.searchParams.delete(parameter); current.searchParams.delete('state');
    try { browser.history?.replaceState?.(browser.history.state ?? null, '', current.href); } catch { /* State was consumed; a repeated callback cannot be accepted. */ }
    return { code, state };
  }
  return {
    capabilities, requestPayment, authorize, getAuthorizeResult,
    cancel(requestId) { text(requestId, 200); activeRequests.get(requestId)?.(); },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...activeRequests.values()]) cancel(); activeRequests.clear(); },
  };
}
