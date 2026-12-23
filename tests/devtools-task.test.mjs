import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

// Exercise the real entry points without spawning pnpm, reclaiming another
// session, probing devices, taking an output lock or touching build artifacts.
function fixture(t) {
  const root = mkdtempSync(resolve(tmpdir(), 'mizar-devtools-task-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (file, content) => {
    const path = resolve(root, file);
    mkdirSync(dirname(path), { recursive: true });
    if (content === undefined) copyFileSync(new URL('../' + file, import.meta.url), path);
    else writeFileSync(path, content);
  };
  for (const file of ['scripts/devtools-task.mjs', 'scripts/mizar.mjs', 'toolchains/conditional/app-platform.mjs', 'package.json']) put(file);
  put('scripts/tool-process.mjs', `
    import { EventEmitter } from 'node:events';
    export function spawnTool(_, args) {
      console.log(JSON.stringify(args));
      const child = new EventEmitter();
      queueMicrotask(() => { child.emit('exit', 0); child.emit('close', 0); });
      return child;
    }`);
  put('scripts/devtools-control.mjs', 'export const bindIDEControl = () => () => {};');
  put('mizar.config.ts', 'export default {};');
  put('toolchains/conditional/build-context.mjs', `
    export { parseConditionalPlatform } from './app-platform.mjs';
    export function conditionalBuildReceipt() {}
    export function conditionalBuildContext(target, config, env) {
      console.log(JSON.stringify([target, env.MIZAR_APP_PLATFORM ?? null]));
      process.exit(0);
    }`);
  put('scripts/tool-paths.mjs', 'export function toolEnvironment() { return {}; }');
  put('scripts/mini-program-open.mjs', 'export function openMiniProgramProject() {} export const shouldOpenMiniProgram = () => false;');
  for (const [file, names] of Object.entries({
    'scripts/prepare-taro': ['prepareTaro'],
    'scripts/prepare-lynx': ['prepareLynx'],
    'scripts/build-output-lock': ['acquireBuildOutputLock'],
    'scripts/native-dev-recovery': ['reclaimNativeDevelopment'],
    'scripts/watch-config': ['watchApplicationConfig'],
    'scripts/compiler-controller': ['createCompilerController'],
    'scripts/app-dev-server': ['createAppDevelopmentSession', 'selectAppDevelopmentPort'],
    'toolchains/modules/config': ['readModulePlan'],
    'plugins/wildfire-im/build/prepare': ['ensureWildfireEngines'],
  })) put(file + '.mjs', names.map(name => 'export function ' + name + '() { throw Error("unexpected side effect"); }').join('\n'));
  return (entry, args, platform) => spawnSync(process.execPath, ['scripts/' + entry + '.mjs', ...args], {
    cwd: root, encoding: 'utf8', timeout: 5000,
    env: { ...process.env, MIZAR_APP_PLATFORM: platform, MIZAR_TOOLS_PNPM: undefined, NODE_OPTIONS: undefined },
  });
}

function output(result) {
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('缺少平台、无效平台、重复或多余参数直接显示用法，不启动任务', t => {
  const run = fixture(t);
  for (const [entry, prefix] of [['mizar', ['dev', 'app']], ['devtools-task', ['dev:app']]]) {
    for (const args of [[], ['--platform'], ['--platform', 'other'], ['--platform', 'ios', '--platform', 'android'], ['--unknown', 'ios']]) {
      const result = run(entry, [...prefix, ...args]);
      assert.equal(result.status, 2, result.stderr);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /--platform android\|ios\|harmony.*pnpm dev:app --platform android.*MIZAR_APP_PLATFORM/);
      assert.equal(result.stderr.trim().split('\n').length, 1);
    }
  }
});

test('DevTools 转发三端平台，优先命令行并兼容环境变量和脚本分隔符', t => {
  const run = fixture(t);
  for (const os of ['android', 'ios', 'harmony']) {
    const args = ['--platform', os];
    assert.deepEqual(output(run('devtools-task', ['dev:app', ...args], 'invalid')), ['run', 'dev:app', ...args]);
    assert.deepEqual(output(run('mizar', ['dev', 'app', ...args], 'invalid')), ['app', os]);
  }
  assert.deepEqual(output(run('devtools-task', ['dev:app'], 'ios')), ['run', 'dev:app', '--platform', 'ios']);
  assert.deepEqual(output(run('mizar', ['dev', 'app'], 'harmony')), ['app', 'harmony']);
  assert.deepEqual(output(run('devtools-task', ['dev:app', '--', '--platform', 'android'])), ['run', 'dev:app', '--platform', 'android']);
});

test('通用 App 构建、Web 和原生运行任务保留原有参数', t => {
  const run = fixture(t);
  assert.deepEqual(output(run('mizar', ['build', 'app'])), ['app', null]);
  for (const args of [['build:app'], ['dev:h5'], ['dev:mp-weixin'], ['dev:android', '--device', 'demo']]) {
    assert.deepEqual(output(run('devtools-task', args)), ['run', ...args]);
  }
  assert.equal(run('devtools-task', ['dev:h5', '--platform', 'android']).status, 2);
});
