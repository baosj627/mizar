import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const host = 'hosts/android/app/src/main/java/org/mizar/playground/';
const read = name => fs.readFileSync(path.join(root, host, name + '.java'), 'utf8');

test('Android 取消授权不落拒绝记录，设备策略限制及非授权异常不引导设置', () => {
  const device = read('MizarDeviceFragment');
  const dispatch = device.slice(device.indexOf('requestPermissions(list, 711)'), device.indexOf('private void permissionDispatchFailed'));
  assert.doesNotMatch(dispatch, /putBoolean\("permission:"/);
  assert.match(device, /isPermissionRevokedByPolicy/);
  assert.match(device, /"status", "restricted", "scope", "system", "canRequest", false/);
  const callback = device.slice(device.indexOf('@Override public void onRequestPermissionsResult'), device.indexOf('private void choose'));
  assert.match(callback, /grants\.length == 0[\s\S]*?"CANCELLED"[\s\S]*?putBoolean\("permission:"/);
  assert.doesNotMatch(read('MizarAlbumSave') + read('MizarImageProcessor'), /catch\s*\(SecurityException error\)\s*\{[^}]*"PERMISSION_DENIED"/);
});
