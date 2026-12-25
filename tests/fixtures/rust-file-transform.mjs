// node tests/fixtures/rust-file-transform.mjs /path/to/release/libmizar_file.a
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, delimiter } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';

const archive = process.argv[2];
if (!archive) throw new Error('Pass the host release libmizar_file.a');
const base = mkdtempSync(join(tmpdir(), 'mizar-file-'));
const binary = join(base, 'check');
let seq = 0;
const create = data => {
  const path = join(base, String(seq++));
  writeFileSync(path, data);
  return path;
};
function run(op, paths, limit, target = join(base, String(seq++)), cancel = false) {
  const env = { ...process.env };
  if (cancel) env.MIZAR_TEST_CANCEL = '1';
  const stats = JSON.parse(execFileSync(binary, [String(op), String(limit), target, ...paths], { env }));
  return { ...stats, target };
}
try {
  execFileSync('cc', ['-Wall', '-Wextra', '-Werror', '-O3', 'tests/fixtures/rust-file-transform.c', archive, '-lz', '-o', binary]);
  for (const size of [0, 1, 32767, 32768, 32769, 65536, 1048577]) {
    const data = randomBytes(size);
    const src = create(data);
    const compressed = run(1, [src], size + 2048);
    assert.ok(compressed.result > 0);
    assert.deepEqual(gunzipSync(readFileSync(compressed.target)), data);
    const unpacked = run(2, [create(gzipSync(data))], size || 1);
    assert.equal(unpacked.result, size);
    assert.deepEqual(readFileSync(unpacked.target), data);
  }
  const data = Buffer.alloc(8 * 1024 * 1024, 77);
  const gzip = gzipSync(data);
  const src = create(data), packed = create(gzip);
  const first = create(Buffer.from('prefix'));
  const merged = run(0, [first, src, first], data.length + 12);
  assert.equal(merged.result, data.length + 12);
  assert.deepEqual(readFileSync(merged.target), Buffer.concat([Buffer.from('prefix'), data, Buffer.from('prefix')]));
  assert.equal(run(0, [src, src], data.length).result, -2);
  assert.equal(run(1, [src], 4).result, -2);
  assert.equal(run(2, [packed], data.length - 1).result, -2);
  assert.equal(run(0, [src], data.length, undefined, true).result, -1);
  const corrupt = Buffer.from(gzip);
  corrupt[corrupt.length - 8] ^= 1;
  for (const bad of [corrupt, gzip.subarray(0, -1), Buffer.concat([gzip, gzip]), Buffer.alloc(0)]) {
    assert.equal(run(2, [create(bad)], 2 * data.length).result, -1);
  }
  const link = join(base, 'symlink');
  symlinkSync(src, link);
  assert.equal(run(0, [link], data.length).result, -1);
  assert.equal(run(0, [first], data.length, src).result, -1);
  assert.deepEqual(readFileSync(src), data);
  const zip = run(1, [src], data.length), unzip = run(2, [packed], data.length);
  assert.ok(zip.result > 0 && unzip.result === data.length);
  console.log('Host smoke timings, 8 MiB repeated byte, includes fsync; not device speedups:',
    { gzipMs: zip.elapsedMs, gunzipMs: unzip.elapsedMs, mergeMs: merged.elapsedMs });
  if (process.argv.includes('--jni')) {
    const { androidTestTools } = await import('./android-transport.mjs');
    const { java, javac, sdk } = androidTestTools();
    const include = join(dirname(dirname(java)), 'include');
    const mac = process.platform === 'darwin';
    execFileSync(javac, ['-cp', sdk, '-d', base, 'tests/fixtures/android-rust-file/FileWorker.java',
      'plugins/file-processing/native/android/org/mizar/playground/MizarRustFile.java',
      'hosts/android/app/src/main/java/org/mizar/playground/BridgeResult.java']);
    execFileSync('cc', ['-Wall', '-Wextra', '-Werror', '-O3', mac ? '-dynamiclib' : '-shared', '-fPIC',
      '-I' + include, '-I' + join(include, mac ? 'darwin' : 'linux'), '-Iplugins/file-processing/rust/include',
      'plugins/file-processing/native/android/mizar_file_jni.c', archive, '-lz', '-o',
      join(base, mac ? 'libmizar_file.dylib' : 'libmizar_file.so')]);
    execFileSync(java, ['-Djava.library.path=' + base, '-cp', base + delimiter + sdk,
      'org.mizar.playground.FileWorker', base], { stdio: 'inherit' });
  }
} finally { rmSync(base, { recursive: true, force: true }); }
