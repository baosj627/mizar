import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { implementationPlan, excludeHarmonySources, rustIOSFlags } from '../scripts/rust-plugins.mjs';

const original = 'image-processing';
const registry = {
  sample: {
    mode: 'replacement', module: 'sample', crate: 'sample', iosFlag: 'MIZAR_RUST_SAMPLE',
    nativeSources: { ios: ['Legacy.m'], android: ['hosts/android/app/src/main/java/demo/Legacy.java'],
      harmony: ['src/main/ets/module/Legacy.ets'] }
  }
};
const hosts = { android: ['arm64-v8a', 'armeabi-v7a', 'x86_64', 'x86'], ios: ['iphoneos', 'iphonesimulator'],
  harmony: ['arm64-v8a', 'x86_64'] };

test('replacement removes exactly its implementation units, not the bridge or unrelated modules', () => {
  for (const platform of Object.keys(hosts)) {
    const native = implementationPlan(registry, [], { sample: true }, platform)[0];
    assert.ok(native.native && !native.rust && !native.exclude.length);
    const rust = implementationPlan(registry, ['sample'], { sample: true }, platform)[0];
    assert.ok(!rust.native && rust.rust);
    assert.deepEqual(rust.exclude, registry.sample.nativeSources[platform]);
    assert.deepEqual(implementationPlan(registry, ['sample'], { sample: false }, platform), []);
    if (platform === 'harmony') {
      const writes = new Map([[rust.exclude[0], 'native'], ['Bridge.ets', 'shared']]);
      excludeHarmonySources(writes, rust);
      assert.deepEqual([...writes], [['Bridge.ets', 'shared']]);
      assert.throws(() => excludeHarmonySources(writes, rust), /未找到/);
    }
  }
  const flags = rustIOSFlags(['sample'], registry).join(' ');
  assert.match(flags, /MIZAR_RUST_EXCLUDED=Legacy.m/);
  assert.match(flags, /MIZAR_RUST_SAMPLE=1/);
  assert.match(flags, /libsample\.a/);
  assert.deepEqual(rustIOSFlags([], registry), []);
});

test('unknown modes, duplicate libraries and unsafe or incomplete replacements fail closed', () => {
  const select = overrides => implementationPlan({ sample: { ...registry.sample, ...overrides } }, ['sample'], { sample: true }, 'ios');
  for (const nativeSources of [{}, { ios: [] }, { ios: ['../Old.m'] }, { ios: ['*.m'] }]) {
    assert.throws(() => select({ nativeSources }), /原生实现/);
  }
  assert.throws(() => select({ mode: 'other' }), /插件模式/);
  for (const overrides of [{}, { crate: 'other' }, { crate: 'other', iosFlag: 'MIZAR_RUST_OTHER' }]) {
    assert.throws(() => implementationPlan({ ...registry, other: { ...registry.sample, ...overrides } },
      ['sample', 'other'], { sample: true }, 'ios'), /冲突/);
  }
});

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'mizar 无 Rust-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const base = join(root, 'plugins', original);
  for (const file of ['plugins/' + original, 'plugins/rust-core', 'plugins/file-processing', 'plugins/svga-processing', 'plugins/runtime-policy',
    'plugins/decimal-processing', 'plugins/geo-processing',
    'packages/core/modules.json', 'toolchains/modules/config.mjs',
    'toolchains/modules/config.cjs', 'scripts/build-output-lock.mjs', 'scripts/rust-plugins.mjs',
    'scripts/rust-prebuilt.mjs', 'scripts/rust-toolchain.mjs', 'scripts/rust-paths.mjs']) {
    cpSync(file, join(root, file), { recursive: true, filter: name => !name.endsWith('/target') });
  }
  writeFileSync(join(root, 'mizar.rust.json'), JSON.stringify({ schema: 1, plugins: { [original]: true } }));
  function cli(args, strict = true) {
    const env = { ...process.env, PATH: root, MIZAR_RUST_OFFLINE: '1', MIZAR_RUST_PREBUILT_ONLY: strict ? '1' : '0' };
    delete env.MIZAR_RUST_PLUGINS;
    return spawnSync(process.execPath, ['scripts/rust-plugins.mjs', ...args], { cwd: root, env, encoding: 'utf8' });
  }
  return { root, base, cli, cache: join(root, '.cache/mizar-rust') };
}

test('Hvigor CommonJS projection loads Rust without requiring ES modules or a global Node', t => {
  const { root } = fixture(t);
  for (const file of ['hosts/harmony/entry/src', 'hosts/harmony/entry/build-profile.json5',
    'hosts/harmony/entry/hvigorfile.ts', 'hosts/harmony/entry/oh-package.json5',
    'hosts/harmony/hvigor/mizar-rust-work.h', 'plugins/request/native/harmony', 'plugins/tasks/native/harmony']) {
    cpSync(file, join(root, file), { recursive: true, filter: name => !name.endsWith('rawfile') });
  }
  const project = `
    require.extensions['.mjs'] = () => { throw new Error('Hvigor cannot require ESM'); };
    const { prepareHarmonyModuleProjection } = require('./toolchains/modules/harmony.cjs');
    const receipt = prepareHarmonyModuleProjection(process.argv[1]);
    process.stdout.write(JSON.stringify(receipt.files.filter(file => file.endsWith('.a'))));
  `;
  function run(selection) {
    const env = { ...process.env, PATH: root, MIZAR_RUST_PREBUILT_ONLY: '1', MIZAR_RUST_PLUGINS: selection };
    const result = spawnSync(process.execPath, ['-e', project, root], { env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }
  assert.equal(run('none'), '[]');
  assert.match(run('runtime-policy'), /arm64-v8a\/libmizar_policy\.a/);
  assert.equal(run('none'), '[]');
});

test('all 48 as-shipped artifacts work from a cold offline checkout with empty PATH', t => {
  const { root, cache, cli } = fixture(t);
  const ids = [original, 'svga-processing', 'file-processing', 'runtime-policy', 'decimal-processing', 'geo-processing'];
  writeFileSync(join(root, 'mizar.rust.json'), JSON.stringify({ schema: 1, plugins: Object.fromEntries(ids.map(id => [id,true])) }));
  for (const [platform, list] of Object.entries(hosts)) {
    const plugins = JSON.parse(cli(['plan', platform]).stdout);
    assert.deepEqual(plugins.map(p => p.id), ids);
    assert.ok(plugins.every(p => p.mode === 'enhancement' && p.native && p.rust));
    const run = cli(['build', platform]);
    assert.equal(run.status, 0, run.stderr);
    for (const { id, library } of plugins) for (const key of list) {
      const base = join(root, 'plugins', id);
      const record = JSON.parse(readFileSync(join(base, 'prebuilt', platform, key, 'manifest.json')));
      assert.equal(record.binary, library);
      const binary = join(cache, platform === 'android' ? 'android/jniLibs' : platform, key, library);
      const bytes = readFileSync(binary);
      assert.equal(createHash('sha256').update(bytes).digest('hex'), record.sha256);
      assert.ok(!bytes.includes(Buffer.from('/Users/')) && !bytes.includes(Buffer.from('/Volumes/')));
    }
  }
  assert.equal(existsSync(join(cache, 'toolchain')), false);
  assert.equal(existsSync(join(cache, 'cargo')), false);
  appendFileSync(join(root, 'plugins/rust-core/rust/src/lib.rs'), '\n// changed core\n');
  const stale = cli(['build', 'ios', '--sdk', 'iphoneos']);
  assert.notEqual(stale.status, 0);
  for (const id of ids) assert.ok(stale.stderr.includes(id), stale.stderr);
});

test('stale cache is repaired; damaged prebuild or changed input cannot activate an old binary', t => {
  const { base, cache, cli } = fixture(t);
  const args = ['build', 'ios', '--sdk', 'iphoneos'];
  const entry = join(base, 'prebuilt/ios/iphoneos/libmizar_image.a.gz');
  const staged = join(cache, 'ios/iphoneos/libmizar_image.a');
  const bytes = readFileSync(entry);
  assert.equal(cli(args).status, 0);
  const good = readFileSync(staged);
  writeFileSync(staged, 'old');
  assert.equal(cli(args).status, 0);
  assert.deepEqual(readFileSync(staged), good);
  appendFileSync(entry, 'bad');
  assert.match(cli(args).stderr, /校验失败/);
  writeFileSync(entry, bytes);
  appendFileSync(join(base, 'rust/src/lib.rs'), '\n// changed\n');
  assert.match(cli(args).stderr, /缺少与源码匹配/);
  assert.match(cli(args, false).stderr, /离线模式/);
  assert.equal(existsSync(join(cache, 'toolchain')), false);
});

test('reject symlinked staging and never write outside the checkout', { skip: process.platform === 'win32' }, t => {
  const { root, cache, cli } = fixture(t);
  mkdirSync(cache, { recursive: true });
  symlinkSync(root, join(cache, 'ios'), 'dir');
  assert.match(cli(['build', 'ios', '--sdk', 'iphoneos']).stderr, /普通目录/);
  assert.ok(!existsSync(join(root, 'iphoneos')));
});
