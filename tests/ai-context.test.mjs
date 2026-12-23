import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { enabledTargets } from '../scripts/ai-context.mjs';

const root = new URL('../', import.meta.url);

function run(...names) {
  // The overview must work before dependency installation, without a fixture copy.
  const flags = names.length ? [] : ['--permission', '--allow-fs-read=scripts/ai-context.mjs', '--allow-fs-read=package.json'];
  const result = spawnSync(process.execPath, [...flags, 'scripts/ai-context.mjs', ...names], {
    cwd: root, encoding: 'utf8', timeout: 15000,
  });
  assert.ifError(result.error);
  assert.notEqual(result.status, null, result.signal);
  return result;
}

test('DevTools platform selection overrides scripts and rejects invalid lists', () => {
  const scripts = { 'dev:h5': 'node scripts/mizar.mjs dev h5' };
  const select = platforms => enabledTargets({
    scripts: { ...scripts, 'dev:mp-weixin': 'node scripts/mizar.mjs dev mp-weixin' },
    mizarDevTools: { schema: 1, platforms },
  });
  assert.deepEqual(enabledTargets({ scripts }), ['h5']);
  assert.deepEqual(select(['mp-weixin']), ['mp-weixin']);
  for (const invalid of [undefined, [], ['h5', 'unknown'], ['app'], 'h5', [42]]) assert.throws(() => select(invalid));
  for (const meta of [null, {}, { schema: 2, platforms: ['h5'] }]) {
    assert.throws(() => enabledTargets({ scripts, mizarDevTools: meta }));
  }
});

test('summary needs no dependencies and lists project targets without exposing the checkout path', () => {
  const { status, stdout, stderr } = run();
  assert.equal(status, 0, stderr);
  const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  for (const target of enabledTargets(pkg)) assert.ok(stdout.includes('pnpm dev:' + target));
  assert.ok(!stdout.includes(fileURLToPath(root)));
});

test('a configuration read failure does not expose local paths', () => {
  const result = spawnSync(process.execPath, ['--permission', '--allow-fs-read=scripts/ai-context.mjs', 'scripts/ai-context.mjs'], {
    cwd: root, encoding: 'utf8', timeout: 15000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /package\.json/);
  assert.ok(!result.stderr.includes(fileURLToPath(root)));
});

test('one lookup resolves direct and inherited methods, both renderers and a composable', () => {
  const { status, stdout, stderr } = run('mz.request', 'mz.getAppState', 'MzScroll', 'usePageNavigation');
  assert.equal(status, 0, stderr);
  assert.match(stdout, /request<[^>]+>\(options: RequestOptions\): Promise<RequestResponse<T>>/);
  assert.match(stdout, /getAppState\(\): Promise<AppStateSnapshot>/);
  for (const path of ['core/src/types.ts', 'core/src/app-state.ts', 'ui/src/primitives/LynxScroll.vue',
    'ui/src/primitives/TaroScroll.vue', 'ui/src/use-page-navigation.ts']) {
    assert.ok(stdout.includes('packages/' + path), 'Missing ' + path);
  }
  assert.ok(!stdout.includes(fileURLToPath(root)));
});

test('unknown methods return a failing exit status', () => {
  const { status, stderr } = run('mz.unknownMethod123');
  assert.notEqual(status, 0);
  assert.match(stderr, /mz\.unknownMethod123/);
});
