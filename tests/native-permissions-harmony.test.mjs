import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Actual production ArkTS permission broker + explicit public OS ports. No
// device permission prompt, private data read, signing change or HAP claim.
const root = new URL('../', import.meta.url);
const read = path => fs.readFileSync(new URL(path, root), 'utf8');
const source = read('hosts/harmony/entry/src/main/ets/module/MizarPermissions.ets');
const compiled = ts.transpileModule(source.replace(/^import .*;\s*$/gm, ''), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const manifest = JSON.parse(read('hosts/harmony/entry/src/main/module.json5'));
const defaults = manifest.module.requestPermissions.map(value => value.name);
const plain = value => JSON.parse(JSON.stringify(value));
function fixture() {
  const state = { declared: [...defaults], grants: new Set(), checks: [], requests: [], flags: [], enabled: false, notificationRequests: 0, queryFail: null, requestFail: null, notificationFail: null, requestWait: null, notificationWait: null };
  const context = {};
  const manager = {
    checkAccessTokenSync(token, permission) { assert.equal(token, 19); state.checks.push(permission); return state.grants.has(permission) ? 0 : -1; },
    async requestPermissionsFromUser(actual, permissions) { assert.equal(actual, context); state.requests.push([...permissions]); if (state.requestFail) throw state.requestFail; if (state.requestWait) await state.requestWait.promise; return { permissions: [...permissions], authResults: permissions.map(() => 0) }; },
  };
  const notifications = {
    async isNotificationEnabled() { if (state.notificationWait) await state.notificationWait.promise; return state.enabled; },
    async requestEnableNotification(actual) { assert.equal(actual, context); state.notificationRequests++; if (state.notificationFail) throw state.notificationFail; state.enabled = true; },
  };
  const exports = {};
  vm.runInNewContext(compiled, { exports, abilityAccessCtrl: { createAtManager: () => manager, GrantStatus: { PERMISSION_GRANTED: 0 }, PermissionStatus: { DENIED: -1, GRANTED: 0, NOT_DETERMINED: 1, INVALID: 2, RESTRICTED: 3 } }, notificationManager: notifications,
    bundleManager: { BundleFlag: { GET_BUNDLE_INFO_WITH_REQUESTED_PERMISSION: 16, GET_BUNDLE_INFO_WITH_APPLICATION: 1 }, getBundleInfoForSelfSync(flags) { state.flags.push(flags); if (state.queryFail) throw state.queryFail; return { reqPermissionDetails: Array.isArray(state.declared) ? state.declared.map(name => ({ name })) : state.declared, appInfo: { accessTokenId: 19 } }; } },
  });
  const create = () => new exports.MizarPermissions(context), service = create();
  return { service, create, state, manager, notifications, invoke: (action, value = {}) => service.invoke(action, JSON.stringify(value)) };
}

test('Harmony 区分首次请求、系统限制和明确拒绝，不把未授予的令牌一律作为拒绝', async () => {
  for (const name of ['camera', 'microphone', 'speech', 'calendar', 'bluetooth']) {
    const f = fixture(); let status = 1;
    f.manager.getSelfPermissionStatus = () => status;
    assert.equal((await f.invoke('checkPermission', { name })).status, 'prompt');
    f.manager.requestPermissionsFromUser = async () => { status = -1; f.state.requests.push(name); };
    assert.equal((await f.invoke('requestPermission', { name })).status, 'denied');
    status = 3;
    assert.deepEqual(plain(await f.invoke('requestPermission', { name })), { name, status: 'restricted', scope: 'system', canRequest: false });
    assert.deepEqual(f.state.requests, [name]);
  }
});
