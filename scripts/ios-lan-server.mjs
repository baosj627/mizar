import { createServer as createHTTPServer } from 'node:http';
import { isIP } from 'node:net';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const sessionPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const digestPattern = /^[a-f0-9]{64}$/;
const bundleLimit = 64 * 1024 * 1024;
const error = (message, code) => Object.assign(new Error(message), { code });

/** No DNS lookup: only canonical RFC1918 IPv4 and loopback addresses. */
export function isIOSLANAddress(value) {
  if (value === 'localhost' || value === '::1') return true;
  if (typeof value !== 'string' || isIP(value) !== 4) return false;
  const [first, second] = value.split('.').map(Number);
  return first === 10 || first === 127 || first === 192 && second === 168
    || first === 172 && second >= 16 && second <= 31;
}

function validPort(value, zero = false) {
  return Number.isInteger(value) && value >= (zero ? 0 : 1) && value <= 65535;
}
function validSession(value) { return typeof value === 'string' && sessionPattern.test(value); }
function validDigest(value) { return typeof value === 'string' && digestPattern.test(value); }
function validateIdentity(identity) {
  const keys = ['appId', 'profile', 'environment', 'moduleFingerprint', 'nativeFingerprint'];
  if (!identity || typeof identity !== 'object' || Array.isArray(identity)
      || Object.keys(identity).sort().join(',') !== keys.sort().join(',')
      // This is the framework's storage namespace, not an installation ID.
      || typeof identity.appId !== 'string'
      || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(identity.appId)
      || !['app', 'explorer'].includes(identity.profile)
      || typeof identity.environment !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(identity.environment)
      || !validDigest(identity.moduleFingerprint) || !validDigest(identity.nativeFingerprint)) {
    throw error('Invalid iOS LAN development identity.', 'MIZAR_IOS_LAN_IDENTITY_INVALID');
  }
  return Object.freeze(Object.fromEntries(keys.map(key => [key, identity[key]])));
}

export function iosLANConnectionURL({ host, port, session, token }) {
  if (!isIOSLANAddress(host) || !validPort(port) || !validSession(session) || !validDigest(token)) {
    throw error('Invalid private iOS LAN connection address.', 'MIZAR_IOS_LAN_ADDRESS_INVALID');
  }
  return `http://${host === '::1' ? '[::1]' : host}:${port}/mizar-dev/${session}/${token}`;
}

function privatePeer(address) {
  if (typeof address !== 'string') return false;
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  return isIOSLANAddress(mapped ? mapped[1] : address) && address !== 'localhost';
}
function validRequestHost(value, port) {
  if (typeof value !== 'string' || value.length > 128) return false;
  const match = value.match(/^(localhost|(?:\d{1,3}\.){3}\d{1,3}|\[::1\]):([1-9]\d{0,4})$/);
  return !!match && Number(match[2]) === port && isIOSLANAddress(match[1] === '[::1]' ? '::1' : match[1]);
}
function hasHeader(request, name) {
  return Object.prototype.hasOwnProperty.call(request.headers || {}, name)
    || (request.rawHeaders || []).some((value, index) => index % 2 === 0 && typeof value === 'string' && value.toLowerCase() === name);
}
function hostCount(request) {
  if (!Array.isArray(request.rawHeaders)) return 1;
  return request.rawHeaders.reduce((count, value, index) => count
    + (index % 2 === 0 && typeof value === 'string' && value.toLowerCase() === 'host' ? 1 : 0), 0);
}
function validPacket(packet, session) {
  return packet && packet.session === session && Number.isSafeInteger(packet.sequence)
    && packet.sequence >= 1 && typeof packet.ok === 'boolean';
}

/**
 * A private, token-authenticated snapshot gateway. The injected readBundle must
 * be the shared NativeDevSession's bounded loopback reader, never a user URL.
 * No compiler/static/source/FS/WebSocket endpoint is reachable through it.
 */
export async function startIOSLANServer({ host = '0.0.0.0', port = 4313, identity, session,
  token = randomBytes(32).toString('hex'), readBundle, latest, createServer = createHTTPServer, onClientResponse, allowPortFallback = false } = {}) {
  if (typeof host !== 'string' || !(host === '0.0.0.0' || isIP(host) === 4 && isIOSLANAddress(host))
      || !validPort(port, true) || !validSession(session) || !validDigest(token)
      || typeof readBundle !== 'function' || typeof latest !== 'function' || typeof createServer !== 'function'
      || onClientResponse !== undefined && typeof onClientResponse !== 'function') {
    throw error('Invalid iOS LAN development server options.', 'MIZAR_IOS_LAN_OPTIONS_INVALID');
  }
  const safeIdentity = validateIdentity(identity);
  const secret = Buffer.from(token, 'hex'), prefix = `/mizar-dev/${session}/${token}`;
  let boundPort, snapshot, stopped = false, stopWork, pending, running, highest = 0, attempts = 0, retryable;
  const respond = (response, status, payload, type = 'text/plain; charset=utf-8') => {
    const bytes = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
    response.writeHead(status, { 'content-type': type, 'content-length': bytes.byteLength,
      'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'", connection: 'close' });
    response.end(bytes);
  };
  const forbidden = response => respond(response, 403, 'Access denied.');
  // A successful response proves transport activity, not that Lynx rendered it.
  // Never forward the request, address, digest or capability token to observers.
  const observeResponse = (response, current, kind) => {
    if (!onClientResponse) return;
    let finished = false, abandoned = false;
    response.once('close', () => { if (!finished) abandoned = true; });
    response.once('finish', () => {
      finished = true;
      if (abandoned || stopped || snapshot !== current || !response.writableFinished || response.destroyed || response.statusCode !== 200) return;
      try { onClientResponse(Object.freeze({ kind, revision: current.revision })); }
      catch { /* Optional diagnostics must not break a completed development response. */ }
    });
  };
  const requestHandler = (request, response) => {
    if (stopped || !privatePeer(request.socket?.remoteAddress) || hostCount(request) !== 1
        || !validRequestHost(request.headers?.host, boundPort) || hasHeader(request, 'origin')) return forbidden(response);
    if (request.method !== 'GET') return respond(response, 405, 'Method not allowed.');
    // Parse the raw target, not URL(), which would normalize traversal or escapes.
    const target = request.url;
    if (typeof target !== 'string' || target.length > 512 || /[%?#\\\x00-\x20\x7f-\x9f]/.test(target)) return respond(response, 404, 'Not found.');
    const match = target.match(/^\/mizar-dev\/([a-f0-9-]{36})\/([a-f0-9]{64})\/(manifest\.json|bundle\/([1-9]\d{0,15})\/([a-f0-9]{64})\.lynx\.bundle)$/);
    if (!match || match[1] !== session || !timingSafeEqual(Buffer.from(match[2], 'hex'), secret)) return respond(response, 404, 'Not found.');
    const current = snapshot;
    if (!current) return respond(response, 503, 'Bundle unavailable.');
    if (match[3] === 'manifest.json') {
      observeResponse(response, current, 'manifest');
      return respond(response, 200, current.manifestBytes, 'application/json; charset=utf-8');
    }
    if (!Number.isSafeInteger(Number(match[4])) || Number(match[4]) !== current.revision || match[5] !== current.sha256) return respond(response, 404, 'Not found.');
    observeResponse(response, current, 'bundle');
    return respond(response, 200, current.bytes, 'application/octet-stream');
  };
  const server = createServer({ maxHeaderSize: 16 * 1024 }, requestHandler);
  server.maxHeadersCount = 32;
  server.headersTimeout = 10000; server.requestTimeout = 10000; server.keepAliveTimeout = 1000;
  // These bypass normal request dispatch in Node: do not expose a tunnel or WS.
  server.on('upgrade', (_request, socket) => socket.destroy());
  server.on('connect', (_request, socket) => socket.destroy());
  server.on('clientError', (_error, socket) => socket.destroy());
  // This handler also covers the interval between listen acknowledgement and
  // the async start function's continuation. Errors are never logged verbatim.
  server.on('error', () => {});
  try {
    await new Promise((resolveListen, reject) => {
      let retried = false;
      const failed = cause => {
        if (allowPortFallback && !retried && port !== 0 && cause?.code === 'EADDRINUSE') {
          retried = true; server.once('error', failed); server.listen(0, host); return;
        }
        server.removeListener('listening', ready); reject(error('Could not start the private iOS LAN gateway.', 'MIZAR_IOS_LAN_LISTEN_FAILED'));
      };
      const ready = () => { server.removeListener('error', failed); resolveListen(); };
      server.once('error', failed); server.once('listening', ready);
      try { server.listen(port, host); } catch { failed(); }
    });
    const address = server.address();
    if (!address || typeof address !== 'object' || !validPort(address.port)) throw error('Invalid iOS LAN listener address.', 'MIZAR_IOS_LAN_LISTEN_FAILED');
    boundPort = address.port;
  } catch (cause) {
    try { server.close(); } catch { /* No listener was acquired. */ }
    throw cause;
  }
  const drain = () => {
    if (running || !pending || stopped) return;
    running = (async () => {
      while (pending && !stopped) {
        const job = pending; pending = undefined;
        try {
          let current = latest();
          if (!validPacket(current, session) || !current.ok || current.sequence !== job.packet.sequence) { job.resolve(false); continue; }
          const content = await readBundle();
          if (!(Buffer.isBuffer(content) || content instanceof Uint8Array) || content.byteLength < 1 || content.byteLength > bundleLimit) {
            throw error('Native development Bundle is empty or exceeds 64 MiB.', 'MIZAR_IOS_LAN_BUNDLE_INVALID');
          }
          // Copy before publishing: neither caller nor a later compilation can
          // mutate bytes already used by an in-flight HTTP response.
          const bytes = Buffer.from(content), sha256 = createHash('sha256').update(bytes).digest('hex');
          current = latest();
          if (stopped || !validPacket(current, session) || !current.ok || current.sequence !== job.packet.sequence
              || highest !== job.packet.sequence) { job.resolve(false); continue; }
          const manifest = { schema: 1, platform: 'ios', ...safeIdentity, session,
            revision: job.packet.sequence, sha256, size: bytes.byteLength };
          snapshot = { revision: job.packet.sequence, sha256, bytes, manifestBytes: Buffer.from(JSON.stringify(manifest)) };
          job.resolve(true);
        } catch (cause) {
          // Keep the last good snapshot and never echo an upstream path/URL.
          const invalid = ['MIZAR_IOS_LAN_BUNDLE_INVALID', 'MIZAR_BUNDLE_TOO_LARGE'].includes(cause?.code);
          if (!stopped && !invalid && highest === job.packet.sequence) retryable = job.packet.sequence;
          job.reject(error('Could not publish the native development Bundle.', invalid
            ? 'MIZAR_IOS_LAN_BUNDLE_INVALID' : 'MIZAR_IOS_LAN_BUNDLE_UNAVAILABLE'));
        }
      }
    })().finally(() => { running = undefined; if (!stopped && pending) drain(); });
  };
  const publish = (packet, { retry = false } = {}) => {
    if (stopped || !validPacket(packet, session) || packet.sequence < highest) return Promise.resolve(false);
    if (packet.sequence === highest) {
      // Only a failed upstream read may retry the same compilation, at most
      // three attempts. Never republish successful, invalid or superseded bytes.
      if (!retry || retryable !== packet.sequence || attempts >= 3) return Promise.resolve(false);
    } else { highest = packet.sequence; attempts = 0; }
    retryable = undefined;
    if (pending) { pending.resolve(false); pending = undefined; }
    if (!packet.ok) return Promise.resolve(false);
    attempts++;
    const result = new Promise((resolveJob, reject) => {
      pending = { packet: { session, sequence: packet.sequence, ok: true }, resolve: resolveJob, reject };
    });
    drain(); return result;
  };
  const stop = () => {
    if (stopWork) return stopWork;
    stopped = true;
    if (pending) { pending.resolve(false); pending = undefined; }
    stopWork = (async () => {
      const closed = new Promise(done => { try { server.close(() => done()); } catch { done(); } });
      server.closeAllConnections?.();
      await closed; await running;
      snapshot = undefined; secret.fill(0);
    })();
    return stopWork;
  };
  return { address: host, port: boundPort, prefix, publish, stop,
    readSnapshot: () => stopped || !snapshot ? undefined : Object.freeze({ revision: snapshot.revision, bytes: Buffer.from(snapshot.bytes) }),
    connectionURL: publicHost => iosLANConnectionURL({ host: publicHost ?? host, port: boundPort, session, token }) };
}
