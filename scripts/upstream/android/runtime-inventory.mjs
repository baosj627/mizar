import assert from 'node:assert/strict';
import { normalizeAndroidRuntime, V8_PROVIDER, ANDROID_RUNTIME_ASSET, V8_NOTICE_ASSET } from '../../../toolchains/android-runtime/config.mjs';

export function validateAndroidRuntimeReceipt(value) {
  assert.ok(value && typeof value === 'object', 'Missing packaged Android runtime plan');
  const expected = normalizeAndroidRuntime({ javascriptEngine: value.javascriptEngine });
  assert.deepEqual(value, expected, 'Packaged Android runtime plan is invalid');
  return expected;
}
export function runtimeProviders(lock, runtime) {
  const selected = validateAndroidRuntimeReceipt(runtime);
  const v8 = lock.retainedProviders.find(item => item.coordinate === V8_PROVIDER.coordinate);
  assert.equal(v8?.aarSha256, V8_PROVIDER.aarSha256, 'Pinned V8 provider must match runtime selection');
  return lock.retainedProviders.filter(item => item.packaged || selected.javascriptEngine === 'v8' && item === v8);
}
// 分包由构建计划明确指定；不能从 APK 内现有的 .so 反推，以免放过缺失的架构。
export function androidApkAbis(abi) {
  if (abi === undefined) return ['arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64'];
  assert.ok(abi === 'arm64-v8a' || abi === 'armeabi-v7a', 'APK --abi must be arm64-v8a or armeabi-v7a');
  return [abi];
}
export function assertAndroidRuntimePayload(names, runtime, abi) {
  const abis = androidApkAbis(abi);
  const selected = validateAndroidRuntimeReceipt(runtime);
  assert.ok(names.includes('assets/' + ANDROID_RUNTIME_ASSET), 'Missing Android runtime receipt');
  const actual = names.filter(name => name.endsWith('/' + V8_PROVIDER.library)).sort();
  const expected = selected.javascriptEngine === 'v8'
    ? abis.map(target => 'lib/' + target + '/' + V8_PROVIDER.library).sort() : [];
  assert.deepEqual(actual, expected, 'V8 provider must follow the selected engine and exact APK ABI inventory');
  assert.equal(names.includes('assets/' + V8_NOTICE_ASSET), selected.javascriptEngine === 'v8', 'V8 notices must follow its provider');
}
