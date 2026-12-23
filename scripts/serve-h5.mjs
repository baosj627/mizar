import { createServer, get } from 'node:http';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const directory = fileURLToPath(new URL('../dist/h5/', import.meta.url));
const identityPath = '/__mizar_preview__/identity';
const portInput = process.env.MIZAR_PREVIEW_PORT ?? '4312';
const port = Number(portInput);

async function canonicalPath(path) {
  try { return await realpath(path); }
  catch (error) { if (error.code === 'ENOENT') return resolve(path); throw error; }
}

async function startPreview() {
  try {
    // Identify the served workspace/output, not cwd or bundle contents: another
    // checkout is not reusable, while rebuilding this output keeps its identity.
    const paths = await Promise.all([
      canonicalPath(fileURLToPath(new URL('../', import.meta.url))),
      canonicalPath(directory),
    ]);
    const identity = { service: 'mizar-h5-preview', version: 1,
      fingerprint: createHash('sha256').update(JSON.stringify(paths)).digest('hex') };
    listen(identity);
  } catch (error) {
    console.error(`[Mizar] 无法启动 H5 preview：${error.message}`);
    process.exitCode = 1;
  }
}

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff': 'font/woff', '.woff': 'font/woff', '.wasm': 'application/wasm', '.bundle': 'application/octet-stream', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
function listen(identity) {
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (pathname === identityPath) {
      if (request.method !== 'GET') { response.writeHead(405, { Allow: 'GET' }); response.end(); return; }
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(identity)); return;
    }
    let path = resolve(directory, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!path.startsWith(resolve(directory) + sep)) { response.writeHead(403); response.end(); return; }
    let info;
    try { info = await stat(path); }
    catch (error) {
      // History routes must survive refresh/direct links. Never return HTML for
      // missing JS, images, data requests or non-navigation writes.
      const navigation = (request.method === 'GET' || request.method === 'HEAD')
        && String(request.headers.accept || '').includes('text/html') && !extname(pathname);
      if (error.code !== 'ENOENT' || !navigation) throw error;
      path = resolve(directory, 'index.html');
      info = await stat(path);
    }
    if (!info.isFile()) throw new Error('Not a file');
    response.writeHead(200, { 'Content-Type': mime[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    if (request.method === 'HEAD') { response.end(); return; }
    const stream = createReadStream(path);
    stream.on('error', () => response.destroy());
    response.on('close', () => stream.destroy());
    stream.pipe(response);
  } catch { response.writeHead(404); response.end('Not found'); }
});
server.on('error', error => {
  if (error.code !== 'EADDRINUSE') {
    console.error(`[Mizar] 无法启动 H5 preview（端口 ${port}）：${error.message}`);
    process.exitCode = 1;
    return;
  }
  void probeIdentity(port).then(existing => {
    if (existing?.service === identity.service && existing.version === identity.version
      && existing.fingerprint === identity.fingerprint) {
      console.log(`[Mizar] 同一项目的 H5 preview 已在运行，可复用 http://127.0.0.1:${port}（未启动新服务）。`);
      return;
    }
    console.error(`[Mizar] 无法启动 H5 preview：端口 ${port} 已被其他项目或未知服务占用。请检查对应服务，或显式设置 MIZAR_PREVIEW_PORT；不会终止进程或自动换端口。`);
    process.exitCode = 1;
  }).catch(probeError => {
    console.error(`[Mizar] 无法确认端口 ${port} 上的 H5 preview：${probeError.message}`);
    process.exitCode = 1;
  });
});
server.listen(port, '127.0.0.1', () => console.log(`[Mizar] H5 preview http://127.0.0.1:${port}`));
}

function probeIdentity(port) {
  // Loopback only, no redirects, a small response bound and a total deadline.
  return new Promise(resolveProbe => {
    let settled = false;
    let request;
    const finish = value => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      request?.destroy();
      resolveProbe(value);
    };
    const deadline = setTimeout(() => finish(null), 1200);
    request = get({ hostname: '127.0.0.1', port, path: identityPath, agent: false }, response => {
      if (response.statusCode !== 200 || !/^application\/json(?:;|$)/i.test(response.headers['content-type'] || '')) {
        finish(null); return;
      }
      const chunks = [];
      let size = 0;
      response.on('data', chunk => { size += chunk.length; if (size > 4096) finish(null); else chunks.push(chunk); });
      response.on('error', () => finish(null));
      response.on('end', () => {
        try { finish(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch { finish(null); }
      });
    });
    request.on('error', () => finish(null));
  });
}

if (!/^\d+$/.test(portInput.trim()) || !Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('[Mizar] MIZAR_PREVIEW_PORT 必须是 1–65535 之间的整数端口。');
  process.exitCode = 1;
} else {
  await startPreview();
}
