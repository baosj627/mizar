import assert from 'node:assert/strict';
import { readFile, readdir, realpath, access } from 'node:fs/promises';
import { dirname, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getNativeProduct } from './native-identity.mjs';
import { readModulePlan } from '../toolchains/modules/config.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
readModulePlan(root);
const config = JSON.parse(await readFile(resolve(root, 'mizar.workspace.json'), 'utf8'));
const workspace = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
assert.deepEqual(workspace.workspaces, ['packages/*', 'plugins/*']);
assert.equal(config.frontend, 'src');
assert.equal(config.pluginRoot, 'plugins');
const pluginFolders = (await readdir(resolve(root, config.pluginRoot), {withFileTypes:true}))
  .filter(entry => entry.isDirectory() || entry.isSymbolicLink()).map(entry => `${config.pluginRoot}/${entry.name}`);
const localPackages = [...config.packages, ...pluginFolders];
const realRoot = await realpath(root);
for (const folder of [config.frontend, config.pluginRoot, ...localPackages, ...Object.values(config.hosts)]) {
  const directory = await realpath(resolve(root, folder));
  const local = relative(realRoot, directory);
  assert.ok(local && !local.startsWith('..') && !isAbsolute(local), `${folder} must stay inside this project, not link to another checkout`);
  try { await access(resolve(directory, '.git')); throw new Error(`Nested Git repository: ${folder}`); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
const names = new Set();
for (const folder of localPackages) {
  const pkg = JSON.parse(await readFile(resolve(root, folder, 'package.json'), 'utf8'));
  assert.ok(pkg.private === true && pkg.name.startsWith('@mizar/'));
  assert.ok(!names.has(pkg.name)); names.add(pkg.name);
  assert.equal(await realpath(resolve(root, 'node_modules', pkg.name)), await realpath(resolve(root, folder)), `${pkg.name} must resolve to this workspace`);
}
for (const platform of Object.keys(config.hosts)) {
  for (const profile of Object.keys(config.profiles)) {
    getNativeProduct(config, platform, profile);
    assert.ok(workspace.scripts[`native:${platform}:${profile}`]);
  }
}
console.log(`[Mizar] application template: src/, ${localPackages.length} local framework/plugin packages, 3 native projects, 6 product build entries; no external checkout links`);
