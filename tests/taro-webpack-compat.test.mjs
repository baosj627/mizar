import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const runner = createRequire(require.resolve('@tarojs/webpack5-runner'));
const webpack = require('webpack');

test('Taro loader、预编译和 runner 使用同一份项目 webpack', () => {
  for (const load of [runner, ...['@tarojs/taro-loader', '@tarojs/webpack5-prebundle']
    .map(name => createRequire(runner.resolve(name + '/package.json')))]) {
    assert.equal(load('webpack'), webpack);
  }
});

test('Taro H5 的旧 https/http2 配置遵循 WDS 5 的 server 结构和协议', () => {
  const DevServer = runner('./dist/utils/devServerV5');
  const compiler = { getInfrastructureLogger: () => ({}) };
  const proxy = [{ context: ['/test'], target: 'http://localhost' }];
  const plain = new DevServer({ https: false, proxy }, compiler);
  assert.equal(plain.options.server.type, 'http');
  assert.equal(DevServer.protocol({ https: false }), 'http');
  assert.deepEqual(plain.options.proxy, proxy);

  const legacy = { https: { cacert: 'ca', cert: 'cert' }, http2: true };
  const secure = new DevServer(legacy, compiler);
  assert.equal(DevServer.protocol(legacy), 'https');
  assert.deepEqual(secure.options.server, { type: 'spdy', options: { ca: 'ca', cert: 'cert' } });
  assert.equal(new DevServer({ https: true }, compiler).options.server.type, 'https');
  const mixed = { ...legacy, server: { type: 'https', options: { ca: 'explicit' } } };
  assert.deepEqual(new DevServer(mixed, compiler).options.server,
    { type: 'https', options: { ca: 'explicit', cert: 'cert' } });
  assert.equal(DevServer.protocol({ https: true, server: 'http' }), 'http');
});

test('WDS 旧中间件回调分别在挂载前后运行，不启动端口或监听编译', () => {
  const DevServer = runner('./dist/utils/devServerV5');
  const order = [];
  const server = new DevServer({
    static: [],
    onBeforeSetupMiddleware: instance => { assert.equal(instance, server); order.push('before'); },
    setupMiddlewares: () => { order.push('setup'); return [() => {}]; },
    onAfterSetupMiddleware: () => order.push('after')
  }, { getInfrastructureLogger: () => ({}) });
  server.app = { use: () => order.push('use') };
  server.setupMiddlewares();
  assert.deepEqual(order, ['before', 'setup', 'use', 'after']);
});

test('Taro 主包与独立分包等待 ESM 模板压缩，关闭选项时保留原文', async () => {
  const MiniPlugin = runner('./dist/plugins/MiniPlugin').default;
  const input = '<view>hello    world<input data-Key="ok"/></view>';
  for (const [templ, collapseWhitespace] of [['.wxml', true], ['.axml', true], ['.wxml', false]]) {
    const config = {
      blended: true, newBlended: true,
      template: { isSupportRecursive: true, buildTemplate: () => input, buildCustomComponentTemplate: () => input },
      fileType: { templ, config: '.json', style: '.css' }, minifyXML: { collapseWhitespace }
    };
    const plugin = new MiniPlugin({ combination: { sourceDir: process.cwd(), config } });
    plugin.independentPackages.set('indie', { pages: [] });
    const main = { assets: {}, getAssets: () => [] };
    const child = { assets: {}, __name: 'indie' };
    await Promise.all([plugin.generateMiniFiles(main, { webpack }), plugin.generateIndependentMiniFiles(child, { webpack })]);
    for (const asset of [main.assets['base' + templ], child.assets['indie/base' + templ], child.assets['indie/custom-wrapper' + templ]]) {
      const result = asset.source();
      if (!collapseWhitespace) assert.equal(result, input);
      else {
        assert.match(result, /hello world/);
        assert.match(result, /<input data-Key="ok"\s*\/>/);
      }
    }
  }
});
