import type { RsbuildPlugin } from '@lynx-js/rspeedy';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';

const eventsPath = '/__mizar_h5_dev__/events';
const development = (target: 'web' | 'lynx', environment: NodeJS.ProcessEnv) => target === 'web' && environment.NODE_ENV === 'development';

/** The application host, rather than Rspeedy's generic Web Preview, owns the
 * Mizar browser runtime. Its URL stays on the compiler's existing server. */
export function injectH5DevelopmentPreview(html: string, target: 'web' | 'lynx', environment: NodeJS.ProcessEnv = process.env): string {
  if (!development(target, environment)) return html;
  if (!/<head(?:\s[^>]*)?>/i.test(html)) throw new TypeError('H5 development host requires a head element');
  if (html.includes('data-mizar-h5-development')) return html;
  return html.replace(/<head(?:\s[^>]*)?>/i, head => `${head}
  <base href="/" data-mizar-h5-development>
  <script data-mizar-h5-development>
    (() => {
      const events = new EventSource(new URL('${eventsPath}', location.origin));
      let revision;
      events.addEventListener('revision', event => {
        try {
          const next = JSON.parse(event.data).revision;
          if (typeof next !== 'string' || next.length > 512) return;
          if (revision === undefined) { revision = next; return; }
          if (revision !== next) { events.close(); location.reload(); }
        } catch { /* A partial connection is retried by EventSource. */ }
      });
      addEventListener('pagehide', event => { if (!event.persisted) events.close(); });
    })();
  </script>`);
}

function navigationTarget(request: IncomingMessage, pathname: string): string {
  const original = request.url || pathname;
  if (request.method !== 'GET' && request.method !== 'HEAD') return original;
  const accept = String(request.headers.accept || '').toLowerCase();
  if (!/(?:^|,)\s*(?:text\/html|application\/xhtml\+xml)(?:\s*;|\s*,|\s*$)/.test(accept)) return original;
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return original; }
  // Never conceal a missing file, including a file-like parent directory, or
  // an API/internal endpoint behind a seemingly successful HTML response.
  if (decoded.split('/').some(part => part.includes('.')) || /^\/(?:api(?:\/|$)|__)/.test(decoded)) return original;
  return '/index.html';
}

export function pluginH5Development(target: 'web' | 'lynx', environment: NodeJS.ProcessEnv = process.env): RsbuildPlugin {
  return {
    name: 'mizar:h5-development',
    apply: (_config, { action }) => development(target, environment) && action === 'dev',
    setup(api) {
      if (!development(target, environment)) return;
      api.modifyRspackConfig(config => {
        // Rsbuild 默认 0ms，同一毫秒内重挂监听时，Watchpack 可能再次上报刚处理的保存。
        // 只在编译前合并文件事件，不合并成功编译后的刷新通知。
        const watch = config.watchOptions ??= {};
        watch.aggregateTimeout = Math.max(watch.aggregateTimeout ?? 0, 10);
        return config;
      });
      api.modifyRsbuildConfig(config => {
        config.dev = { ...config.dev, hmr: false, liveReload: false };
        config.server = {
          ...config.server,
          htmlFallback: false,
          historyApiFallback: {
            htmlAcceptHeaders: ['text/html', 'application/xhtml+xml'],
            rewrites: [{ from: /./, to: ({ request, parsedUrl }) => navigationTarget(request, parsedUrl.pathname || '/') }],
          },
          printUrls: ({ port, protocol }) => [{ label: 'H5', url: `${protocol}://127.0.0.1:${port}/` }],
          open: environment.CI && environment.CI !== '0' && environment.CI !== 'false' || environment.MIZAR_H5_OPEN === '0'
            ? false : { target: 'http://127.0.0.1:<port>/' },
        };
        return config;
      });
      const clients = new Set<ServerResponse>();
      const epoch = randomUUID();
      let sequence = 0;
      let revision: string | undefined;
      let heartbeat: ReturnType<typeof setInterval> | undefined;
      let closed = false;
      const remove = (client: ServerResponse) => { clients.delete(client); };
      const send = (client: ServerResponse, body: string) => {
        try {
          if (!client.write(body)) { remove(client); client.end(); }
        } catch { remove(client); client.destroy(); }
      };
      const packet = () => `id: ${revision}\nevent: revision\ndata: ${JSON.stringify({ revision })}\n\n`;
      const close = () => {
        if (closed) return;
        closed = true;
        if (heartbeat) clearInterval(heartbeat);
        heartbeat = undefined;
        for (const client of clients) client.end();
        clients.clear();
      };
      api.onBeforeStartDevServer(({ server }) => {
        server.middlewares.use((request, response, next) => {
          let pathname;
          try { pathname = new URL(request.url || '/', 'http://localhost').pathname; } catch { next(); return; }
          if (pathname !== eventsPath) { next(); return; }
          if (request.method !== 'GET') { response.writeHead(405, { Allow: 'GET' }); response.end(); return; }
          if (closed || clients.size >= 64) { response.writeHead(503, { 'Retry-After': '2' }); response.end(); return; }
          response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
          response.flushHeaders();
          clients.add(response);
          response.on('close', () => remove(response));
          response.on('error', () => remove(response));
          request.on('aborted', () => { remove(response); response.end(); });
          send(response, revision ? packet() : ': waiting for first successful compilation\n\n');
        });
        heartbeat = setInterval(() => { for (const client of clients) send(client, ': keep-alive\n\n'); }, 15000);
        heartbeat.unref();
      });
      api.onAfterDevCompile(({ stats }) => {
        if (closed || stats.hasErrors()) return;
        // A successful compiler completion is authoritative, including copied
        // browser runtimes/HTML that need not share a chunk's content hash.
        revision = `${epoch}:${++sequence}`;
        for (const client of clients) send(client, packet());
      });
      api.onCloseDevServer(close);
      api.onExit(close);
    },
  };
}
