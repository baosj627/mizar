// Copyright 2026 Mizar. All rights reserved.
// Adapted from Mizar QuicRequestModule / QuicRequestPolicy (2026).
// Modifications: framework-owned cancellation/deadlines, bounded responses,
// sanitized errors and redirect-safe system transport; no business policy.
import { buffer, util, url } from '@kit.ArkTS';
import { BusinessError, systemDateTime } from '@kit.BasicServicesKit';
import { rcp } from '@kit.RemoteCommunicationKit';
import { MizarPolicy } from './MizarPolicy';

interface RequestArgs {
  requestId: string; url: string; method: string; headers: Record<string, string>;
  body: string | null; timeout: number; replaySafe?: boolean; stream?: boolean; maxBytes?: number;
  conservativeTransport?: boolean;
  binary?: boolean; bodyEncoding?: string; cookies?: string; cookieGeneration?: number;
}
interface RequestTransport {
  backend: string; protocol: string | null; fallbackUsed?: boolean; conservative?: boolean; connectMs?: number;
}
interface RequestResult {
  statusCode: number; body: string; headers: Record<string, string>; transport: RequestTransport;
  receivedBytes?: number;
}
interface CookieWire { origins?: string[]; allowInsecureLocalhost?: boolean; url?: string; name?: string; value?: string; domain?: string; path?: string; secure?: boolean; httpOnly?: boolean; expiresAt?: number; sameSite?: string }
interface CookieEntry { name: string; value: string; domain: string; path: string; secure: boolean; httpOnly: boolean; hostOnly: boolean; expiresAt: number | null; sameSite: string | null }
class RequestCookieStore {
  static operations: string[] = ['configureRequestCookies', 'getRequestCookies', 'setRequestCookie', 'removeRequestCookies'];
  generation: number = 0; private origins: Set<string> = new Set(); private hosts: Set<string> = new Set(); private entries: Map<string, CookieEntry> = new Map();
  private parsed(value: string): url.URL { let parsed: url.URL; try { parsed = url.URL.parseURL(value); } catch (_) { throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid Cookie URL.'); } if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.hash || value.length > 8192 || /[\s\\\x00-\x1f\x7f]/.test(value)) throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid Cookie URL.'); return parsed; }
  private scope(value: string): url.URL { if (!this.origins.size) throw new MizarRequestError('NOT_INITIALIZED', 'Configure application Cookie origins first.'); const parsed = this.parsed(value); if (!this.origins.has(parsed.origin)) throw new MizarRequestError('INVALID_ARGUMENT', 'Cookie origin is outside application scope.'); return parsed; }
  private keys(value: Object, allowed: string[]): void { if (Object.keys(value).some((key: string): boolean => !allowed.includes(key))) throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid Cookie fields.'); }
  private purge(): void { const now = Date.now(); for (const pair of this.entries.entries()) if (pair[1].expiresAt !== null && pair[1].expiresAt! <= now) this.entries.delete(pair[0]); }
  private match(entry: CookieEntry, parsed: url.URL): boolean { const path = parsed.pathname || '/'; return (parsed.hostname === entry.domain || !entry.hostOnly && parsed.hostname.endsWith('.' + entry.domain)) && (path === entry.path || path.startsWith(entry.path) && (entry.path.endsWith('/') || path.charAt(entry.path.length) === '/')) && (!entry.secure || parsed.protocol === 'https:'); }
  private put(parsed: url.URL, entry: CookieEntry): void {
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}$/.test(entry.name) || entry.value.length > 4096 || /[^\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]/.test(entry.value) || !this.hosts.has(entry.domain) || !(parsed.hostname === entry.domain || !entry.hostOnly && parsed.hostname.endsWith('.' + entry.domain)) || !entry.path.startsWith('/') || entry.path.length > 1024 || /[\x00-\x20\x7f;\\]/.test(entry.path) || entry.secure && parsed.protocol !== 'https:' || entry.sameSite !== null && !['strict', 'lax', 'none'].includes(entry.sameSite) || entry.sameSite === 'none' && !entry.secure || entry.name.startsWith('__Secure-') && !entry.secure || entry.name.startsWith('__Host-') && (!entry.secure || !entry.hostOnly || entry.path !== '/')) throw new MizarRequestError('INVALID_ARGUMENT', 'Cookie attributes rejected.');
    this.purge(); const key = entry.name + '\n' + entry.domain + '\n' + entry.path; if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) { this.entries.delete(key); return; }
    if (!this.entries.has(key) && this.entries.size >= 128) throw new MizarRequestError('RESOURCE_EXHAUSTED', 'Cookie count exceeded.'); let bytes = entry.name.length + entry.value.length; for (const pair of this.entries.entries()) if (pair[0] !== key) bytes += pair[1].name.length + pair[1].value.length; if (bytes > 32768) throw new MizarRequestError('RESOURCE_EXHAUSTED', 'Cookie bytes exceeded.'); this.entries.set(key, entry);
  }
  invoke(action: string, json: string): Object | null {
    const args = JSON.parse(json) as CookieWire; if (!args || typeof args !== 'object' || Array.isArray(args)) throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid Cookie fields.');
    if (action === 'configureRequestCookies') {
      this.keys(args, ['origins', 'allowInsecureLocalhost']); if (!Array.isArray(args.origins) || args.origins.length < 1 || args.origins.length > 16 || args.allowInsecureLocalhost !== undefined && typeof args.allowInsecureLocalhost !== 'boolean') throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid Cookie origins.');
      const origins: Set<string> = new Set(), hosts: Set<string> = new Set();
      for (const input of args.origins) { const parsed = this.parsed(input); if (parsed.search || parsed.pathname !== '/' && parsed.pathname !== '' || parsed.protocol !== 'https:' && !(args.allowInsecureLocalhost === true && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) || origins.has(parsed.origin)) throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid Cookie origins.'); origins.add(parsed.origin); hosts.add(parsed.hostname); }
      this.origins = origins; this.hosts = hosts; this.entries.clear(); this.generation++; return null;
    }
    if (typeof args.url !== 'string') throw new MizarRequestError('INVALID_ARGUMENT', 'Cookie URL required.'); const parsed = this.scope(args.url);
    if (action === 'getRequestCookies') { this.keys(args, ['url']); this.purge(); const result: CookieEntry[] = []; for (const entry of this.entries.values()) if (!entry.httpOnly && this.match(entry, parsed)) result.push(entry); return result; }
    if (action === 'removeRequestCookies') { this.keys(args, ['url', 'name']); if (args.name !== undefined && !/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}$/.test(args.name)) throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid Cookie name.'); for (const pair of this.entries.entries()) if (this.match(pair[1], parsed) && (args.name === undefined || pair[1].name === args.name)) this.entries.delete(pair[0]); this.generation++; return null; }
    this.keys(args, ['url', 'name', 'value', 'domain', 'path', 'secure', 'httpOnly', 'expiresAt', 'sameSite']);
    if (action !== 'setRequestCookie' || typeof args.name !== 'string' || typeof args.value !== 'string' || args.domain !== undefined && typeof args.domain !== 'string' || args.path !== undefined && typeof args.path !== 'string' || args.secure !== undefined && typeof args.secure !== 'boolean' || args.httpOnly !== undefined && typeof args.httpOnly !== 'boolean' || args.expiresAt !== undefined && (!Number.isSafeInteger(args.expiresAt) || args.expiresAt < 0 || args.expiresAt > 8640000000000000) || args.sameSite !== undefined && typeof args.sameSite !== 'string') throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid Cookie fields.');
    const entry: CookieEntry = { name: args.name, value: args.value, domain: (args.domain ?? parsed.hostname).toLowerCase().replace(/^\./, ''), path: args.path ?? '/', secure: args.secure ?? false, httpOnly: args.httpOnly ?? false, hostOnly: args.domain === undefined, expiresAt: args.expiresAt ?? null, sameSite: args.sameSite ?? null }; this.put(parsed, entry); this.generation++; return null;
  }
  header(value: string): string { const parsed = this.scope(value); this.purge(); const matches: CookieEntry[] = []; for (const entry of this.entries.values()) if (this.match(entry, parsed)) matches.push(entry); matches.sort((a: CookieEntry, b: CookieEntry): number => b.path.length - a.path.length); const header = matches.map((entry: CookieEntry): string => entry.name + '=' + entry.value).join('; '); if (header.length > 8192) throw new MizarRequestError('RESOURCE_EXHAUSTED', 'Cookie header exceeded.'); return header; }
  accept(value: string, cookies: rcp.ResponseCookie[], generation: number): void {
    if (generation !== this.generation) return; let parsed: url.URL; try { parsed = this.scope(value); } catch (_) { return; }
    for (const cookie of cookies) { const path = parsed.pathname || '/', slash = path.lastIndexOf('/'); let expiry: number | null = cookie.expires === undefined ? null : Date.parse(cookie.expires); if (expiry !== null && !Number.isFinite(expiry)) continue; if (typeof cookie.maxAge === 'number' && Number.isFinite(cookie.maxAge)) expiry = Date.now() + Math.max(0, Math.min(cookie.maxAge, 34560000)) * 1000;
      const entry: CookieEntry = { name: cookie.name, value: cookie.value ?? '', domain: (cookie.domain ?? parsed.hostname).toLowerCase().replace(/^\./, ''), path: cookie.path ?? (slash <= 0 ? '/' : path.slice(0, slash)), secure: cookie.isSecure === true, httpOnly: cookie.httpOnly === true, hostOnly: cookie.domain === undefined, expiresAt: expiry === null ? null : Math.floor(Math.min(expiry, Date.now() + 34560000000)), sameSite: cookie.sameSite?.toLowerCase() ?? null }; try { this.put(parsed, entry); } catch (_) { /* Never enlarge Cookie origin authority for server input. */ }
    }
  }
  dispose(): void { this.entries.clear(); this.origins.clear(); this.hosts.clear(); this.generation++; }
}
export interface RequestStreamEvent {
  requestId: string; kind: string; statusCode?: number; headers?: Record<string, string>; transport?: RequestTransport;
  sequence?: number; receivedBytes?: number; base64?: string;
}
interface RequestStreamResult { statusCode: number; headers: Record<string, string>; transport: RequestTransport; receivedBytes: number }

export class MizarRequestError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

/** Legacy method gate; call sites must also require explicit replaySafe consent. */
export function supportsHttp3Fallback(method: string): boolean {
  switch (method.trim().toUpperCase()) {
    case 'GET':
    case 'HEAD':
    case 'OPTIONS':
      return true;
    default:
      return false;
  }
}
export function shouldRetryWithSystemStack(method: string, preferHttp3: boolean): boolean {
  return preferHttp3 && supportsHttp3Fallback(method);
}

// 仅普通 HTTPS 只读查询参与弱网调度；不能由传输提示反向授予重放权限。
function adaptiveRead(args: RequestArgs): boolean {
  return args.replaySafe === true && !args.stream && !args.binary && args.cookies !== 'include' &&
    (args.method === 'GET' || args.method === 'HEAD') && args.url.toLowerCase().startsWith('https://');
}

class RequestSession {
  args: RequestArgs; terminal: boolean = false; timer: number = -1; deadline: number;
  closing: boolean = false; adaptive: boolean; conservative: boolean;
  attempt: number = 0; received: number = 0;
  currentUrl: string; originalOrigin: string; redirects: number = 0; fallbackUsed: boolean = false;
  rcpSession: rcp.Session | null = null; rcpRequest: rcp.Request | null = null;
  streamStatus: number = 0; streamHeaders: Record<string, string> | null = null; headerPublished: boolean = false; streamSequence: number = 0;
  resolve: (result: Object | null) => void; reject: (error: MizarRequestError) => void;
  constructor(args: RequestArgs, deadline: number, resolve: (result: Object | null) => void,
    reject: (error: MizarRequestError) => void) {
    this.args = args; this.deadline = deadline; this.resolve = resolve; this.reject = reject;
    this.adaptive = adaptiveRead(args);
    this.conservative = args.conservativeTransport === true && this.adaptive;
    this.currentUrl = args.url; this.originalOrigin = url.URL.parseURL(args.url).origin;
  }
}

/**
 * Uses the already-supported system RCP stack, not a GET downgrade. The legacy
 * explicitly read-only H3 preference / one-fallback policy and lifecycle are
 * retained with
 * one end-to-end deadline. The old NetworkKit path is not copied literally:
 * its redirect disabling is API23+, and redirect-limit failures do not preserve
 * the facade's normal 3xx response contract. We never replay writes to switch
 * between network engines after a failure.
 *
 * Local SDK: @hms.collaboration.rcp.d.ts autoRedirect/assumesHTTP3Capable are
 * API11 and response.httpVersion is API12 (host minimum API20). The negotiated
 * protocol comes only from the actual response, never from our H3 preference.
 */
export class MizarRequest {
  private cookies: RequestCookieStore = new RequestCookieStore();
  private emit: ((event: RequestStreamEvent) => void) | null;
  constructor(emit?: (event: RequestStreamEvent) => void) { this.emit = emit ?? null; }
  private requests: Map<string, RequestSession> = new Map();
  private disposed: boolean = false;
  private static readonly maximumBytes: number = 16 * 1024 * 1024;
  // A failed SDK close does not prove that the transport has stopped. Retain
  // its original runtime/attempt even through runtime replacement; never turn
  // an unknown release into a reusable 32-request slot or another H3 attempt.
  private static quarantined: Map<RequestSession, MizarRequest> = new Map();

  static handles(action: string): boolean { return action === 'request' || action === 'requestStream' || action === 'requestBinary' || action === 'cancelRequest' || RequestCookieStore.operations.includes(action); }

  invoke(action: string, json: string): Promise<Object | null> {
    try {
      if (RequestCookieStore.operations.includes(action)) { if (this.disposed) throw new MizarRequestError('CANCELLED', 'Runtime disposed.'); return Promise.resolve(this.cookies.invoke(action, json)); }
      const parsed: ESObject = JSON.parse(json);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new MizarRequestError('INVALID_ARGUMENT', 'Request requires an object.');
      }
      const args = parsed as RequestArgs;
      if (typeof args.requestId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(args.requestId)) {
        throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid request id.');
      }
      if (action === 'cancelRequest') {
        const session = this.requests.get(args.requestId);
        if (session) {
          if (session.terminal) this.retryCleanup(session);
          else this.fail(session, 'CANCELLED', 'Request cancelled.');
        }
        return Promise.resolve(null);
      }
      if (action !== 'request' && action !== 'requestStream' && action !== 'requestBinary') throw new MizarRequestError('UNSUPPORTED', 'Unsupported request operation.');
      args.stream = action === 'requestStream';
      args.binary = action === 'requestBinary';
      if (args.stream && !this.emit) throw new MizarRequestError('UNSUPPORTED', 'Stream event owner is unavailable.');
      if (this.disposed) throw new MizarRequestError('CANCELLED', 'Runtime disposed.');
      if (this.requests.has(args.requestId)) throw new MizarRequestError('INVALID_ARGUMENT', 'Request id is already active.');
      this.validate(args);
      args.cookieGeneration = this.cookies.generation;
      if (args.cookies === 'include') { if (Object.keys(args.headers).some((key: string): boolean => key.toLowerCase() === 'cookie')) throw new MizarRequestError('INVALID_ARGUMENT', 'Cookie header conflicts with private jar.'); const cookie = this.cookies.header(args.url); if (cookie) args.headers['Cookie'] = cookie; }
      MizarRequest.retryRetained();
      if (MizarRequest.quarantined.size > 0) throw new MizarRequestError('RESOURCE_EXHAUSTED', 'A previous request transport has not been released.');
      if (this.requests.size >= 32) throw new MizarRequestError('RESOURCE_EXHAUSTED', 'At most 32 requests may run concurrently.');
      return new Promise<Object | null>((resolve: (result: Object | null) => void,
        reject: (error: MizarRequestError) => void): void => {
        const session = new RequestSession(args, args.timeout > 0 ? this.now() + args.timeout : 0, resolve, reject);
        this.requests.set(args.requestId, session);
        if (args.timeout > 0) session.timer = setTimeout((): void => {
          this.fail(session, 'TIMEOUT', 'Request timed out.');
        }, args.timeout);
        this.start(session, !session.conservative && args.replaySafe === true && args.url.toLowerCase().startsWith('https://') && supportsHttp3Fallback(args.method));
      });
    } catch (error) {
      return Promise.reject(error instanceof MizarRequestError ? error :
        new MizarRequestError('INVALID_ARGUMENT', 'Invalid request arguments.'));
    }
  }

  private validate(args: RequestArgs): void {
    if (typeof args.url !== 'string' || args.url.length === 0 || args.url.length > 8192 || /[\s\0]/.test(args.url)) {
      throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid request URL.');
    }
    let parsed: url.URL;
    try { parsed = url.URL.parseURL(args.url); } catch (_) { throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid request URL.'); }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username.length > 0 || parsed.password.length > 0 || parsed.hash.length > 0) {
      throw new MizarRequestError('INVALID_ARGUMENT', 'Request requires an HTTP(S) URL without credentials or fragment.');
    }
    if (typeof args.method !== 'string' || !['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(args.method)) {
      throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid request method.');
    }
    if (!Number.isInteger(args.timeout) || args.timeout < 0 || args.timeout > 2147483647) {
      throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid request timeout.');
    }
    if (args.replaySafe !== undefined && typeof args.replaySafe !== 'boolean') throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid request replay policy.');
    if (args.conservativeTransport !== undefined && typeof args.conservativeTransport !== 'boolean') throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid transport policy.');
    if ((args.stream || args.binary) && (!Number.isSafeInteger(args.maxBytes) || args.maxBytes! < 1 || args.maxBytes! > MizarRequest.maximumBytes)) throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid response byte quota.');
    if (args.cookies !== undefined && !['include', 'omit'].includes(args.cookies) || args.binary && args.bodyEncoding !== 'base64' || !args.binary && args.bodyEncoding !== undefined) throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid request byte/Cookie mode.');
    if (args.binary && args.body !== null) { if (typeof args.body !== 'string' || args.body.length > 2796204 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(args.body)) throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid binary body.'); const bytes = new util.Base64Helper().decodeSync(args.body); if (bytes.byteLength > 2 * 1024 * 1024 || new util.Base64Helper().encodeToStringSync(bytes) !== args.body) throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid binary body.'); }
    if (args.body !== null && typeof args.body !== 'string') throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid request body.');
    if ((args.method === 'GET' || args.method === 'HEAD') && args.body !== null) throw new MizarRequestError('INVALID_ARGUMENT', 'GET and HEAD cannot contain a body.');
    if (!args.headers || typeof args.headers !== 'object' || Array.isArray(args.headers)) {
      throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid request headers.');
    }
    const keys = Object.keys(args.headers);
    if (keys.length > 128) throw new MizarRequestError('INVALID_ARGUMENT', 'Too many request headers.');
    for (const key of keys) {
      const value = args.headers[key];
      if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key) || typeof value !== 'string' || value.length > 8192 || /[\r\n\0]/.test(value)) {
        throw new MizarRequestError('INVALID_ARGUMENT', 'Invalid request headers.');
      }
    }
  }

  private now(): number { return systemDateTime.getUptime(systemDateTime.TimeType.STARTUP, false); }
  private active(session: RequestSession): boolean { return !session.terminal && this.requests.get(session.args.requestId) === session; }
  private remaining(session: RequestSession): number {
    return session.deadline === 0 ? 60000 : Math.max(0, Math.ceil(session.deadline - this.now()));
  }
  private start(session: RequestSession, preferHttp3: boolean): void {
    if (!this.active(session)) return;
    const timeout = this.remaining(session);
    if (timeout <= 0) { this.fail(session, 'TIMEOUT', 'Request timed out.'); return; }
    session.attempt += 1;
    this.startRcp(session, timeout, preferHttp3);
  }

  private startRcp(session: RequestSession, timeout: number, preferHttp3: boolean): void {
    const attempt = session.attempt;
    // 仅限制首次 H3 偏好建连，避免黑洞耗尽整个请求期限；传输、重定向和回退共用原截止时间。
    // network::plan 高位只给出建连预算；不能授予重放权限或重置总期限。
    const eligible = preferHttp3 && session.adaptive && session.deadline > 0;
    const plan = eligible ? MizarPolicy.network(1, timeout) : -1;
    const budget = plan >> 2;
    const probeMs = plan >= 0 && budget <= 1500 && budget < timeout ? budget :
      (eligible && timeout >= 2000 ? Math.min(1500, Math.floor(timeout / 3)) : 0);
    const probe = probeMs > 0;
    const connectMs = probe ? probeMs : timeout;
    let responseStarted = false;
    let connectTimedOut = false;
    try {
      const nativeSession = rcp.createSession();
      session.rcpSession = nativeSession;
      const request = new rcp.Request(session.currentUrl, session.args.method, session.args.headers);
      session.rcpRequest = request;
      if (session.args.body !== null) request.content = session.args.binary ? new util.Base64Helper().decodeSync(session.args.body).buffer as ArrayBuffer : session.args.body;
      // 普通响应由 RCP 一次性交付。不要为每个接口走原生分片回调：部分鸿蒙版本在
      // ToCallbackResponseBodyRecorder 收尾时会在主线程崩溃。只有真正的流式接口逐块消费。
      const limit = session.args.stream || session.args.binary ? session.args.maxBytes! : MizarRequest.maximumBytes;
      let pendingError: MizarRequestError | null = null;
      const abortAfterCallback = (code: string, message: string): void => {
        if (pendingError !== null) return;
        pendingError = new MizarRequestError(code, message);
        // 避免在 RCP 自己的回调栈内销毁会话，也不能误关重定向或回退后的新连接。
        Promise.resolve().then((): void => {
          if (this.active(session) && session.attempt === attempt) this.fail(session, code, message);
        });
      };
      const events: rcp.HttpEventsHandler = {
        onTimeInfo: (info: rcp.TimeInfo): void => {
          // RCP 建连和传输超时同为 1007900028。缺少阶段证据或已进入传输，不能按建连超时补发。
          connectTimedOut = probe && info.totalTimeMs >= connectMs - 1 && info.tlsHandshakeTimeMs === 0 &&
            info.preTransferTimeMs === 0 && info.startTransferTimeMs === 0;
        },
        onStatusCodeReceive: (status: number): void => {
          if (status > 0) responseStarted = true;
          if (this.active(session) && session.attempt === attempt && session.args.stream) { session.streamStatus = status; this.publishHeaders(session); }
        },
        onHeaderReceive: (input: rcp.ResponseHeaders): void => {
          responseStarted = true;
          if (this.active(session) && session.attempt === attempt && session.args.stream) { session.streamHeaders = this.headers(input, session.args.cookies === 'include'); this.publishHeaders(session); }
        }
      };
      if (session.args.stream) {
        events.onDataReceive = (chunk: ArrayBuffer): number => {
          if (!this.active(session) || session.attempt !== attempt || pendingError !== null) return 0;
          if (chunk.byteLength > limit - session.received) {
            abortAfterCallback('RESOURCE_EXHAUSTED', 'Request response exceeds its byte quota.'); return 0;
          }
          if (!session.headerPublished) { abortAfterCallback('NETWORK_ERROR', 'Stream response metadata did not precede its bytes.'); return 0; }
          for (let offset = 0; offset < chunk.byteLength; offset += 32768) {
            const bytes = new Uint8Array(chunk.slice(offset, Math.min(chunk.byteLength, offset + 32768))); session.received += bytes.byteLength;
            this.publish({ requestId: session.args.requestId, kind: 'chunk', sequence: ++session.streamSequence, receivedBytes: session.received, base64: new util.Base64Helper().encodeToStringSync(bytes) });
            if (!this.active(session)) return 0;
          }
          return chunk.byteLength;
        };
      } else {
        request.destination = 'array-buffer';
        events.onDownloadProgress = (_total: number, received: number): void => {
          if (!this.active(session) || session.attempt !== attempt) return;
          if (received > 0) responseStarted = true;
          if (received > limit) abortAfterCallback('RESOURCE_EXHAUSTED', 'Request response exceeds its byte quota.');
        };
      }
      request.configuration = {
        transfer: { autoRedirect: false, assumesHTTP3Capable: preferHttp3,
          timeout: { connectMs: connectMs, transferMs: timeout } },
        processing: { validateResponse: (_response: rcp.Response): boolean => true },
        tracing: { collectTimeInfo: session.adaptive, httpEventsHandler: events }
      };
      nativeSession.fetch(request).then((response: rcp.Response): void => {
        if (!this.active(session) || session.attempt !== attempt) { this.lateSettlement(session, attempt, nativeSession); return; }
        try {
          if (pendingError !== null) { this.fail(session, pendingError.code, pendingError.message); return; }
          if (!session.args.stream) {
            // 下载进度可能合并、缺失或是压缩字节数，入 Cookie 和解码之前复核实际正文。
            session.received = response.body?.byteLength ?? 0;
            if (session.received > limit) { this.fail(session, 'RESOURCE_EXHAUSTED', 'Request response exceeds its byte quota.'); return; }
          }
          if (session.args.cookies === 'include') this.cookies.accept(session.currentUrl, response.cookies ?? [], session.args.cookieGeneration ?? -1);
          if (session.args.stream) {
            if (!session.headerPublished) { session.streamStatus = response.statusCode; session.streamHeaders = this.headers(response.headers, session.args.cookies === 'include'); this.publishHeaders(session); }
            const result: RequestStreamResult = { statusCode: response.statusCode, headers: this.headers(response.headers, session.args.cookies === 'include'), transport: { backend: 'harmony-http', protocol: this.rcpProtocol(response.httpVersion) }, receivedBytes: session.received };
            if (this.remove(session)) session.resolve(result); else session.reject(new MizarRequestError('NETWORK_ERROR', 'Stream transport resources could not be released.'));
            return;
          }
          const bytes = response.body ?? new ArrayBuffer(0);
          // 避免每个响应都创建 ICU 解码器并在 N-API 终结回调中释放。每个正文独立解码。
          const body = session.args.binary ? new util.Base64Helper().encodeToStringSync(new Uint8Array(bytes)) :
            (bytes.byteLength === 0 ? '' : buffer.from(bytes).toString('utf8').replace(/^\uFEFF/, ''));
          const headers: Record<string, string> = {};
          for (const key of Object.keys(response.headers)) {
            if (session.args.cookies === 'include' && key.toLowerCase() === 'set-cookie') continue;
            const value = response.headers[key];
            if (value !== undefined) headers[key.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value;
          }
          if (this.redirect(session, response.statusCode, headers, preferHttp3)) return;
          const protocol = this.rcpProtocol(response.httpVersion);
          this.succeed(session, response.statusCode, body, headers, protocol, response.timeInfo);
        } catch (failure) {
          this.fail(session, failure instanceof MizarRequestError ? failure.code : 'NETWORK_ERROR', 'Unable to read request response.');
        }
      }, (error: Error): void => {
        if (this.active(session) && session.attempt === attempt) {
          if (pendingError !== null) { this.fail(session, pendingError.code, pendingError.message); return; }
          const nativeCode = (error as BusinessError).code;
          const code = nativeCode === 1007900028 ? 'TIMEOUT' :
            [1007900063, 1007900027, 1007900100].includes(nativeCode) ? 'RESOURCE_EXHAUSTED' : 'NETWORK_ERROR';
          this.failedAttempt(session, preferHttp3, code, connectTimedOut && !responseStarted);
        } else this.lateSettlement(session, attempt, nativeSession);
      });
    } catch (_) { if (this.active(session) && session.attempt === attempt) this.failedAttempt(session, preferHttp3, 'NETWORK_ERROR'); }
  }

  private failedAttempt(session: RequestSession, preferHttp3: boolean, code: string, connectTimedOut: boolean = false): void {
    if (!this.active(session)) return;
    if (!this.closeAttempt(session)) { this.fail(session, 'NETWORK_ERROR', 'Request transport resources could not be released.', false); return; }
    if ((code === 'NETWORK_ERROR' || (code === 'TIMEOUT' && connectTimedOut)) && !session.args.stream &&
      session.args.replaySafe === true && !session.fallbackUsed && shouldRetryWithSystemStack(session.args.method, preferHttp3)) {
      session.fallbackUsed = true;
      this.start(session, false);
    } else this.fail(session, code, code === 'TIMEOUT' ? 'Request timed out.' :
      code === 'RESOURCE_EXHAUSTED' ? 'Request response exceeds 16 MiB.' : 'Request transport failed.');
  }

  /** Resolve relative Location with the OS URL parser; never move header trust. */
  private redirect(session: RequestSession, status: number, headers: Record<string, string>, preferHttp3: boolean): boolean {
    if (![301, 302, 303, 307, 308].includes(status)) return false;
    const location = headers['location'];
    if (typeof location !== 'string' || location.length === 0) return false;
    if (session.args.cookies === 'include' || session.args.replaySafe !== true || !['GET', 'HEAD'].includes(session.args.method)) {
      this.fail(session, 'NETWORK_ERROR', 'Request redirect requires an explicitly read-only GET or HEAD.'); return true;
    }
    if (session.redirects >= 5) { this.fail(session, 'NETWORK_ERROR', 'Request redirect limit exceeded.'); return true; }
    let destination: url.URL;
    try { destination = url.URL.parseURL(location, session.currentUrl); }
    catch (_) { this.fail(session, 'NETWORK_ERROR', 'Invalid request redirect.'); return true; }
    // URL.origin normalizes scheme, host and effective/default port. It always
    // compares to the first request, never to a previous redirect target.
    if (destination.username.length > 0 || destination.password.length > 0 ||
      destination.origin !== session.originalOrigin || !['http:', 'https:'].includes(destination.protocol)) {
      this.fail(session, 'NETWORK_ERROR', 'Cross-origin request redirect was refused.'); return true;
    }
    destination.hash = '';
    if (destination.href.length > 8192) { this.fail(session, 'NETWORK_ERROR', 'Invalid request redirect.'); return true; }
    if (!this.closeAttempt(session)) { this.fail(session, 'NETWORK_ERROR', 'Request transport resources could not be released.', false); return true; }
    session.currentUrl = destination.href; session.redirects += 1;
    this.start(session, preferHttp3 && !session.fallbackUsed);
    return true;
  }

  private rcpProtocol(value: rcp.HttpVersion | undefined): string | null {
    switch (value) {
      case '1.0': return 'http/1.0';
      case '1.1': return 'http/1.1';
      case '2': return 'h2';
      case '3': return 'h3';
      default: return null;
    }
  }
  private headers(input: rcp.ResponseHeaders, stripCookies: boolean = false): Record<string, string> {
    const headers: Record<string, string> = {};
    for (const key of Object.keys(input)) { if (stripCookies && key.toLowerCase() === 'set-cookie') continue; const value = input[key]; if (value !== undefined) headers[key.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value; }
    return headers;
  }
  private publish(event: RequestStreamEvent): void { try { this.emit?.(event); } catch (_) { /* One consumer cannot retain the native transport. */ } }
  private publishHeaders(session: RequestSession): void {
    if (!this.active(session) || session.headerPublished || session.streamHeaders === null || session.streamStatus < 100 || session.streamStatus > 599) return;
    session.headerPublished = true;
    this.publish({ requestId: session.args.requestId, kind: 'headers', statusCode: session.streamStatus, headers: session.streamHeaders, transport: { backend: 'harmony-http', protocol: null } });
  }
  private succeed(session: RequestSession, status: number, body: string, headers: Record<string, string>, protocol: string | null, timing?: rcp.TimeInfo): void {
    if (!this.active(session)) return;
    if (this.remaining(session) <= 0) { this.fail(session, 'TIMEOUT', 'Request timed out.'); return; }
    if (!Number.isInteger(status) || status < 100 || status > 599) { this.fail(session, 'NETWORK_ERROR', 'Invalid response status.'); return; }
    const result: RequestResult = { statusCode: status, body: body, headers: headers, transport: { backend: 'harmony-http', protocol: protocol } };
    if (session.adaptive && session.fallbackUsed) result.transport.fallbackUsed = true;
    if (session.conservative) result.transport.conservative = true;
    // RCP 各阶段均为从发起到该阶段的累计时间。只报告末次实际连接，不用预算推算。
    if (session.adaptive && timing && Number.isFinite(timing.nameLookupTimeMs) && timing.nameLookupTimeMs >= 0 &&
      Number.isFinite(timing.connectTimeMs) && timing.connectTimeMs > timing.nameLookupTimeMs) {
      result.transport.connectMs = Math.round(timing.connectTimeMs - timing.nameLookupTimeMs);
    }
    if (session.args.binary) result.receivedBytes = session.received;
    if (this.remove(session)) session.resolve(result);
    else session.reject(new MizarRequestError('NETWORK_ERROR', 'Request transport resources could not be released.'));
  }
  private closeAttempt(session: RequestSession): boolean {
    if (session.closing) return false;
    const nativeSession = session.rcpSession; const rcpRequest = session.rcpRequest;
    session.received = 0;
    if (nativeSession !== null) {
      session.closing = true;
      try {
        // cancel is best effort, but a successful public SDK close is the
        // actual retirement receipt (API11 Session.close():void). A failed
        // cancel followed by successful close must not hold/double-count slots.
        if (rcpRequest !== null) { try { nativeSession.cancel(rcpRequest); } catch (_) {} }
        nativeSession.close();
      } catch (_) {
        MizarRequest.quarantined.set(session, this); return false;
      } finally { session.closing = false; }
    }
    // Only retire the exact captured OS transport, never a newer attempt.
    if (session.rcpSession === nativeSession) { session.rcpSession = null; session.rcpRequest = null; }
    MizarRequest.quarantined.delete(session);
    return true;
  }
  private remove(session: RequestSession, close: boolean = true): boolean {
    session.terminal = true;
    if (session.timer !== -1) { clearTimeout(session.timer); session.timer = -1; }
    const closed = close ? this.closeAttempt(session) : false;
    if (closed && this.requests.get(session.args.requestId) === session) this.requests.delete(session.args.requestId);
    return closed;
  }
  private fail(session: RequestSession, code: string, message: string, close: boolean = true): void {
    if (!this.active(session)) return;
    this.remove(session, close); session.reject(new MizarRequestError(code, message));
  }
  private retryCleanup(session: RequestSession): void {
    if (!session.terminal || session.closing) return;
    if (this.closeAttempt(session) && this.requests.get(session.args.requestId) === session) this.requests.delete(session.args.requestId);
  }
  private lateSettlement(session: RequestSession, attempt: number, nativeSession: rcp.Session): void {
    // A canceled fetch may settle after a new request with the same logical id.
    // Its callback can retry only the exact retained old transport, not consult
    // a new map entry or close the current fallback/redirect session.
    if (session.terminal && session.attempt === attempt && session.rcpSession === nativeSession) this.retryCleanup(session);
  }
  private static retryRetained(): void {
    for (const entry of Array.from(MizarRequest.quarantined.entries())) entry[1].retryCleanup(entry[0]);
  }
  dispose(): void {
    this.disposed = true;
    this.cookies.dispose();
    for (const session of Array.from(this.requests.values())) {
      if (session.terminal) this.retryCleanup(session);
      else this.fail(session, 'CANCELLED', 'Runtime disposed.');
    }
  }
}
