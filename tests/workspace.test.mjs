import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { createNativePlan, workspaceDirectory } from '../scripts/native-plan.mjs';
import { archiveArtifact } from '../scripts/native-artifact.mjs';
const root = fileURLToPath(new URL('..', import.meta.url));
const environment = { MIZAR_DEVECO_HOME: '/test/DevEco/Contents' };

test('one native project per platform produces both products with distinct identities', async t => {
  const root = await mkdtemp(resolve(tmpdir(), 'mizar-workspace-plan-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const manifest = await readFile(new URL('../mizar.workspace.json', import.meta.url), 'utf8');
  await writeFile(resolve(root, 'mizar.workspace.json'), manifest);
  const { hosts, profiles } = JSON.parse(manifest);
  for (const platform of ['android', 'ios', 'harmony']) {
    assert.equal(hosts[platform], `hosts/${platform}`);
    await mkdir(resolve(root, hosts[platform]), { recursive: true });
    const app = createNativePlan({ root, platform, profile: 'app', environment });
    const explorer = createNativePlan({ root, platform, profile: 'explorer', environment });
    assert.equal(app.cwd, explorer.cwd);
    assert.equal(app.bundleId, profiles.app.bundleId[platform] ?? profiles.app.bundleId);
    assert.equal(explorer.bundleId, profiles.explorer.bundleId[platform] ?? profiles.explorer.bundleId);
    assert.notEqual(app.source, explorer.source);
    assert.match(app.output, /dist\/native\/app/);
    assert.match(explorer.output, /dist\/native\/explorer/);
  }
});
test('native plans select actual flavor/scheme/product without device or release-signing actions', () => {
  for (const profile of ['app', 'explorer']) for (const configuration of ['debug', 'release']) {
    const android = createNativePlan({ root, platform: 'android', profile, configuration, environment });
    assert.ok(android.args.some(value => value.startsWith(':app:assemble')));
    assert.ok(android.args.some(value => value.startsWith(':app:test')));
    const ios = createNativePlan({ root, platform: 'ios', profile, configuration, environment });
    assert.ok(ios.args.includes('CODE_SIGNING_ALLOWED=YES'));
    assert.ok(ios.args.includes('CODE_SIGN_IDENTITY=-'));
    assert.equal(ios.signing, 'simulator-local-adhoc');
    assert.ok(!ios.args.some(value => /DEVELOPMENT_TEAM=|PROVISIONING_PROFILE|CODE_SIGN_ENTITLEMENTS=/.test(value)));
    assert.ok(ios.args.includes('iphonesimulator'));
    const harmony = createNativePlan({ root, platform: 'harmony', profile, configuration, environment });
    assert.ok(harmony.args.includes(`product=${profile}`));
    assert.ok(harmony.args.includes(`module=entry@${profile}`));
    assert.ok(harmony.args.includes(`buildMode=${configuration}`));
    for (const plan of [android, ios, harmony]) assert.ok(!plan.args.some(value => /publish|upload|install|signingConfig/.test(value)));
  }
});
test('untrusted target/profile/configuration cannot become a filesystem or shell argument', () => {
  for (const invalid of ['../app', '$(echo invalid)', '']) {
    assert.throws(() => createNativePlan({ root, platform: invalid, profile: 'app', environment }));
    assert.throws(() => createNativePlan({ root, platform: 'android', profile: invalid, environment }));
    assert.throws(() => createNativePlan({ root, platform: 'android', profile: 'app', configuration: invalid, environment }));
  }
});
test('local package identities and linkage are explicitly one root workspace', async () => {
  const workspace = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(workspace.workspaces, ['packages/*', 'plugins/*']);
  for (const name of ['core', 'adapters', 'vue', 'ui', 'plugin-sdk']) {
    const pkg = JSON.parse(await readFile(new URL(`../packages/${name}/package.json`, import.meta.url), 'utf8'));
    assert.equal(pkg.name, `@mizar/${name}`); assert.equal(pkg.private, true);
  }
  const manifest = JSON.parse(await readFile(new URL('../mizar.workspace.json', import.meta.url), 'utf8'));
  assert.equal(manifest.frontend, 'src');
  assert.equal(manifest.pluginRoot, 'plugins');
});
test('native host paths reject absolute, parent, external symlink and nested repository targets', async () => {
  for (const folder of ['/tmp/external-checkout', '../external-checkout', '.', '']) assert.throws(() => workspaceDirectory(root, folder));
  const fixture = await mkdtemp(resolve(tmpdir(), 'mizar-path-test-'));
  try {
    const project = resolve(fixture, 'project'), external = resolve(fixture, 'external');
    await mkdir(project); await mkdir(external);
    await symlink(external, resolve(project, 'linked'));
    assert.throws(() => workspaceDirectory(project, 'linked'), /external checkout/);
    await mkdir(resolve(project, 'nested/.git'), {recursive:true});
    assert.throws(() => workspaceDirectory(project, 'nested'), /nested Git/);
  } finally { await rm(fixture, {recursive:true, force:true}); }
});
test('native artifact re-archival replaces an app without retaining deleted resources', async () => {
  const fixture = await mkdtemp(resolve(tmpdir(), 'mizar-archive-test-'));
  try {
    const source = resolve(fixture, 'source/Mizar.app'), output = resolve(fixture, 'output');
    await mkdir(source, {recursive:true}); await mkdir(output);
    await writeFile(resolve(source, 'current'), 'v1');
    await writeFile(resolve(source, 'removed'), 'old resource');
    const artifact = await archiveArtifact(source, output, true);
    await rm(resolve(source, 'removed')); await writeFile(resolve(source, 'current'), 'v2');
    await archiveArtifact(source, output, true);
    assert.equal(await readFile(resolve(artifact, 'current'), 'utf8'), 'v2');
    await assert.rejects(readFile(resolve(artifact, 'removed')), {code:'ENOENT'});
    await assert.rejects(archiveArtifact(resolve(fixture, 'missing/Mizar.app'), output, true));
    assert.equal(await readFile(resolve(artifact, 'current'), 'utf8'), 'v2');
  } finally { await rm(fixture, {recursive:true, force:true}); }
});
