import { parseSync } from '@babel/core';

/** Pool repeated *expression values* in a WeChat CommonJS asset. Its private
 * file-local array never changes public string values/keys, evaluation order,
 * bindings or module paths. Original source (including comments) is spliced,
 * not regenerated. Development and App/H5 do not use this pass.
 */
export function poolWechatStringValues(source, options = {}) {
  // Internal encoding gain only, not a package/safety budget. Default remains
  // compatible with existing users; WeChat production may opt into smaller
  // positive groups while the final actual byte-benefit gate still applies.
  const minimumItemSavingsBytes = options.minimumItemSavingsBytes ?? 32;
  if (!Number.isSafeInteger(minimumItemSavingsBytes) || minimumItemSavingsBytes < 8 || minimumItemSavingsBytes > 32) throw new RangeError('String pooling savings must be 8..32 bytes');
  let ast;
  try { ast = parseSync(source, { babelrc: false, configFile: false, sourceType: 'unambiguous' }); }
  catch { return { source, strings: 0, occurrences: 0, savedBytes: 0, skipped: 'parse' }; }
  const identifiers = new Set(), values = new Map();
  let lexical = false;
  // A quote separates `return"value"`, `throw"value"`, `typeof"value"`,
  // etc. Replacing it with an identifier must retain that lexical boundary.
  // Inspect the original code point, not generated text or keyword names;
  // the reference's trailing `]` already separates the following token.
  const leadingSeparator = start => {
    let offset = start - 1;
    const last = source.charCodeAt(offset);
    if (last >= 0xdc00 && last <= 0xdfff && offset > 0) {
      const previous = source.charCodeAt(offset - 1);
      if (previous >= 0xd800 && previous <= 0xdbff) offset--;
    }
    return offset >= 0 && /[$\p{ID_Continue}\u200c\u200d]/u.test(source.slice(offset, start)) ? ' ' : '';
  };
  function visit(node, parent, field) {
    if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;
    if (node.type === 'Identifier') identifiers.add(node.name);
    if (node.type === 'WithStatement' || (node.type === 'CallExpression' || node.type === 'OptionalCallExpression') && node.callee?.type === 'Identifier' && node.callee.name === 'eval') lexical = true;
    if (node.type === 'StringLiteral') {
      const staticKey = field === 'key' && !parent.computed;
      const staticProperty = field === 'property' && !parent.computed;
      const moduleSource = field === 'source' && /^(?:Import|Export)/.test(parent.type);
      // WeChat also analyses literal CommonJS/require.async paths. Preserve
      // those call arguments even though their runtime string value is equal.
      const callee = parent.callee;
      const moduleCall = field === 'arguments' && (callee?.type === 'Import' || callee?.type === 'Identifier' && /^(?:require|__non_webpack_require__|__webpack_require__)$/.test(callee.name)
        || callee?.type === 'MemberExpression' && (callee.property?.name === 'async' || callee.property?.value === 'async'));
      const importExpression = parent.type === 'ImportExpression' && field === 'source';
      if (!staticKey && !staticProperty && !moduleSource && !moduleCall && !importExpression && Buffer.byteLength(source.slice(node.start, node.end)) >= 8) {
        let item = values.get(node.value);
        if (!item) values.set(node.value, item = { value: node.value, ranges: [], bytes: 0, separatorBytes: 0 });
        const separator = leadingSeparator(node.start);
        item.ranges.push({ start: node.start, end: node.end, separator });
        item.separatorBytes += Buffer.byteLength(separator);
        item.bytes += Buffer.byteLength(source.slice(node.start, node.end));
      }
    }
    for (const [key, child] of Object.entries(node)) {
      if (key === 'loc' || key === 'extra' || key.endsWith('Comments')) continue;
      if (Array.isArray(child)) { for (const entry of child) visit(entry, node, key); }
      else visit(child, node, key);
    }
  }
  visit(ast.program, null, 'program');
  if (lexical) return { source, strings: 0, occurrences: 0, savedBytes: 0, skipped: 'lexical' };
  let sequence = 0, name;
  do { name = `_${(sequence++).toString(36)}`; } while (identifiers.has(name));
  const literal = value => JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const candidates = [...values.values()].filter(item => item.ranges.length >= 2);
  const estimatedGain = item => item.bytes - item.ranges.length * (name.length + 4) - item.separatorBytes - Buffer.byteLength(literal(item.value)) - 1;
  candidates.sort((a, b) => estimatedGain(b) - estimatedGain(a) || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
  const table = [], edits = []; let occurrences = 0;
  for (const item of candidates) {
    const reference = `${name}[${table.length}]`, encoded = literal(item.value);
    if (item.bytes - item.ranges.length * Buffer.byteLength(reference) - item.separatorBytes - Buffer.byteLength(encoded) - 1 < minimumItemSavingsBytes) continue;
    table.push(encoded); occurrences += item.ranges.length;
    for (const range of item.ranges) edits.push({ ...range, replacement: range.separator + reference });
  }
  if (!table.length) return { source, strings: 0, occurrences: 0, savedBytes: 0 };
  const directives = ast.program.directives ?? [];
  // Keep "use strict" in the directive prologue and keep leading licenses in
  // their original position. No IIFE or wrapper changes top-level this/vars.
  const insertion = directives.length ? directives.at(-1).end : ast.program.body[0]?.start ?? 0;
  edits.push({ start: insertion, end: insertion, replacement: `${directives.length ? ';' : ''}var ${name}=[${table.join(',')}];` });
  edits.sort((a, b) => a.start - b.start);
  let cursor = 0, output = '';
  for (const edit of edits) { output += source.slice(cursor, edit.start) + edit.replacement; cursor = edit.end; }
  output += source.slice(cursor);
  const savedBytes = Buffer.byteLength(source) - Buffer.byteLength(output);
  // A pass is optional only when there is no positive *actual* byte benefit.
  if (savedBytes <= 0) return { source, strings: 0, occurrences: 0, savedBytes: 0 };
  return { source: output, strings: table.length, occurrences, savedBytes };
}

export class WechatProductionStringPoolPlugin {
  constructor(options = {}) { this.options = { minimumItemSavingsBytes: options.minimumItemSavingsBytes ?? 32 }; }
  apply(compiler) {
    if (compiler.options.mode !== 'production') return;
    compiler.hooks.thisCompilation.tap('MizarWechatProductionStringPool', compilation => {
      compilation.hooks.processAssets.tap({
        name: 'MizarWechatProductionStringPool',
        stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE_SIZE + 1,
      }, () => {
        const files = []; let savedBytes = 0;
        for (const asset of compilation.getAssets()) {
          if (!asset.name.endsWith('.js') || asset.info.related?.sourceMap || compilation.getAsset(`${asset.name}.map`)) continue;
          let source = String(asset.source.source()), gain = 0, strings = 0, occurrences = 0, passes = 0;
          // A large first table makes later indices longer. Repeating the same
          // guarded pass can profitably encode the remaining groups in a new
          // short private table, without lowering the item/package budgets.
          // New tables initialise before any older table that could use them;
          // names are re-scanned across the complete current asset every time.
          // Four passes bound parsing cost and table depth. The public helper
          // above retains its original single-pass/default-32 contract.
          for (let pass = 0; pass < 4; pass++) {
            const result = poolWechatStringValues(source, this.options);
            if (!(result.savedBytes > 0)) break;
            source = result.source; gain += result.savedBytes; strings += result.strings; occurrences += result.occurrences; passes++;
          }
          if (!gain) continue;
          compilation.updateAsset(asset.name, new compiler.webpack.sources.RawSource(source));
          savedBytes += gain;
          files.push({ name: asset.name, strings, occurrences, savedBytes: gain, passes });
        }
        process.stdout.write(`[Mizar:production-string-pool] ${JSON.stringify({ savedBytes, files })}\n`);
      });
    });
  }
}
