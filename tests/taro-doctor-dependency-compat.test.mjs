import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);

test('Taro doctor 使用真实 ESLint 检出错误，并兼容预设、旧配置和扁平配置', async t => {
  const cli = createRequire(require.resolve('@tarojs/cli'));
  const doctor = cli('@tarojs/plugin-doctor');
  const cwd = process.cwd();
  const root = await mkdtemp(join(tmpdir(), 'mizar-doctor-'));
  t.after(async () => { process.chdir(cwd); await rm(root, { recursive: true, force: true }); });
  const preset = join(root, 'node_modules', 'eslint-config-taro');
  await mkdir(preset, { recursive: true });
  await mkdir(join(root, 'src'));
  await writeFile(join(preset, 'vue.js'), "module.exports = { rules: { 'no-debugger': 'error' } };");
  process.chdir(root);
  const check = () => doctor.validateEslint({ framework: 'vue', sourceRoot: 'src' }, { green: s => s });
  const source = join(root, 'src', 'sample.js');
  await writeFile(source, 'debugger;');
  const invalid = await check();
  assert.equal(invalid.isValid, false);
  assert.match(JSON.stringify(invalid), /no-debugger/);
  await writeFile(source, 'console.log(42);');
  assert.equal((await check()).isValid, true);
  await writeFile(join(root, '.eslintrc.json'), JSON.stringify({ rules: { 'no-console': 'error' } }));
  assert.match(JSON.stringify(await check()), /no-console/);
  await writeFile(join(root, 'eslint.config.cjs'), 'module.exports = [{rules: {"no-alert": "error"}}];');
  await writeFile(source, 'alert(42);');
  assert.match(JSON.stringify(await check()), /no-alert/);
});

test('小程序预渲染使用的 jsdom 可按 HTML 声明探测编码并解析 DOM', () => {
  const runner = createRequire(require.resolve('@tarojs/webpack5-runner'));
  const { JSDOM } = runner('jsdom');
  const dom = new JSDOM(Buffer.from('<meta charset=gbk><p>\xd6\xd0\xce\xc4</p>', 'latin1'));
  try { assert.equal(dom.window.document.querySelector('p').textContent, '中文'); }
  finally { dom.window.close(); }
});

test('锁文件未重新引入标记为弃用的依赖', async () => {
  const lock = await readFile(new URL('../pnpm-lock.yaml', import.meta.url), 'utf8');
  assert.equal(lock.match(/^    deprecated:.*/m)?.[0], undefined);
});
