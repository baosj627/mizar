import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNativePlan } from '../scripts/native-plan.mjs';
import { devtoolsBuildPlan, runDevtoolsBuild } from '../scripts/devtools-build.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const plan = (action, platform, ...extra) => devtoolsBuildPlan([action, '--platform', platform, ...extra]);

test('开发基座与真机 Release 沿用相应产品和签名校验，不安装或上传', () => {
  for (const profile of ['app', 'explorer']) {
    for (const action of ['base', 'release']) {
      const base = action === 'base';
      const ios = plan(action, 'ios', '--profile', profile);
      assert.deepEqual(ios.args, ['scripts/native.mjs', 'build', 'ios', profile, '--configuration', base ? 'debug' : 'release', base ? '--ipa' : '--archive']);
      const native = createNativePlan({ root, profile, platform: 'ios', configuration: ios.configuration, ipa: base, archive: !base });
      assert.equal(native.output, resolve(root, ios.output));
      assert.equal(native.signing, 'configured-ios-signature');
      assert.ok(native.args.includes('generic/platform=iOS') && native.args.includes('iphoneos'));
      assert.equal(native.args.at(-1), base ? 'build' : 'archive');
      assert.ok(native.args.every(arg => !/allowProvisioning|exportArchive|CODE_SIGN_IDENTITY|id=/.test(arg)));
      if (!base) assert.equal(native.source, resolve(native.archivePath, 'Products/Applications', profile === 'app' ? 'Mizar.app' : 'MizarExplorer.app'));
      assert.equal(plan(action, 'harmony', '--profile', profile, '--signed').args.at(-1), '--signed');
      assert.equal(plan(action, 'android').arch, base ? 'universal' : 'split');
      for (const arch of ['arm64', 'arm32', 'split', 'universal']) {
        const apk = plan(action, 'android', '--profile', profile, '--arch', arch);
        assert.equal(apk.args.at(-1), arch === 'universal' ? '--universal' : '--split-arm');
        const android = createNativePlan({ root, profile, platform: 'android', configuration: apk.configuration, splitArm: arch !== 'universal' });
        assert.equal(android.output, resolve(root, apk.output));
        assert.ok(android.args.includes('-PmizarSplitArm=' + (arch !== 'universal')));
      }
    }
  }
  assert.equal(plan('release', 'android', '--signed').args.at(-1), '--signed');
  for (const conflict of [{ platform: 'android' }, { configuration: 'debug' }, { ipa: true }, { device: 'phone' }]) {
    assert.throws(() => createNativePlan({ root, profile: 'app', platform: 'ios', configuration: 'release', archive: true, ...conflict }));
  }
});

test('热更新单端编译环境与三端正式目录，小程序按当前项目脚本判断', () => {
  for (const platform of ['ios', 'harmony', 'android']) {
    assert.deepEqual(plan('hot', platform, '--environment', 'development').args,
      ['scripts/build-release-bundle.mjs', '--platform', platform, '--environment', 'development']);
  }
  assert.deepEqual(plan('hot', 'all').args, ['scripts/build-release-bundle.mjs', '--all']);
  assert.equal(plan('hot', 'all').output, 'dist/release/mizar');
  for (const platform of ['h5', 'mp-weixin', 'mp-alipay']) {
    const args = ['release', '--platform', platform];
    assert.deepEqual(devtoolsBuildPlan(args, { ['build:' + platform]: 'enabled' }).args, ['scripts/mizar.mjs', 'build', platform]);
    assert.throws(() => devtoolsBuildPlan(args, {}));
  }
});

test('拒绝未知、重复、跨端、冲突环境和注入参数，预览不启动任何构建', async () => {
  for (const command of ['hot --platform all --environment development', 'release --platform ios --environment development',
    'base --platform android --environment production', 'release --platform h5 --signed', 'base --platform ios --arch split',
    'hot --platform h5', 'release --platform all', 'base --platform mp-weixin', 'base --platform ios --device some',
    'release --platform h5 --profile explorer', 'hot --platform android --arch arm64', 'hot --platform ios --profile explorer',
    'base --platform android --signed', 'base --platform android --arch arm64;id', 'release --platform ios --platform android',
    'release --platform', 'hot --platform ios --out ../x', 'release --platform ios --__proto__ 1']) {
    assert.throws(() => devtoolsBuildPlan(command.split(' ')), command);
  }
  const result = await runDevtoolsBuild(['base', '--platform', 'ios', '--dry-run'], { spawnChild() { assert.fail(); } });
  assert.equal(result.dryRun, true);
  assert.equal(result.environment, 'development');
  assert.equal(result.output, 'dist/native/app/ios/debug');
});

async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'mizar-build-test-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const logs = [];
  const input = { cwd, log: message => logs.push(message), spawnChild(command, args, options) {
    input.command = command; input.args = args; input.options = options;
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill() {} });
    queueMicrotask(() => {
      child.stderr.emit('data', 'secret-signing-material');
      child.stdout.emit('data', input.stdout || 'secret-log');
      child.emit('close', input.exit ?? 0);
    });
    return child;
  } };
  return { cwd, logs, input };
}

test('仅实际原生构建传递 IDE 签名文件，不回显路径或接受默认调试签名', async t => {
  const { cwd, input, logs } = await fixture(t);
  const key = 'MIZAR_DEVTOOLS_SIGNING_FILE', gradle = 'MIZAR_DEVTOOLS_ANDROID_SIGNING_FILE';
  for (const name of [key, gradle]) {
    const old = process.env[name];
    t.after(() => { if (old === undefined) delete process.env[name]; else process.env[name] = old; });
    delete process.env[name];
  }
  const base = ['base', '--platform', 'android'], signed = [...base, '--ide-signing'];
  await assert.rejects(runDevtoolsBuild(signed, input), /签名/);
  process.env[key] = join(cwd, 'private-test-input');
  process.env[gradle] = 'stale';
  for (const args of [['hot', '--platform', 'all'], ['release', '--platform', 'h5'], [...base, '--dry-run']]) {
    await assert.rejects(runDevtoolsBuild([...args, '--ide-signing'], input), /签名/);
  }
  assert.equal(input.command, undefined);
  const dir = join(cwd, 'dist/native/app/android/debug');
  await mkdir(dir, { recursive: true });
  const info = { platform: 'android', profile: 'app', configuration: 'debug', artifact: 'app-app-debug.apk' };
  const receipt = signing => writeFile(join(dir, 'build-info.json'), JSON.stringify({ ...info, signing }));
  await writeFile(join(dir, info.artifact), 'fixture');
  await receipt('local-debug-key');
  await runDevtoolsBuild(base, input);
  assert.equal(input.options.env[key], undefined);
  assert.equal(input.options.env[gradle], undefined);
  await assert.rejects(runDevtoolsBuild(signed, input), /签名/);
  await receipt('configured-android-signature');
  const result = await runDevtoolsBuild(signed, input);
  assert.equal(input.args.at(-1), '--ide-signing');
  assert.equal(input.options.env[key], process.env[key]);
  assert.equal(input.options.env[gradle], undefined);
  assert.doesNotMatch(JSON.stringify({ logs, result, args: input.args }), /secret|private-test-input|stale/);
});

test('鸿蒙调试基座使用本机 SDK，发行包不覆盖项目版本', async t => {
  const { input } = await fixture(t);
  input.exit = 1;
  for (const action of ['base', 'release']) {
    await assert.rejects(runDevtoolsBuild([action, '--platform', 'harmony'], input));
    assert.equal(input.options.env.MIZAR_HARMONY_DEBUG_SDK, action === 'base' ? 'local' : undefined);
  }
});

test('非交互、不回显签名或业务日志；无产物、失败退出均不报告成功', async t => {
  const { cwd, input, logs } = await fixture(t);
  const args = ['release', '--platform', 'h5', '--environment', 'development'];
  await assert.rejects(runDevtoolsBuild(args, input), /产物/);
  const dist = join(cwd, 'dist/h5');
  await mkdir(dist, { recursive: true });
  await writeFile(join(dist, 'index.html'), 'html');
  await writeFile(join(dist, 'mizar-modules.json'), '{}');
  const result = await runDevtoolsBuild(args, input);
  assert.equal(result.output, 'dist/h5');
  assert.equal(input.command, process.execPath);
  assert.equal(input.options.env.MIZAR_ENVIRONMENT, 'development');
  assert.equal(input.options.env.MIZAR_MINI_OPEN, '0');
  assert.equal(input.options.stdio[0], 'ignore');
  assert.equal(input.options.shell, false);
  input.exit = 1;
  await assert.rejects(runDevtoolsBuild(args, input), error => !error.message.includes('secret'));
  assert.doesNotMatch(JSON.stringify({ logs, result }), /secret/);
});

test('APK 单选沿用双包回执，32 位单选也不能跳过 64 位检查和签名', async t => {
  const { cwd, input } = await fixture(t);
  const args = ['release', '--platform', 'android', '--arch', 'arm32', '--signed'];
  const directory = join(cwd, 'dist/native/app/android/release/arm');
  await mkdir(directory, { recursive: true });
  const info = { platform: 'android', profile: 'app', configuration: 'release', signing: 'configured-android-signature',
    artifacts: ['arm64-v8a', 'armeabi-v7a'].map(abi => ({ abi, artifact: abi + '.apk', strict16KiB: abi === 'arm64-v8a' ? true : null, signers: ['test'] })) };
  for (const item of info.artifacts) await writeFile(join(directory, item.artifact), 'fixture');
  const save = () => writeFile(join(directory, 'build-info.json'), JSON.stringify(info));
  await save();
  const result = await runDevtoolsBuild(args, input);
  assert.match(result.message, /armeabi-v7a\.apk/);
  assert.doesNotMatch(result.message, /arm64/);
  info.artifacts[0].strict16KiB = false;
  await save();
  await assert.rejects(runDevtoolsBuild(args, input), /回执/);
  info.artifacts[0].strict16KiB = true;
  info.signing = 'unsigned';
  await save();
  await assert.rejects(runDevtoolsBuild(args, input), /签名/);
});

test('单端热更新只返回该平台本次内容地址，拒绝旧目录推断或其他路径', async t => {
  const { cwd, input } = await fixture(t);
  const args = ['hot', '--platform', 'ios'];
  const output = 'dist/release/ios/123456abcdef';
  const directory = join(cwd, output);
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'bundle-manifest.json'), JSON.stringify({ environment: 'production', hostVersions: { ios: '1.0.0' } }));
  await writeFile(join(directory, 'release-files.json'), '{}');
  input.stdout = '[Mizar] release: ' + directory + '\n';
  assert.equal((await runDevtoolsBuild(args, input)).output, output);
  input.stdout = '[Mizar] release: ' + join(cwd, 'dist/release/android/123456abcdef');
  await assert.rejects(runDevtoolsBuild(args, input), /回执/);
});
