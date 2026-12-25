import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, get } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, mkdir, writeFile, readFile, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { createRsbuild } from '@rsbuild/core';
import { injectH5DevelopmentPreview, pluginH5Development } from '../toolchains/lynx/h5-development.ts';

const env = { NODE_ENV: 'development', CI: '1' };
const endpoint = '/__mizar_h5_dev__/events';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const successful = hash => ({ hasErrors: () => false, hash });

async function actualCopyPatterns(fixtureRoot) {
  const configURL = new URL('../lynx.config.ts', import.meta.url);
  const dependency = createRequire(configURL);
  const projectRoot = fileURLToPath(new URL('../', import.meta.url));
  const source = await readFile(configURL, 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  const require = name => {
    if (name === '@lynx-js/rspeedy') return { defineConfig: value => value };
    // Retain this checkout's actual enabled-resource selection without reading
    // or preparing any fixture/private SDK configuration.
    if (name.endsWith('/frontend.mjs')) return { frontendModuleConfiguration: () => dependency(name).frontendModuleConfiguration(projectRoot) };
    return dependency(name);
  };
  runInNewContext(`(function(require,module,exports){${code}\n})`, { process: { cwd: () => fixtureRoot, env } }, { filename: fileURLToPath(configURL) })(require, module, module.exports);
  return module.exports.default.environments.web.output.copy.filter(resource => ['index.html', 'runtime/web-system.js'].includes(resource.to));
}

function hooksFor(target = 'web', environment = env) {
  const hooks = {};
  const api = Object.fromEntries(['modifyRsbuildConfig', 'modifyRspackConfig', 'onBeforeStartDevServer', 'onAfterDevCompile', 'onCloseDevServer', 'onExit'].map(name => [name, callback => { hooks[name] = callback; }]));
  const plugin = pluginH5Development(target, environment);
  plugin.setup(api);
  return { hooks, plugin };
}

async function waitFor(predicate, message, timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error(message);
    await sleep(15);
  }
}

function connectEvents(t, base, headers = {}) {
  const packets = [];
  let pending = '', response;
  const request = get(base + endpoint, { headers }, incoming => {
    response = incoming;
    incoming.setEncoding('utf8');
    incoming.on('data', chunk => {
      pending += chunk;
      let end;
      while ((end = pending.indexOf('\n\n')) >= 0) {
        const value = pending.slice(0, end); pending = pending.slice(end + 2);
        const data = value.match(/^data: (.*)$/m);
        if (data) packets.push(JSON.parse(data[1]));
      }
    });
  });
  request.on('error', () => {});
  t.after(() => { response?.destroy(); request.destroy(); });
  return { packets, request, response: () => response };
}

test('only H5 dev installs the plugin and production HTML is byte-for-byte untouched', () => {
  const html = '<!doctype html><html><head><title>Mizar</title></head><body></body></html>';
  for (const [target, environment] of [['lynx', env], ['web', { NODE_ENV: 'production' }], ['web', {}]]) {
    const { hooks, plugin } = hooksFor(target, environment);
    assert.deepEqual(hooks, {});
    assert.equal(plugin.apply({}, { action: 'dev' }), false);
    assert.equal(injectH5DevelopmentPreview(html, target, environment), html);
  }
  const { plugin } = hooksFor();
  assert.equal(plugin.apply({}, { action: 'build' }), false);
  assert.equal(plugin.apply({}, { action: 'dev' }), true);
  const injected = injectH5DevelopmentPreview(html, 'web', env);
  assert.match(injected, /<base href="\/" data-mizar-h5-development>/);
  assert.match(injected, /new EventSource/);
  assert.equal(injectH5DevelopmentPreview(injected, 'web', env), injected);
  assert.throws(() => injectH5DevelopmentPreview('<html></html>', 'web', env), /head element/);
});

test('dev config uses one server root, disables broken bundle HMR and preserves unrelated options', () => {
  for (const environment of [env, { NODE_ENV: 'development', MIZAR_H5_OPEN: '0' }]) {
    const { hooks } = hooksFor('web', environment);
    const config = hooks.modifyRsbuildConfig({ dev: { writeToDisk: true }, server: { port: 4311, strictPort: true, proxy: { '/api': 'http://localhost:9000' } } });
    assert.deepEqual(config.dev, { writeToDisk: true, hmr: false, liveReload: false });
    assert.equal(config.server.port, 4311); assert.equal(config.server.strictPort, true);
    assert.deepEqual(config.server.proxy, { '/api': 'http://localhost:9000' });
    assert.equal(config.server.open, false);
    assert.deepEqual(config.server.printUrls({ port: 45678, protocol: 'http' }), [{ label: 'H5', url: 'http://127.0.0.1:45678/' }]);
    assert.equal(config.server.htmlFallback, false);
    const rewrite = config.server.historyApiFallback.rewrites[0].to;
    for (const [url, method, accept, expected] of [
      ['/pages/detail?id=3', 'GET', 'text/html,application/xhtml+xml', '/index.html'],
      ['/pages/detail', 'HEAD', 'application/xhtml+xml', '/index.html'],
      ['/missing.js', 'GET', 'text/html', '/missing.js'],
      ['/folder.v1/child', 'GET', 'text/html', '/folder.v1/child'],
      ['/folder%2Ev1/child', 'GET', 'text/html', '/folder%2Ev1/child'],
      ['/api/detail', 'GET', 'text/html', '/api/detail'],
      ['/__internal/path', 'GET', 'text/html', '/__internal/path'],
      ['/missing-api', 'GET', 'application/json', '/missing-api'],
      ['/missing-api', 'GET', '*/*', '/missing-api'],
      ['/pages/detail', 'POST', 'text/html', '/pages/detail'],
    ]) assert.equal(rewrite({ request: { url, method, headers: { accept } }, parsedUrl: new URL(url, 'http://localhost') }), expected, `${method} ${url} ${accept}`);
  }
  const config = hooksFor('web', { NODE_ENV: 'development' }).hooks.modifyRsbuildConfig({});
  assert.deepEqual(config.server.open, { target: 'http://127.0.0.1:<port>/' });
});

test('H5 开发服务在编译前合并同次保存的文件事件，保留已有的较长窗口和其他监听选项', () => {
  const { hooks } = hooksFor();
  assert.equal(hooks.modifyRspackConfig({}).watchOptions.aggregateTimeout, 10);
  for (const aggregateTimeout of [0, 50]) {
    const watchOptions = { aggregateTimeout, ignored: /node_modules/, poll: 100 };
    const expected = { ...watchOptions, aggregateTimeout: aggregateTimeout || 10 };
    assert.deepEqual(hooks.modifyRspackConfig({ watchOptions }).watchOptions, expected);
  }
});

test('browser client ignores first success, failed/invalid packets and reloads on a later revision or reconnect epoch', () => {
  const html = injectH5DevelopmentPreview('<head></head>', 'web', env);
  const script = html.match(/<script data-mizar-h5-development>([\s\S]*?)<\/script>/)[1];
  let listener, pagehide, closed = 0, reloads = 0;
  class Events {
    constructor(url) { assert.equal(String(url), 'http://127.0.0.1:4311' + endpoint); }
    addEventListener(name, callback) { assert.equal(name, 'revision'); listener = callback; }
    close() { closed++; }
  }
  runInNewContext(script, { EventSource: Events, URL, location: { origin: 'http://127.0.0.1:4311', reload() { reloads++; } }, addEventListener(name, callback) { assert.equal(name, 'pagehide'); pagehide = callback; } });
  const receive = revision => listener({ data: JSON.stringify({ revision }) });
  receive('session:1:a'); assert.equal(reloads, 0, 'A newly opened page does not reload after its initial successful build');
  receive('session:1:a'); listener({ data: 'broken' }); receive(null); assert.equal(reloads, 0);
  // EventSource retains this callback and revision across its own reconnects.
  receive('new-session:1:b'); assert.equal(reloads, 1); assert.equal(closed, 1);
  pagehide({ persisted: true }); assert.equal(closed, 1);
  pagehide({ persisted: false }); assert.equal(closed, 2);
});

test('same-server SSE publishes every successful compilation, reconnects catch up and shutdown closes clients', { timeout: 15000 }, async t => {
  const { hooks } = hooksFor();
  let middleware;
  hooks.onBeforeStartDevServer({ server: { middlewares: { use(value) { middleware = value; } } } });
  const server = createServer((request, response) => middleware(request, response, () => { response.writeHead(404); response.end(); }));
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { hooks.onCloseDevServer(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const first = connectEvents(t, base);
  await waitFor(() => first.response(), 'SSE response was not started');
  assert.equal(first.response().statusCode, 200);
  assert.match(first.response().headers['content-type'], /text\/event-stream/);
  hooks.onAfterDevCompile({ stats: successful('a') });
  await waitFor(() => first.packets.length === 1, 'First success was not delivered');
  hooks.onAfterDevCompile({ stats: { hasErrors: () => true, hash: 'failed' } });
  await sleep(80); assert.equal(first.packets.length, 1, 'Failed compilation sends no revision');
  hooks.onAfterDevCompile({ stats: successful('a') });
  hooks.onAfterDevCompile({ stats: successful(undefined) });
  await waitFor(() => first.packets.length === 3, 'Successful equal-hash/hashless asset compilations must still refresh');
  assert.equal(new Set(first.packets.map(value => value.revision)).size, 3);
  first.response().destroy();
  hooks.onAfterDevCompile({ stats: successful('b') });
  const reconnect = connectEvents(t, base, { 'Last-Event-ID': first.packets[0].revision });
  await waitFor(() => reconnect.packets.length === 1, 'Reconnect did not receive latest revision');
  assert.notEqual(reconnect.packets[0].revision, first.packets[0].revision);
  assert.equal((await fetch(base + endpoint, { method: 'POST' })).status, 405);
  const ended = once(reconnect.response(), 'end'); reconnect.response().resume();
  hooks.onExit(); await ended;
  hooks.onCloseDevServer();
});

test('real Rsbuild dev serves routes and SSE on one port, refreshes only after a valid rebuild and stops cleanly', { timeout: 40000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'mizar-h5-dev-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'src'));
  await mkdir(join(root, 'toolchains/lynx'), { recursive: true });
  await mkdir(join(root, 'packages/adapters/src'), { recursive: true });
  const entry = join(root, 'src/index.js');
  const copied = join(root, 'packages/adapters/src/web-system.mjs');
  const host = join(root, 'toolchains/lynx/index.html');
  const hostHtml = title => `<html><head><title>${title}</title><style>lynx-view { /* MIZAR_WEB_DEFAULT_THEME */ }</style></head><body></body></html>`;
  await writeFile(entry, 'document.body.dataset.fixture = "first";');
  await writeFile(copied, 'export const runtime = "first";');
  await writeFile(host, hostHtml('Mizar H5 fixture'));
  // Execute the real root configuration's final copy projection, including
  // its transforms and absolute-path fix, rather than repeating it in a mock.
  const copies = await actualCopyPatterns(root);
  assert.equal(copies.length, 2);
  assert.equal(copies.find(value => value.to === 'index.html').from, resolve(host));
  assert.equal(copies.find(value => value.to === 'runtime/web-system.js').from, resolve(copied));
  assert.ok(copies.every(value => typeof value.transform === 'function'));
  const compilations = [];
  const rsbuild = await createRsbuild({ cwd: root, rsbuildConfig: {
    logLevel: 'silent',
    source: { entry: { main: entry } },
    output: { distPath: { root: join(root, 'dist') }, cleanDistPath: true, copy: copies },
    html: { title: 'Mizar H5 fixture' },
    performance: { printFileSize: false },
    server: { host: '127.0.0.1', port: 0, strictPort: true },
    plugins: [pluginH5Development('web', env), { name: 'fixture:compile-observer', setup(api) { api.onAfterDevCompile(({ stats }) => { compilations.push({ errors: stats.hasErrors(), hash: stats.hash }); }); } }],
  } });
  const server = await rsbuild.createDevServer();
  let stopped = false;
  t.after(async () => { if (!stopped) await server.close(); });
  await server.listen();
  // Rsbuild reports its configured port (0), while Node owns the actual
  // ephemeral port. Read the listening socket rather than probing port zero.
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  await waitFor(() => compilations.length, 'Initial real compilation did not finish', 15000);
  assert.equal(compilations[0].errors, false);
  const first = connectEvents(t, base);
  await waitFor(() => first.response(), 'Real server did not answer SSE request');
  assert.equal(first.response().statusCode, 200, JSON.stringify(compilations));
  await waitFor(() => first.packets.length === 1, 'Real server did not publish initial successful build: ' + JSON.stringify(compilations));
  const page = await fetch(base + '/pages/detail?id=7', { headers: { accept: 'text/html' } });
  assert.equal(page.status, 200); assert.match(await page.text(), /Mizar H5 fixture/);
  assert.equal((await fetch(base + '/pages/detail', { method: 'HEAD', headers: { accept: 'application/xhtml+xml' } })).status, 200);
  for (const [url, options] of [
    ['/missing.js', { headers: { accept: 'text/html' } }],
    ['/directory.v1/child', { headers: { accept: 'text/html' } }],
    ['/api/missing', { headers: { accept: 'text/html' } }],
    ['/missing-api', { headers: { accept: '*/*' } }],
    ['/pages/detail', { method: 'POST', headers: { accept: 'text/html' } }],
  ]) assert.equal((await fetch(base + url, options)).status, 404, url);
  // A truncated, empty entry is valid JavaScript. Publish each edit atomically so the
  // real watcher never builds that intermediate version and sends a legitimate reload.
  async function edit(file, contents) {
    const next = join(root, 'pending-edit');
    await writeFile(next, contents);
    await rename(next, file);
  }
  await edit(entry, 'const broken = ;');
  await waitFor(() => compilations.some(value => value.errors), 'Invalid source did not trigger a real failed compilation');
  await sleep(80); assert.equal(first.packets.length, 1, 'Compile errors never trigger a page reload');
  await edit(entry, 'document.body.dataset.fixture = "second";');
  await waitFor(() => first.packets.length === 2, 'Valid source change did not send a reload revision');
  assert.notEqual(first.packets[0].revision, first.packets[1].revision);
  await edit(copied, 'export const runtime = "second";');
  await waitFor(() => first.packets.length === 3, 'A copied browser runtime change did not send a reload revision');
  assert.match(await (await fetch(base + '/runtime/web-system.js')).text(), /second/);
  await edit(host, hostHtml('Mizar H5 template changed'));
  await waitFor(() => first.packets.length === 4, 'A transformed HTML-only change did not send a reload revision');
  assert.match(await (await fetch(base + '/')).text(), /Mizar H5 template changed/);
  const ended = once(first.response(), 'end'); first.response().resume();
  await server.close(); stopped = true; await ended;
  assert.deepEqual(compilations.map(value => value.errors), [false, true, false, false, false]);
  assert.equal(first.packets.length, 4);
  assert.equal(new Set(first.packets.map(packet => packet.revision)).size, 4);
  await assert.rejects(fetch(base + '/'));
});
