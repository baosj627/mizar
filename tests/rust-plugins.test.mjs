import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { enabledRustPlugins, buildRustPlugins, rustIOSFlags } from '../scripts/rust-plugins.mjs';
import { nativeFingerprint } from '../scripts/devtools-base.mjs';
import harmony from '../plugins/image-processing/native/harmony/project.cjs';

const id = 'image-processing';
function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'mizar-rust-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = plugins => writeFileSync(join(root, 'mizar.rust.json'), JSON.stringify({ schema: 1, plugins }));
  return { root, config };
}

test('absent/disabled Rust is a no-op on all hosts even without toolchains or with stale libraries', t => {
  const { root, config } = setup(t);
  const stale = join(root, '.cache/mizar-rust/ios/iphoneos');
  mkdirSync(stale, { recursive: true });
  const lib = join(stale, 'libmizar_image.a');
  writeFileSync(lib, 'stale');
  const previous = process.env.MIZAR_RUST_PLUGINS;
  delete process.env.MIZAR_RUST_PLUGINS;
  try {
    for (const plugins of [undefined, {}, { [id]: false }]) {
      if (plugins) config(plugins);
      for (const platform of ['android', 'ios', 'harmony']) {
        assert.deepEqual(buildRustPlugins(root, platform), []);
      }
    }
    assert.equal(readFileSync(lib, 'utf8'), 'stale');
    assert.deepEqual(rustIOSFlags([]), []);
    for (const platform of ['android', 'ios', 'harmony']) {
      const result = spawnSync(process.execPath, [resolve('scripts/rust-plugins.mjs'), 'build', platform], {
        env: { ...process.env, PATH: root, MIZAR_RUST_PLUGINS: 'none' }, encoding: 'utf8'
      });
      assert.equal(result.status, 0, result.stderr);
    }
  } finally { if (previous !== undefined) process.env.MIZAR_RUST_PLUGINS = previous; }
});

test('native plugin opt-in never re-enables a removed capability', t => {
  const { root, config } = setup(t);
  config({ [id]: true });
  assert.deepEqual(enabledRustPlugins(root, 'none'), []);
  assert.deepEqual(enabledRustPlugins(root, id + ',' + id), [id]);
  assert.deepEqual(rustIOSFlags([id]), ['MIZAR_RUST_IMAGE=YES']);
  writeFileSync(join(root, 'mizar.modules.json'), JSON.stringify({ schema: 1, modules: { imageProcessing: false } }));
  assert.deepEqual(enabledRustPlugins(root, id), []);
});

test('per-host selection omits disabled builds, projections and unrelated base invalidations', t => {
  const { root, config } = setup(t);
  const previous = process.env.MIZAR_RUST_PLUGINS;
  delete process.env.MIZAR_RUST_PLUGINS;
  t.after(() => { if (previous !== undefined) process.env.MIZAR_RUST_PLUGINS = previous; });
  const selected = platform => enabledRustPlugins(root, undefined, platform);
  config({ [id]: false });
  const off = nativeFingerprint(root, 'harmony');
  config({ [id]: ['android', 'ios'] });
  assert.deepEqual(selected('ios'), [id]);
  assert.deepEqual(selected('android'), [id]);
  assert.deepEqual(selected('harmony'), []);
  assert.equal(off, nativeFingerprint(root, 'harmony'));
  assert.deepEqual(buildRustPlugins(root, 'harmony'), []);
  const writes = new Map();
  harmony.project(root, writes);
  assert.equal(writes.size, 0);
  assert.deepEqual(enabledRustPlugins(root, id, 'harmony'), [id]);
  assert.deepEqual(enabledRustPlugins(root, 'none', 'android'), []);
  config({ [id]: ['harmony'] });
  assert.notEqual(off, nativeFingerprint(root, 'harmony'));
  for (const platform of ['android', 'ios']) assert.deepEqual(buildRustPlugins(root, platform), []);
  config({ [id]: true });
  for (const platform of ['android', 'ios', 'harmony']) assert.deepEqual(selected(platform), [id]);
  for (const invalid of [[], ['h5'], ['constructor'], ['android', 0], [['ios']], null]) {
    config({ [id]: invalid });
    assert.throws(() => selected('android'), /平台列表/);
  }
});

test('shared kernels select independently by platform and never bypass host module trimming', t => {
  const { root, config } = setup(t);
  const previous = process.env.MIZAR_RUST_PLUGINS;
  delete process.env.MIZAR_RUST_PLUGINS;
  t.after(() => { if (previous !== undefined) process.env.MIZAR_RUST_PLUGINS = previous; });
  const svga = 'svga-processing', file = 'file-processing';
  const selected = platform => enabledRustPlugins(root, undefined, platform);
  config({ [id]: ['ios'], [svga]: ['ios', 'harmony'], [file]: ['android', 'harmony'] });
  assert.deepEqual(selected('android'), [file]);
  assert.deepEqual(selected('harmony'), [svga, file]);
  assert.deepEqual(selected('ios'), [id, svga]);
  const flags = rustIOSFlags(selected('ios')).join(' ');
  assert.match(flags, /MIZAR_RUST_SVGA=1/);
  assert.match(flags, /libmizar_svga\.a/);
  assert.doesNotMatch(flags, /libmizar_file|MIZAR_RUST_FILE/);
  const core = join(root, 'plugins/rust-core/rust/src');
  mkdirSync(core, { recursive: true });
  const before = nativeFingerprint(root, 'android');
  writeFileSync(join(core, 'lib.rs'), '// common change');
  assert.notEqual(nativeFingerprint(root, 'android'), before);
  writeFileSync(join(root, 'mizar.modules.json'), JSON.stringify({ schema: 1, modules: { svga: false, nativeTasks: false, database: true } }));
  assert.deepEqual(selected('android'), []);
  assert.deepEqual(selected('harmony'), []);
  assert.deepEqual(selected('ios'), [id]);
  assert.deepEqual(enabledRustPlugins(root, [svga, file].join(','), 'android'), []);
});

test('invalid targets, script paths and malformed options are rejected before invoking tools', t => {
  const { root, config } = setup(t);
  for (const name of ['mp-weixin', 'mp-alipay', 'h5', 'constructor']) assert.throws(() => buildRustPlugins(root, name));
  assert.throws(() => buildRustPlugins(root, 'android', { abis: ['../arm64-v8a'] }));
  assert.throws(() => buildRustPlugins(root, 'ios', { sdk: 'macosx' }));
  assert.throws(() => buildRustPlugins(root, 'harmony', { abis: [] }));
  assert.throws(() => enabledRustPlugins(root, '../../test'));
  assert.throws(() => enabledRustPlugins(root, 'constructor'));
  const prev = process.env.MIZAR_RUST_PLUGINS;
  delete process.env.MIZAR_RUST_PLUGINS;
  try {
    config({ [id]: 'false' });
    assert.throws(() => enabledRustPlugins(root), /布尔值/);
    config({ [id]: true });
    assert.deepEqual(enabledRustPlugins(root), [id]);
    config({ typo: false });
    assert.throws(() => enabledRustPlugins(root), /未知/);
  } finally { if (prev !== undefined) process.env.MIZAR_RUST_PLUGINS = prev; }
});
