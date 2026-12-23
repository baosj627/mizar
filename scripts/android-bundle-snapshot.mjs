import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { ANDROID_BUNDLE_MAX_BYTES, readAndroidDevBundle } from './android-dev-bundle.mjs';

export const ANDROID_SNAPSHOT_ASSET_MAX_BYTES = 32 * 1024 * 1024;
export const ANDROID_SNAPSHOT_MAX_ASSETS = 128;
const sessionPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const staticPattern = /^static\/(?:js|image|font|media)\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.[a-f0-9]{8,64}\.(?:js|png|jpe?g|gif|webp|avif|svg|woff2?|ttf|otf|mp4|mp3)$/;
const zip = promisify(gzip);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const invalid = () => new Error('Invalid Android compilation asset manifest');

/** Only compiler-emitted hashed resources can accompany the main bundle.
 * No arbitrary paths, maps, public directories, SDK configuration or API proxy. */
export function validateAndroidSnapshotAssets(assets) {
  if (!Array.isArray(assets) || !assets.length || assets.length > ANDROID_SNAPSHOT_MAX_ASSETS + 1) throw invalid();
  let total = 0, main = false;
  const names = new Set();
  for (const asset of assets) {
    if (!asset || typeof asset !== 'object' || Object.keys(asset).some(key => !['name', 'bytes', 'sha256'].includes(key))
        || typeof asset.name !== 'string' || asset.name.length > 256 || names.has(asset.name)
        || !(asset.name === 'main.lynx.bundle' || staticPattern.test(asset.name))
        || !Number.isSafeInteger(asset.bytes) || asset.bytes < 1 || !/^[a-f0-9]{64}$/.test(asset.sha256)) throw invalid();
    names.add(asset.name);
    if (asset.name === 'main.lynx.bundle') {
      if (asset.bytes > ANDROID_BUNDLE_MAX_BYTES) throw Object.assign(new Error('开发 Bundle 超过 64 MiB，无法交给 Android 基座。'), { code: 'MIZAR_BUNDLE_TOO_LARGE' });
      main = true;
    } else {
      total += asset.bytes;
      if (total > ANDROID_SNAPSHOT_ASSET_MAX_BYTES) throw invalid();
    }
  }
  if (!main) throw invalid();
  return assets;
}

export async function readAndroidCompilationSnapshot({ origin, packet, signal, isCurrent = () => true }) {
  const url = new URL(origin);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw new Error('Invalid Android compiler origin');
  validateAndroidSnapshotAssets(packet.assets);
  const files = new Map();
  for (const asset of packet.assets) {
    signal?.throwIfAborted();
    if (!isCurrent()) return null;
    const timeout = AbortSignal.timeout(15000);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const response = await fetch(new URL(asset.name, url), { signal: requestSignal, redirect: 'error' });
    const bytes = await readAndroidDevBundle(response, { signal: requestSignal, maxBytes: asset.bytes });
    signal?.throwIfAborted();
    if (!isCurrent()) return null;
    if (!bytes || bytes.length !== asset.bytes || digest(bytes) !== asset.sha256) throw Object.assign(new Error('开发产物已变化，未加载未确认的 Bundle；等待最新编译。'), { code: 'MIZAR_COMPILE_SNAPSHOT_CHANGED' });
    files.set('/' + asset.name, bytes);
  }
  return { sequence: packet.sequence, files };
}

function contentType(path) {
  if (path.endsWith('.js')) return 'application/javascript';
  const type = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', mp3: 'audio/mpeg', mp4: 'video/mp4' }[path.split('.').at(-1)];
  return type || 'application/octet-stream';
}

/** One current snapshot, one serial preparation, at most 8 in-flight bodies.
 * Replacing current never mutates a body already being sent. Stop destroys
 * owned connections; no compiler, filesystem or business URL is reachable. */
export async function createAndroidBundleSnapshotServer({ session, signal, onMainDelivered } = {}) {
  if (!sessionPattern.test(session)) throw new Error('Invalid Android snapshot session');
  signal?.throwIfAborted();
  let current, preparing = false, stopped = false, closing;
  const sockets = new Set(), responses = new Set();
  const server = createServer((request, response) => {
    const reject = status => { response.writeHead(status, { connection: 'close', 'content-length': '0' }); response.end(); };
    if (stopped) return reject(503);
    if (request.method !== 'GET') return reject(405);
    if (request.headers['transfer-encoding'] !== undefined || request.headers['content-length'] !== undefined) return reject(400);
    const raw = request.url;
    const snapshot = current;
    const mainPath = snapshot && `/main.lynx.bundle?mizar_reload=${session}-${snapshot.sequence}`;
    const path = raw === mainPath ? '/main.lynx.bundle' : raw;
    const file = snapshot && (raw === mainPath || typeof raw === 'string' && staticPattern.test(raw.slice(1))) && snapshot.files.get(path);
    if (!file) return reject(404);
    if (responses.size >= 8) return reject(503);
    const useGzip = file.gzip && /(?:^|,)\s*gzip\s*(?:;\s*q=(?!0(?:\.0*)?(?:\s*,|\s*$))[0-9.]+)?\s*(?:,|$)/i.test(request.headers['accept-encoding'] || '');
    const body = useGzip ? file.gzip : file.bytes;
    responses.add(response);
    response.once('close', () => responses.delete(response));
    response.writeHead(200, { 'content-type': contentType(path), 'content-length': body.length,
      'cache-control': 'no-store', 'x-content-type-options': 'nosniff', vary: 'Accept-Encoding',
      ...(useGzip ? { 'content-encoding': 'gzip' } : {}) });
    if (raw === mainPath && onMainDelivered) response.once('finish', () => onMainDelivered(snapshot.sequence));
    response.end(body);
  });
  server.maxConnections = 16;
  server.requestTimeout = 5000; server.headersTimeout = 5000; server.keepAliveTimeout = 1000;
  server.on('connection', socket => { sockets.add(socket); socket.setTimeout(15000, () => socket.destroy()); socket.once('close', () => sockets.delete(socket)); });
  const close = () => {
    if (closing) return closing;
    stopped = true; current = undefined;
    signal?.removeEventListener('abort', onAbort);
    closing = new Promise(done => {
      server.close(() => done());
      for (const socket of sockets) socket.destroy();
    });
    return closing;
  };
  const onAbort = () => { void close(); };
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    await new Promise((done, reject) => {
      const cancelled = () => { clean(); reject(signal.reason); };
      signal?.addEventListener('abort', cancelled, { once: true });
      const clean = () => { signal?.removeEventListener('abort', cancelled); server.removeListener('error', failed); };
      const failed = error => { clean(); reject(error); };
      server.once('error', failed);
      server.listen(0, '127.0.0.1', () => { clean(); done(); });
      if (signal?.aborted) { clean(); cancelled(); }
    });
    signal?.throwIfAborted();
  } catch (error) { await close(); throw error; }
  return {
    port: server.address().port,
    get revision() { return current?.sequence; },
    async publish(snapshot, { isCurrent = () => true } = {}) {
      if (stopped || preparing || !Number.isSafeInteger(snapshot?.sequence) || snapshot.sequence < 1 || snapshot.sequence <= (current?.sequence || 0) || !(snapshot.files instanceof Map)) throw new Error('Invalid Android snapshot publication');
      const assets = [...snapshot.files].map(([name, bytes]) => ({ name: name.slice(1), bytes: bytes.length, sha256: digest(bytes) }));
      validateAndroidSnapshotAssets(assets);
      preparing = true;
      try {
        const files = new Map();
        for (const [path, input] of snapshot.files) {
          signal?.throwIfAborted();
          if (stopped || !isCurrent()) return false;
          const bytes = Buffer.from(input);
          const compressed = path.endsWith('.bundle') || path.endsWith('.js') ? await zip(bytes, { level: 1 }) : null;
          files.set(path, { bytes, gzip: compressed && compressed.length < bytes.length ? compressed : null });
        }
        signal?.throwIfAborted();
        if (stopped || !isCurrent()) return false;
        current = { sequence: snapshot.sequence, files };
        return true;
      } finally { preparing = false; }
    },
    close,
  };
}
