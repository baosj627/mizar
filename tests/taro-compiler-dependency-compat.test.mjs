import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, realpath, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const runner = createRequire(require.resolve('@tarojs/webpack5-runner'));

test('Taro 实际小程序链保留 Webpack 5 配置、分包、资源生成器和扩展名映射', () => {
  const { MiniBaseConfig } = runner('./dist/webpack/MiniBaseConfig');
  const { chain } = new MiniBaseConfig(process.cwd(), { mode: 'production' });
  assert.equal(runner('webpack-chain/package.json').name, '@best-shot/webpack-chain');
  const splitChunks = { chunks: 'all', cacheGroups: { vendors: { name: 'vendors' } } };
  const extensionAlias = { '.js': ['.ts', '.js'] };
  const filename = data => 'assets/' + data.filename;
  chain.merge({
    entry: { app: ['./src/main.ts'] },
    experiments: { asyncWebAssembly: true },
    optimization: { splitChunks },
    module: {
      parser: { javascript: { dynamicImportMode: 'lazy' } },
      generator: { asset: { filename: 'assets/[hash][ext]' } },
      rule: { image: { type: 'asset/resource', generator: { filename: 'old', publicPath: '/' } } },
    },
  });
  const image = chain.module.rule('image');
  image.set('generator', { ...image.get('generator'), filename });
  chain.module.rule('owned').type('asset/resource').set('generator', { filename });
  chain.resolve.set('extensionAlias', extensionAlias);
  const config = chain.toConfig();
  assert.deepEqual(config.resolve.extensionAlias, extensionAlias);
  assert.deepEqual(config.module.rules[0].generator, { filename, publicPath: '/' });
  assert.equal(config.module.rules[1].generator.filename, filename);
  assert.equal(config.module.generator.asset.filename, 'assets/[hash][ext]');
  assert.equal(config.module.parser.javascript.dynamicImportMode, 'lazy');
  assert.equal(config.experiments.asyncWebAssembly, true);
  assert.deepEqual(config.optimization.splitChunks, splitChunks);
  assert.equal(config.optimization.minimizer.length, 2);
  runner('webpack').validate(config);
});

test('Taro 配置与插件按白名单通过原 SWC 编译，重注册不叠加，保留装饰器和源码映射', async t => {
  const { createSwcRegister } = require('@tarojs/helper');
  const helper = createRequire(require.resolve('@tarojs/helper'));
  const root = await realpath(await mkdtemp(join(tmpdir(), 'mizar-taro-swc-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  t.after(() => createSwcRegister({ only: [] }));
  const config = join(root, 'config.ts');
  const pluginDir = join(root, 'node_modules', 'fixture-plugin');
  const plugin = join(pluginDir, 'index.js');
  const unrelated = join(root, 'unrelated.js');
  await mkdir(pluginDir, { recursive: true });
  await writeFile(config, 'function decorate(target: any) { target.ready = true; }\n@decorate\nexport default class Settings {}');
  await writeFile(plugin, 'export const target: string = "weapp";');
  await writeFile(unrelated, 'export const broken: boolean = true;');
  createSwcRegister({ only: [file => file === config] });
  assert.equal(require(config).default.ready, true);
  assert.ok(helper('source-map-support').retrieveSourceMap(config)?.map);
  assert.throws(() => require(unrelated), SyntaxError);
  createSwcRegister({ only: [pluginDir] });
  assert.equal(require(plugin).target, 'weapp');
  assert.throws(() => require(unrelated), SyntaxError);
  createSwcRegister({ only: [/unrelated\.js$/] });
  assert.equal(require(unrelated).broken, true);
  delete require.cache[plugin];
  assert.throws(() => require(plugin), SyntaxError);
});
