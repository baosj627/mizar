import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { readIOSDevBaseIdentity } from '../scripts/ios-dev-base-identity.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'mizar-ios-base-identity-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const file of ['hosts/ios/Mizar/Host.m', 'hosts/ios/Mizar/Host.h', 'plugins/request/native/ios/Engine.m',
    'plugins/tasks/native/ios/Tasks.h', 'hosts/ios/Podfile', 'hosts/ios/Podfile.lock', 'hosts/ios/MizarLynxImageService.podspec',
    'hosts/ios/Mizar/Info.plist', 'hosts/ios/Mizar/LaunchScreen.storyboard', 'hosts/ios/Mizar/PrivacyInfo.xcprivacy']) {
    await mkdir(dirname(join(root, file)), { recursive: true }); await writeFile(join(root, file), 'fixture\n');
  }
  return root;
}
const options = { appId: 'fixture.app', environment: 'development', nativeConfiguration: { appLinks: { schemes: [] } } };

test('iOS 基座忽略 Android 和 Harmony 专属配置，仍校验 iOS 和共享配置', async t => {
  const root = await fixture(t);
  const fingerprint = async extra => (await readIOSDevBaseIdentity(root, {
    ...options, nativeConfiguration: { ...options.nativeConfiguration, ...extra },
  })).nativeFingerprint;
  const original = await fingerprint({});
  for (const platform of ['android', 'harmony']) {
    for (const javascriptEngine of ['v8', 'primjs']) {
      assert.equal(await fingerprint({ [platform]: { javascriptEngine } }), original);
    }
  }
  const mixed = { android: { javascriptEngine: 'v8' }, harmony: { javascriptEngine: 'primjs' } };
  assert.equal(await fingerprint(mixed), original);
  assert.notEqual(await fingerprint({ ...mixed, ios: { feature: true } }), original);
  assert.notEqual(await fingerprint({ ...mixed, appLinks: { schemes: ['new'] } }), original);
});
