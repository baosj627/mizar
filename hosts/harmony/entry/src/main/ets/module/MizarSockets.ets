import { webSocket } from '@kit.NetworkKit';
import { util, url } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import BuildProfile from 'BuildProfile';

interface SocketArgs { socketId: string; url: string; protocols: string[]; headers: Record<string, string>; timeout: number }
interface SendArgs { socketId: string; dataType: string; data: string }
interface CloseArgs { socketId: string; code: number; reason: string }
interface OpenInfo { status?: number }
export interface MizarSocketEvent {
  socketId: string; type: string; protocol?: string; dataType?: string; data?: string;
  code?: number; reason?: string; wasClean?: boolean; errorCode?: string;
}
export class MizarSocketError extends Error {
  code: string;
  constructor(code: string) { super('WebSocket operation could not complete.'); this.code = code; }
}
class SocketSession {
  args: SocketArgs; socket: webSocket.WebSocket; opened: boolean = false; closing: boolean = false;
  terminal: boolean = false; retired: boolean = false; timer: number = -1; closeTimer: number = -1;
  pending: number = 0; bytes: number = 0;
  openReceived: boolean = false; headerReceived: boolean = false; protocol: string = '';
  constructor(args: SocketArgs, socket: webSocket.WebSocket) { this.args = args; this.socket = socket; }
}
const maximumBytes: number = 1024 * 1024;
function bad(): never { throw new MizarSocketError('INVALID_ARGUMENT'); }
function keys(value: Object, allowed: string[]): void { for (const key of Object.keys(value)) if (!allowed.includes(key)) bad(); }
function textBytes(value: string): number {
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c >= 0xD800 && c <= 0xDBFF) { const next = value.charCodeAt(++i); if (!(next >= 0xDC00 && next <= 0xDFFF)) bad(); }
    else if (c >= 0xDC00 && c <= 0xDFFF) bad();
  }
  return new util.TextEncoder().encodeInto(value).byteLength;
}
function binary(value: string): Uint8Array {
  if (value.length > 1398104 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) bad();
  const helper = new util.Base64Helper(); const bytes = helper.decodeSync(value);
  if (bytes.byteLength > maximumBytes || helper.encodeToStringSync(bytes) !== value) bad(); return bytes;
}

/** System NetworkKit transport. No HTTP fallback, certificate override or reconnect. */
export class MizarSockets {
  static readonly operations: string[] = ['socketConnect', 'socketSend', 'socketClose', 'socketDispose'];
  // A failed close is not release evidence. Retain its SDK listeners to retry on
  // late open and fence it across replacement runtimes until an actual close.
  private static retained: Map<SocketSession, MizarSockets> = new Map();
  private sessions: Map<string, SocketSession> = new Map();
  private disposed: boolean = false;
  private publish: (event: MizarSocketEvent) => void;
  constructor(publish: (event: MizarSocketEvent) => void) { this.publish = publish; }

  invoke(action: string, json: string): Promise<Object | null> {
    try {
      // JSON escaping can expand a valid 1 MiB UTF-8 text message sixfold.
      if (typeof json !== 'string' || json.length > 8 * 1024 * 1024) bad();
      const parsed: ESObject = JSON.parse(json);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || typeof parsed.socketId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(parsed.socketId)) bad();
      if (action === 'socketDispose') {
        keys(parsed, ['socketId']); const session = this.sessions.get(parsed.socketId);
        if (session) this.retire(session); return Promise.resolve(null);
      }
      if (this.disposed) throw new MizarSocketError('CANCELLED');
      if (action === 'socketConnect') { this.connect(parsed as SocketArgs); return Promise.resolve(null); }
      const session = this.sessions.get(parsed.socketId);
      if (!session || session.terminal) throw new MizarSocketError('CANCELLED');
      if (action === 'socketSend') return this.send(session, parsed as SendArgs);
      if (action === 'socketClose') return this.close(session, parsed as CloseArgs);
      throw new MizarSocketError('UNSUPPORTED');
    } catch (error) { return Promise.reject(error instanceof MizarSocketError ? error : new MizarSocketError('INVALID_ARGUMENT')); }
  }

  private validate(args: SocketArgs): void {
    keys(args, ['socketId', 'url', 'protocols', 'headers', 'timeout']);
    if (typeof args.url !== 'string' || args.url.length > 8192 || /[\s\\\0]/.test(args.url) || !/^wss?:\/\//.test(args.url) || args.url.includes('#')) bad();
    const parsed = url.URL.parseURL(args.url);
    if (parsed.username.length || parsed.password.length || parsed.hash.length || !parsed.hostname.length) bad();
    if (parsed.protocol !== 'wss:' && !(BuildProfile.DEBUG && parsed.protocol === 'ws:' && /^ws:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?(?:[/?]|$)/.test(args.url) && ['localhost', '127.0.0.1', '[::1]', '::1'].includes(parsed.hostname))) bad();
    if (!Number.isInteger(args.timeout) || args.timeout < 1 || args.timeout > 120000) bad();
    if (!Array.isArray(args.protocols) || args.protocols.length > 8) bad();
    const seen: Set<string> = new Set();
    for (const protocol of args.protocols) {
      if (typeof protocol !== 'string' || protocol.length > 128 || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(protocol) || seen.has(protocol)) bad(); seen.add(protocol);
    }
    if (!args.headers || typeof args.headers !== 'object' || Array.isArray(args.headers)) bad();
    const names = Object.keys(args.headers); if (names.length > 32) bad();
    const lowered: Set<string> = new Set(); let size: number = 0;
    for (const name of names) {
      const value = args.headers[name]; const lower = name.toLowerCase();
      if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) || /^(host|connection|upgrade|content-length|sec-websocket-.*)$/.test(lower) || lowered.has(lower) || typeof value !== 'string' || /[^\x09\x20-\x7e]/.test(value)) bad();
      size += textBytes(name + value); lowered.add(lower);
    }
    if (size > 16384) bad();
  }
  private connect(args: SocketArgs): void {
    this.validate(args);
    if (this.sessions.has(args.socketId)) bad();
    if (this.sessions.size >= 4 || MizarSockets.retained.size >= 4) throw new MizarSocketError('RESOURCE_EXHAUSTED');
    const session = new SocketSession(args, webSocket.createWebSocket()); this.sessions.set(args.socketId, session);
    try {
      session.socket.on('headerReceive', (headers: webSocket.ResponseHeaders): void => {
        if (!this.active(session)) return;
        let selected: string = ''; let seen: boolean = false;
        for (const key of Object.keys(headers)) {
          if (key.toLowerCase() !== 'sec-websocket-protocol') continue;
          const raw = headers[key]; const value = Array.isArray(raw) && raw.length === 1 ? raw[0] : raw;
          if (seen || typeof value !== 'string' || value.length > 128 || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(value) || !args.protocols.includes(value)) { this.fail(session, 'NETWORK_ERROR'); return; }
          seen = true; selected = value;
        }
        session.headerReceived = true; session.protocol = selected; this.open(session);
      });
      session.socket.on('open', (error: BusinessError, value: Object): void => {
        if (session.retired || session.terminal || this.disposed) { this.forceClose(session); return; }
        if (error) { this.fail(session, 'NETWORK_ERROR'); return; }
        const info = value as OpenInfo;
        if (info.status !== 101 || session.openReceived) { this.fail(session, 'NETWORK_ERROR'); return; }
        session.openReceived = true; this.open(session);
      });
      session.socket.on('message', (error: BusinessError, value: string | ArrayBuffer): void => {
        if (!this.active(session) || !session.opened || session.closing) return;
        if (error) { this.fail(session, 'NETWORK_ERROR'); return; }
        try {
          if (typeof value === 'string') {
            if (textBytes(value) > maximumBytes) { this.fail(session, 'RESOURCE_EXHAUSTED', 1009); return; }
            this.emit(session, { socketId: args.socketId, type: 'message', dataType: 'text', data: value });
          } else if (value instanceof ArrayBuffer) {
            if (value.byteLength > maximumBytes) { this.fail(session, 'RESOURCE_EXHAUSTED', 1009); return; }
            this.emit(session, { socketId: args.socketId, type: 'message', dataType: 'base64', data: new util.Base64Helper().encodeToStringSync(new Uint8Array(value)) });
          } else this.fail(session, 'NETWORK_ERROR');
        } catch (_) { this.fail(session, 'NETWORK_ERROR'); }
      });
      session.socket.on('error', (_error: BusinessError): void => { if (this.active(session)) this.fail(session, 'NETWORK_ERROR'); });
      session.socket.on('close', (_error: BusinessError, value: webSocket.CloseResult): void => {
        if (!session.terminal && !session.retired && !this.disposed) {
          const code = Number.isInteger(value?.code) && (value.code >= 1000 && value.code <= 1014 && ![1004, 1005, 1006].includes(value.code) || value.code >= 3000 && value.code <= 4999) ? value.code : 1006;
          let reason: string = '';
          try { if (typeof value?.reason === 'string' && value.reason.length <= 123 && textBytes(value.reason) <= 123) reason = value.reason; } catch (_) { reason = ''; }
          // NetworkKit has only code/reason, and may report the locally requested
          // code. It cannot prove a completed peer handshake; unknown stays false.
          this.emit(session, { socketId: args.socketId, type: 'close', code: code, reason: reason, wasClean: false });
        }
        this.released(session);
      });
      session.timer = setTimeout((): void => this.fail(session, 'TIMEOUT'), args.timeout);
      const options: webSocket.WebSocketRequestOptions = { header: args.headers };
      if (args.protocols.length) options.protocol = args.protocols.join(', ');
      session.socket.connect(args.url, options).then((accepted: boolean): void => {
        // Explicit false means NetworkKit did not create its connection/context;
        // waiting for an impossible close event would exhaust every new owner.
        if (accepted === false) { if (this.active(session)) this.fail(session, 'NETWORK_ERROR'); this.released(session); }
      }, (_error: Error): void => { if (this.active(session)) this.fail(session, 'NETWORK_ERROR'); });
    } catch (_) { this.retire(session); throw new MizarSocketError('NETWORK_ERROR'); }
  }
  private send(session: SocketSession, args: SendArgs): Promise<Object | null> {
    keys(args, ['socketId', 'dataType', 'data']);
    if (!session.opened || session.closing) throw new MizarSocketError('NETWORK_ERROR');
    if (typeof args.data !== 'string' || !['text', 'base64'].includes(args.dataType)) bad();
    const value: string | ArrayBuffer = args.dataType === 'text' ? args.data : binary(args.data).buffer;
    const size = typeof value === 'string' ? textBytes(value) : value.byteLength;
    if (size > maximumBytes) throw new MizarSocketError('RESOURCE_EXHAUSTED');
    if (session.pending >= 16 || session.bytes + size > 4 * maximumBytes) throw new MizarSocketError('RESOURCE_EXHAUSTED');
    session.pending++; session.bytes += size;
    return Promise.resolve().then((): Promise<boolean> => {
      if (!this.active(session) || session.closing) throw new MizarSocketError('CANCELLED'); return session.socket.send(value);
    }).then((sent: boolean): Object | null => {
      if (!sent) throw new MizarSocketError('NETWORK_ERROR');
      if (!this.active(session)) throw new MizarSocketError('CANCELLED'); return null;
    }, (_error: Error): Object | null => { throw new MizarSocketError('NETWORK_ERROR'); }).finally((): void => { session.pending--; session.bytes -= size; });
  }
  private close(session: SocketSession, args: CloseArgs): Promise<Object | null> {
    keys(args, ['socketId', 'code', 'reason']);
    if (!Number.isInteger(args.code) || !(args.code === 1000 || args.code >= 3000 && args.code <= 4999) || typeof args.reason !== 'string' || textBytes(args.reason) > 123) bad();
    // NetworkKit silently replaces out-of-range custom codes with 1000. Do not
    // acknowledge a caller's requested 3xxx/4xxx code as though it was sent.
    if (args.code !== 1000) throw new MizarSocketError('UNSUPPORTED');
    if (session.closing) return Promise.resolve(null);
    session.closing = true;
    session.closeTimer = setTimeout((): void => this.fail(session, 'TIMEOUT'), 5000);
    return session.socket.close({ code: args.code, reason: args.reason }).then((accepted: boolean): Object | null => {
      if (!accepted) { this.fail(session, 'NETWORK_ERROR'); throw new MizarSocketError('NETWORK_ERROR'); } return null;
    }, (_error: Error): Object | null => { this.fail(session, 'NETWORK_ERROR'); throw new MizarSocketError('NETWORK_ERROR'); });
  }
  private active(session: SocketSession): boolean { return !this.disposed && !session.terminal && !session.retired && this.sessions.get(session.args.socketId) === session; }
  private open(session: SocketSession): void {
    if (!this.active(session) || session.opened || session.closing || !session.openReceived || !session.headerReceived) return;
    session.opened = true; clearTimeout(session.timer); session.timer = -1;
    this.emit(session, { socketId: session.args.socketId, type: 'open', protocol: session.protocol });
  }
  private emit(session: SocketSession, event: MizarSocketEvent): void { if (this.active(session)) { try { this.publish(event); } catch (_) { /* A consumer cannot mutate the transport lifecycle. */ } } }
  private fail(session: SocketSession, code: string, closeCode: number = 1006): void {
    if (!this.active(session)) return;
    this.emit(session, { socketId: session.args.socketId, type: 'error', errorCode: code });
    this.emit(session, { socketId: session.args.socketId, type: 'close', code: closeCode, reason: '', wasClean: false });
    this.retire(session);
  }
  private forceClose(session: SocketSession): void {
    try { session.socket.close({ code: 1000, reason: '' }).catch((_error: Error): void => {}); } catch (_) { /* Retain the original port and late-open cleanup. */ }
  }
  private retire(session: SocketSession): void {
    if (session.retired) return; session.retired = true; session.terminal = true;
    clearTimeout(session.timer); clearTimeout(session.closeTimer);
    MizarSockets.retained.set(session, this); this.forceClose(session);
  }
  private released(session: SocketSession): void {
    session.terminal = true; clearTimeout(session.timer); clearTimeout(session.closeTimer);
    MizarSockets.retained.delete(session);
    if (this.sessions.get(session.args.socketId) === session) this.sessions.delete(session.args.socketId);
    try { session.socket.off('headerReceive'); session.socket.off('open'); session.socket.off('message'); session.socket.off('error'); session.socket.off('close'); } catch (_) { /* The terminal generation rejects every remaining callback. */ }
  }
  dispose(): void { if (this.disposed) return; this.disposed = true; for (const session of this.sessions.values()) this.retire(session); }
}
