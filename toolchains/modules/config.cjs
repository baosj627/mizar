'use strict';
const { readFileSync, lstatSync } = require('node:fs');
const { resolve } = require('node:path');
const { createHash } = require('node:crypto');
const catalog = require('../../packages/core/modules.json');
const moduleNames = Object.freeze(Object.keys(catalog));
function plain(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value));
}
function resolveModulePlan(configuration) {
  const value = configuration === undefined ? { schema: 1, modules: {} } : configuration;
  if (!plain(value) || value.schema !== 1 || Object.keys(value).some(key => !['schema', 'modules'].includes(key)) || !plain(value.modules)) {
    throw new Error('mizar.modules.json requires schema: 1 and a modules object');
  }
  const enabled = {};
  for (const key of Reflect.ownKeys(value.modules)) {
    const descriptor = Object.getOwnPropertyDescriptor(value.modules, key);
    if (!moduleNames.includes(key) || !descriptor || !('value' in descriptor) || typeof descriptor.value !== 'boolean') {
      throw new Error(`Unknown or non-boolean Mizar module: ${String(key)}`);
    }
  }
  for (const name of moduleNames) enabled[name] = Object.hasOwn(value.modules, name) ? value.modules[name] : true;
  // Schema 1 used nativeTasks to disable SQLite as well. An explicit new leaf
  // takes precedence, so database-only shells are possible without breaking old inputs.
  if (!Object.hasOwn(value.modules, 'database') && Object.hasOwn(value.modules, 'nativeTasks') && value.modules.nativeTasks === false) enabled.database = false;
  const fingerprint = createHash('sha256').update(JSON.stringify({ schema: 1, enabled })).digest('hex');
  return Object.freeze({ schema: 1, enabled: Object.freeze(enabled), enabledModules: Object.freeze(moduleNames.filter(name => enabled[name])), disabledModules: Object.freeze(moduleNames.filter(name => !enabled[name])), fingerprint });
}
function readModulePlan(root, configurationFile) {
  if (configurationFile !== undefined && (typeof configurationFile !== 'string' || !configurationFile.trim() || /[\u0000-\u001f\u007f]/.test(configurationFile))) throw new Error('Mizar module configuration path must name a local file');
  const path = resolve(root, configurationFile === undefined ? 'mizar.modules.json' : configurationFile);
  try {
    const info = lstatSync(path);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 65536 || info.nlink !== 1) throw new Error('mizar.modules.json must be an ordinary local file no larger than 64 KiB');
    return resolveModulePlan(JSON.parse(readFileSync(path, 'utf8')));
  } catch (error) {
    if (error.code === 'ENOENT' && configurationFile === undefined) return resolveModulePlan();
    throw error;
  }
}
module.exports = { catalog, moduleNames, readModulePlan, resolveModulePlan };
