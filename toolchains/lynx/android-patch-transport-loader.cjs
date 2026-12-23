/* global require, module */
/* eslint-disable @typescript-eslint/no-require-imports -- Rspack build loader. */
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { basename, resolve } = require('node:path');

// vue-lynx 0.5.1: both sides travel in the same template. Never change the
// installed renderer, split a commit or acknowledge it before applyOps.
const hashes = {
  'flush.js': '9748c6835414478a31766a61c986bf654228887afa36d2552ffcdfb3b44a3fed',
  'entry-main.js': 'e6419b8345b4debecf5e262b215d9c7ae38702ca7b3332b6778e896499338a71',
};

function validateInstalled(file, source = readFileSync(file)) {
  const pkg = JSON.parse(readFileSync(resolve(file, '../../../package.json'), 'utf8'));
  if (pkg.name !== 'vue-lynx' || pkg.version !== '0.5.1' ||
      createHash('sha256').update(source).digest('hex') !== hashes[basename(file)]) {
    throw new Error('Unreviewed Android Vue-Lynx patch transport: ' + file);
  }
}

// Keep JSON semantics (undefined, non-finite numbers, toJSON, etc.) in the
// background runtime. PrimJS can read the native array lazily by index; it
// need not allocate a second object graph and parse inline images on the UI.
// Preserve the old wire format for Lynx's reserved bigint marker and strings
// that would not round-trip through native UTF-8.
function encodePatch(ops) {
  const wire = JSON.stringify(ops);
  if (wire.includes('"__lynx_val__":') || /\\u(?:d[89a-f]|0000)/.test(wire)) return wire;
  return JSON.parse(wire);
}

module.exports = function androidPatchTransport(source) {
  validateInstalled(this.resourcePath, source);
  if (basename(this.resourcePath) === 'flush.js') {
    return source.replace('function doFlush()', encodePatch.toString() + '\nfunction doFlush()')
      .replace('data: JSON.stringify(ops)', 'data: encodePatch(ops)');
  }
  return source.replace('const ops = JSON.parse(data);', "const ops = typeof data === 'string' ? JSON.parse(data) : data;");
};
module.exports.validateInstalled = validateInstalled;
