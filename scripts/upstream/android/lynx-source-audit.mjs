import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { sha256 } from './lynx-elf-audit.mjs';

export function parseRawTokenDump(dump) {
  const pieces = dump.split(/\tLoc=<<stdin>:\d+:\d+>\r?\n/);
  if (pieces.pop() !== '') throw new Error('Unexpected raw lexer tail');
  const tokens = [];
  for (const record of pieces) {
    const match = record.match(/^([a-z_]+) '([\s\S]*)'\t([\s\S]*)$/);
    if (!match) throw new Error('Unexpected raw token record');
    const [, kind, spelling] = match;
    if (kind === 'comment') continue;
    if (kind === 'unknown') {
      if (spelling.replace(/\\\r?\n/g, '').trim() !== '') throw new Error('Non-whitespace unknown raw token');
      continue;
    }
    tokens.push([kind, "'" + spelling + "'"]);
  }
  return tokens;
}
export function rawTokens(text, clang) {
  const result = spawnSync(clang, ['-x', 'c++', '-fsyntax-only', '-Xclang', '-dump-raw-tokens', '-'], { input: text, encoding: 'utf8', maxBuffer: 24 * 1024 * 1024 });
  if (result.error || result.status !== 0 || result.stdout) throw new Error('Raw lexer failed');
  return parseRawTokenDump(result.stderr);
}
const preprocessorLines = text => text.replace(/\\\r?\n/g, '').split(/\r?\n/).filter(line => /^\s*#/.test(line));
export function generatedTokenComparison(original, generated, { clang, lex = text => rawTokens(text, clang) } = {}) {
  if (/\b__(LINE|FILE|COUNTER)__\b/.test(original + '\n' + generated)) throw new Error('Source-location macro requires review');
  const before = lex(original), after = lex(generated);
  if (JSON.stringify(before) !== JSON.stringify(after) || JSON.stringify(preprocessorLines(original)) !== JSON.stringify(preprocessorLines(generated))) throw new Error('Generated code token/preprocessor change');
  return { tokenCount: before.length, tokenSha256: crypto.createHash('sha256').update(JSON.stringify(before)).digest('hex') };
}

// Only these three official generated files have been independently reviewed
// for formatting-only differences and absence of whitespace-sensitive macros.
// This is deliberately not a generic claim that any C++ raw-token equality is
// semantic equivalence. All other tracked modifications require an exact hash.
const lynxPatched = {
  'core/renderer/template_assembler.cc': '2decdb56dfe86c68908094937351e4415577b043253fc982da0e090a78fb8162',
  '.habitat': '5a196706c756963aa4571034499ccb7f93156f6a935c988eceef17efd850c50e',
  'platform/android/BUILD.gn': '912d380f77f1335e926eef4251bc1e718df04f05901699d3b5f842b8c1bc1811',
  'core/runtime/js/jsi/v8/BUILD.gn': '49a4b1599802d9bee734345965997483d086ab7797cf64dcf5207ca7f2a1a922'
};
const generated = new Set(['core/renderer/css/parser/enum_handler.cc', 'core/template_bundle/template_codec/binary_decoder/lynx_config_decoder.h', 'core/template_bundle/template_codec/compile_options.h']);
// Index and AAR hashes alone are internally consistent even for a stale,
// unpatched toolchain cache. Require the owner-thread fix in both ELF64 builds.
export function assertLayoutReadyBuild(report) {
  const patch = 'lynx-layout-ready-owner.patch';
  const source = 'core/renderer/template_assembler.cc';
  const hash = sha256(new URL('./' + patch, import.meta.url));
  if (report.sourceCompileExecuted !== true ||
      !report.patches?.some(row => row.file === patch && row.sha256 === hash) ||
      !['arm64-v8a', 'x86_64'].every(abi => report.sourceAudits?.some(row =>
        row.abi === abi && row.trackedChanges?.some(change => change.file === source &&
          change.kind === 'maintained-source-patch' && change.sha256 === lynxPatched[source])))) {
    throw new Error('Missing Lynx layout-ready owner-thread build; run lynx-build.mjs then setup:android:upstream');
  }
}

export function auditTrackedSource(source, sdk, clang) {
  const patched = sdk === 'lynx' ? lynxPatched : sdk === 'primjs' ? { 'Android/PrimjsWasm/CMakeLists.txt': '70dc8e6d2329be5369113cf95b3fe5c654e5a3f1c2d356920335280be30bde6c' } : null;
  if (!patched) throw new Error('Unknown fixed source audit target');
  for (const [file, expected] of Object.entries(patched)) if (sha256(path.join(source, file)) !== expected) throw new Error('Maintained source patch hash mismatch: ' + file);
  const changed = execFileSync('git', ['diff', '--name-only', '-z', 'HEAD'], { cwd: source, encoding: 'utf8' }).split('\0').filter(Boolean);
  return changed.map(file => {
    const original = execFileSync('git', ['show', 'HEAD:' + file], { cwd: source, maxBuffer: 32 * 1024 * 1024 });
    const actual = fs.readFileSync(path.join(source, file));
    const hashes = { file, originalSha256: crypto.createHash('sha256').update(original).digest('hex'), sha256: sha256(path.join(source, file)) };
    if (Object.hasOwn(patched, file)) return { ...hashes, kind: 'maintained-source-patch' };
    if (sdk === 'lynx' && generated.has(file)) return { ...hashes, kind: 'reviewed-official-generated-format-only', ...generatedTokenComparison(original.toString('utf8'), actual.toString('utf8'), { clang }) };
    throw new Error('Unreviewed tracked upstream source modification: ' + file);
  });
}
