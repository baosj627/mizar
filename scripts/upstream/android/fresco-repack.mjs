// Repackage only the five original native AARs after verified source builds.
// Original classes/resources and both 32-bit ABIs are kept byte-for-byte.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { inspectFrescoElf } from './fresco-elf.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const base = path.join(root, '.cache/upstream/android');
const lock = JSON.parse(fs.readFileSync(new URL('./fresco-lock.json', import.meta.url), 'utf8'));
const output = path.join(base, `fresco-output-${lock.fresco.version}`);
const report = JSON.parse(fs.readFileSync(path.join(output, 'report.json'), 'utf8'));
if (!report.passed || report.source?.commit !== lock.fresco.commit || report.ndkVersion !== lock.ndk.version || report.abis.join(',') !== 'arm64-v8a,x86_64') throw new Error('Only completed fixed-toolchain two-64-ABI builds can be integrated');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function run(command, args, options = {}) { const r = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, ...options }); if (r.status !== 0) throw new Error(command + ' failed: ' + (r.stderr || r.stdout)); return r.stdout; }
function member(file, entry) { return run('unzip', ['-p', file, entry], { encoding: null }); }
function entries(file) { return run('unzip', ['-Z1', file]).trim().split('\n').filter(value => value && !value.endsWith('/')).sort(); }
function files(directory, relative = '') { return fs.readdirSync(path.join(directory, relative), { withFileTypes: true }).flatMap(entry => { const file = relative ? relative + '/' + entry.name : entry.name; if (entry.isDirectory()) return files(directory, file); if (!entry.isFile()) throw new Error('Unexpected AAR link'); return [file]; }); }
const packaged = [];
fs.mkdirSync(path.join(output, 'aar-staging'), { recursive: true }); fs.mkdirSync(path.join(output, 'aar'), { recursive: true });
for (const target of lock.targets) {
  const original = path.join(base, 'fresco-archives', `${target.artifact}-${lock.fresco.version}.aar`);
  if (sha(fs.readFileSync(original)) !== target.aarSha256) throw new Error('Original AAR changed');
  const staged = fs.mkdtempSync(path.join(output, 'aar-staging', target.artifact + '.'));
  run('unzip', ['-q', original, '-d', staged]);
  const replaced = [];
  for (const abi of report.abis) {
    const built = report.reports.find(row => row.name === target.name && row.abi === abi);
    if (!built || built.exportDiff.removed.length || built.exportDiff.abiChanges.length || !built.loadAligned16KiB || !built.relroEndAligned16KiB) throw new Error('Incomplete native build ABI proof');
    const bytes = fs.readFileSync(built.path), elf = inspectFrescoElf(bytes);
    if (sha(bytes) !== built.sha256 || !elf.loadAligned16KiB || !elf.relroEndAligned16KiB || !elf.bindNow) throw new Error('Built SO changed after validation');
    const entry = `jni/${abi}/${target.name}`;
    fs.copyFileSync(built.path, path.join(staged, entry)); replaced.push(entry);
  }
  const noticeEntry = `assets/mizar-upstream/fresco-${target.artifact}-notices.txt`;
  fs.mkdirSync(path.dirname(path.join(staged, noticeEntry)), { recursive: true });
  fs.copyFileSync(path.join(output, 'mizar-fresco-native-notices.txt'), path.join(staged, noticeEntry));
  const archive = path.join(output, 'aar', `${target.artifact}-${lock.fresco.version}-mizar-strict16k.aar`);
  // A fresh unique filename is built before the completed SDK AAR is replaced.
  const fresh = path.join(staged, '.completed.aar');
  const names = files(staged).sort();
  const timestamp = new Date('2000-01-01T00:00:00.000Z');
  for (const file of names) fs.utimesSync(path.join(staged, file), timestamp, timestamp);
  run('zip', ['-X', '-q', fresh, ...names], { cwd: staged });
  const oldEntries = entries(original), newEntries = entries(fresh);
  if (JSON.stringify(newEntries) !== JSON.stringify([...oldEntries, noticeEntry].sort())) throw new Error('AAR member set changed unexpectedly');
  const preserved = [];
  for (const entry of oldEntries) {
    if (replaced.includes(entry)) continue;
    const before = sha(member(original, entry)), after = sha(member(fresh, entry));
    if (before !== after) throw new Error('Original Java/resource/32-bit AAR member changed: ' + entry);
    preserved.push({ entry, sha256: before });
  }
  fs.renameSync(fresh, archive);
  packaged.push({ artifact: target.artifact, originalSha256: target.aarSha256, path: archive, sha256: sha(fs.readFileSync(archive)), replaced, preserved, noticeEntry });
}
const integration = { schema: 1, passed: true, sourceReport: path.join(output, 'report.json'), verification: 'SDK AAR member/ELF identity only; not a host product build or device test', ndkVersion: report.ndkVersion, preserved32Bit: true, preservedOriginalJava: true, archives: packaged };
fs.writeFileSync(path.join(output, 'aar-report.json'), JSON.stringify(integration, null, 2));
console.log(JSON.stringify({ passed: true, archives: packaged.length, report: path.join(output, 'aar-report.json') }));
