import test from 'node:test';
import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);

test('微信紧凑 watch 只打包 Vue 运行时，不把模板编译器引入主包', async t => {
  const env = { NODE_ENV: 'development', MIZAR_ENVIRONMENT: 'development', MIZAR_BUILD_TARGET: 'mp-weixin', TARO_ENV: 'weapp', TARO_PLATFORM: 'mini', MIZAR_MINI_DEBUG: '0' };
  const previous = new Map(Object.keys(env).map(key => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, env);
  const runner = createRequire(require.resolve('@tarojs/webpack5-runner'));
  const { MiniCombination } = runner('./dist/webpack/MiniCombination.js');
  const config = require('@tarojs/helper').requireWithEsbuild(join(root, 'config/index.ts'), {
    cwd: root, customConfig: { packages: 'external' }, customSwcConfig: { module: { type: 'commonjs' } },
  }).default;
  // 按 Taro 实际顺序，先注册并执行已安装插件的开发别名，再应用项目的 Webpack 配置。
  let configureVue;
  require('@tarojs/plugin-framework-vue3').default({
    initialConfig: config, modifyWebpackChain(fn) { configureVue = fn; },
    modifyViteConfig() {}, modifyRunnerOpts() {}, onParseCreateElement() {},
  });
  const combination = new MiniCombination(root, {
    buildAdapter: 'weapp', framework: 'vue3', isWatch: true, mode: 'production',
    compiler: config.compiler, taroComponentsPath: require.resolve('@tarojs/components'),
    logger: { quiet: true }, designWidth: 750, deviceRatio: { 750: 1 },
    modifyWebpackChain(chain, webpack, data) { configureVue({ chain, data }); },
    webpackChain: config.mini.webpackChain,
  });
  await combination.make();
  const chain = combination.chain;
  assert.equal(combination.config.isWatch, true);
  assert.equal(config.defineConstants.__MIZAR_ENVIRONMENT__, '"development"');
  assert.equal(chain.plugins.has('mizar-package-budget'), true);
  assert.equal(chain.resolve.alias.has('vue'), false, '宽匹配会同时改写 Vue 子路径');
  assert.equal(realpathSync(chain.resolve.alias.get('vue$')), require.resolve('vue/dist/vue.runtime.esm-bundler.js'));
});
