import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { lunarDateInfo } from '../packages/core/src/calendar-data.ts';
import { resolveModulePlan } from '../toolchains/modules/config.mjs';
import lunarSnapshotLoader from '../toolchains/taro/lunar-snapshot-loader.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const configURL = new URL('../config/index.ts', import.meta.url);
const dependency = createRequire(configURL);

test('WeChat lunar loader emits a standalone synchronous lookup identical to every supported civil date', async () => {
  const dependencies = new Set();
  const source = lunarSnapshotLoader.call({ addDependency: file => dependencies.add(file) });
  assert.ok(dependencies.has(dependency.resolve('lunar-javascript/lunar.js')), 'watch must track the actual calendar data');
  const { lunarFields } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

  let count = 0;
  for (let time = Date.UTC(1900, 0, 1); time < Date.UTC(2101, 0, 1); time += 86400000) {
    const civil = new Date(time);
    const date = civil.toISOString().slice(0, 10);
    const actual = lunarFields(civil.getUTCFullYear(), civil.getUTCMonth() + 1, civil.getUTCDate());
    assert.deepEqual({ date, ...actual }, lunarDateInfo({ date }), date);
    count++;
  }
  assert.equal(count, 73414);

  // Coincident solar and lunar festivals, a single festival and an empty day.
  for (const date of ['2020-10-01', '2024-02-10', '2024-02-11']) {
    const args = date.split('-').map(Number);
    const result = lunarFields(...args);
    result.festivals.splice(0, result.festivals.length, 'caller-owned');
    assert.deepEqual({ date, ...lunarFields(...args) }, lunarDateInfo({ date }), date);
  }
});

test('only WeChat with lunar enabled replaces the private lookup, not the public validation', async () => {
  // Execute the actual Taro config with the runner's rule chain, without launching a compiler.
  const Chain = createRequire(dependency.resolve('@tarojs/webpack5-runner'))('webpack-chain');
  const code = ts.transpileModule(await readFile(configURL, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const loader = resolve(root, 'toolchains/taro/lunar-snapshot-loader.mjs');
  for (const target of ['mp-weixin', 'mp-alipay']) for (const lunar of [true, false]) {
    const plan = resolveModulePlan({ schema: 1, modules: { lunar } });
    const require = name => {
      if (name === '@tarojs/cli') return { defineConfig: value => value };
      if (name === '../mizar.config') return dependency('../mizar.config.ts');
      if (name.endsWith('/frontend.mjs')) return { frontendModuleConfiguration: () => ({ plan, aliases: {} }) };
      return dependency(name);
    };
    const env = { MIZAR_BUILD_TARGET: target, NODE_ENV: 'production' };
    const exports = {};
    runInNewContext(`(function(require,exports){${code}\n})`, { process: { cwd: () => root, env } })(require, exports);
    const chain = new Chain();
    exports.default.mini.webpackChain(chain);
    const rules = chain.module.toConfig().rules.filter(rule => rule.use?.some(use => use.loader === loader));
    const enabled = target === 'mp-weixin' && lunar;
    assert.equal(rules.length, Number(enabled), `${target} lunar=${lunar}`);
    if (enabled) {
      assert.equal(rules[0].enforce, 'pre');
      assert.ok(rules[0].test.test(resolve(root, 'packages/core/src/lunar-lookup.ts')));
      assert.ok(!rules[0].test.test(resolve(root, 'packages/core/src/calendar-data.ts')));
    }
  }
});
