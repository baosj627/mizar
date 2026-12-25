'use strict';
const fs = require('node:fs');
const path = require('node:path');
const rust = require('../../../scripts/rust-plugins.mjs');

// The first active plugin prepares all enabled archives for this projection.
// Never reuse an earlier build's files, even if its workspace path is identical.
const prepared = new WeakSet();
function stage(root, writes, id, shortName, arkFile, arkDir = 'module') {
  if (!rust.rustPluginEnabled(root, id, 'harmony')) return false;
  const options = JSON.parse(writes.get('build-profile.json5')).buildOption;
  const abis = options.externalNativeOptions?.abiFilters ||
    ['arm64-v8a', 'x86_64'].filter(abi => !options.nativeLib?.filter?.excludes?.includes(abi + '/**'));
  if (!prepared.has(writes)) {
    rust.buildRustPlugins(root, 'harmony', { abis });
    prepared.add(writes);
  }
  function copy(from, to) {
    const file = path.resolve(root, from);
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 67108864 ||
        fs.realpathSync(file) !== path.resolve(fs.realpathSync(root), from) || writes.has(to)) {
      throw new Error('Invalid Harmony Rust projection input: ' + from);
    }
    writes.set(to, fs.readFileSync(file));
  }
  const crate = 'mizar_' + shortName;
  const lib = 'lib' + crate;
  const base = 'plugins/' + id + '/native/harmony/';
  const dest = 'src/main/cpp/mizar-' + shortName + '/';
  copy(base + arkFile, 'src/main/ets/' + arkDir + '/' + arkFile);
  for (const name of ['CMakeLists.txt', crate + '.cpp', 'types/' + lib + '/oh-package.json5', 'types/' + lib + '/index.d.ts']) {
    copy(base + 'cpp/' + name, dest + name);
  }
  copy('hosts/harmony/hvigor/mizar-rust-work.h', dest + 'mizar-rust-work.h');
  if (shortName === 'decimal' || shortName === 'geo') {
    copy('hosts/harmony/hvigor/mizar-calculation.h', dest + 'mizar-calculation.h');
  }
  copy('plugins/' + id + '/rust/include/' + crate + '.h', dest + crate + '.h');
  for (const abi of abis) {
    copy('.cache/mizar-rust/harmony/' + abi + '/' + lib + '.a', dest + abi + '/' + lib + '.a');
  }
  const deps = JSON.parse(writes.get('oh-package.json5'));
  deps.dependencies[lib + '.so'] = 'file:./' + dest + 'types/' + lib;
  writes.set('oh-package.json5', Buffer.from(JSON.stringify(deps, null, 2) + '\n'));
  return true;
}

function replace(source, before, after) {
  if (source.split(before).length !== 2) throw new Error('Missing or ambiguous Harmony Rust hook: ' + before);
  return source.replace(before, after);
}

function advertise(writes, operation) {
  const file = 'src/main/ets/module/MizarRuntime.ets';
  const marker = '    capabilities.operations = Array.from(new Set<string>(capabilities.operations));';
  const next = "    if (!this.disposed) capabilities.operations.push('" + operation + "');\n";
  writes.set(file, Buffer.from(replace(writes.get(file).toString(), marker, next + marker)));
}

module.exports = { stage, replace, advertise };
