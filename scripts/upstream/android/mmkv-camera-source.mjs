import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pins, upstream } from './mmkv-camera-fetch.mjs';

const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
function walk(root) { return fs.readdirSync(root).flatMap(name => { const file = path.join(root, name); return fs.statSync(file).isDirectory() ? walk(file) : [file]; }); }
/** Verify compiler inputs against the pinned archive, not a cached self-report. */
export async function verifyPinnedSources(family) {
  if (!['mmkv', 'camera'].includes(family)) throw new Error('Unknown pinned SDK family');
  const source = path.join(upstream, family), temporary = await fsp.mkdtemp(path.join(source, 'source-verify-'));
  const evidence = [];
  const relevant = file => /(?:CMakeLists\.txt|\.(?:h|hpp|c|cc|cpp|S|cmake|lds))$/.test(file);
  function compare(original, current) {
    const before = walk(original).filter(relevant).map(file => path.relative(original, file)).sort();
    const after = walk(current).filter(relevant).map(file => path.relative(current, file)).sort();
    if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error(`Pinned native source file set differs: ${current}`);
    for (const file of before) {
      const expected = hash(fs.readFileSync(path.join(original, file))), actual = hash(fs.readFileSync(path.join(current, file)));
      if (actual !== expected) throw new Error(`Pinned native source bytes changed: ${current}/${file}`);
      evidence.push({ file: path.relative(source, path.join(current, file)), sha256: actual });
    }
  }
  if (family === 'mmkv') {
    const archive = path.join(source, 'mmkv-v1.3.17.tar.gz');
    if (hash(fs.readFileSync(archive)) !== pins.mmkv.archiveSha256) throw new Error('MMKV archive digest changed');
    const prefix = `MMKV-${pins.mmkv.commit}`;
    execFileSync('tar', ['-xzf', archive, '-C', temporary, '--strip-components=1', `${prefix}/Core`, `${prefix}/Android/MMKV/mmkv/src/main/cpp`, `${prefix}/Android/MMKV/mmkv/CMakeLists.txt`]);
    compare(path.join(temporary, 'Core'), path.join(source, 'Core'));
    compare(path.join(temporary, 'Android/MMKV/mmkv/src/main/cpp'), path.join(source, 'Android/MMKV/mmkv/src/main/cpp'));
    const cmake = 'Android/MMKV/mmkv/CMakeLists.txt'; if (hash(fs.readFileSync(path.join(temporary, cmake))) !== hash(fs.readFileSync(path.join(source, cmake)))) throw new Error('MMKV native CMake changed');
  } else {
    const archive = path.join(source, 'libyuv-b6334639.tar.gz');
    if (hash(fs.readFileSync(archive)) !== pins.camera.libyuvArchiveSha256) throw new Error('LibYUV archive digest changed');
    execFileSync('tar', ['-xzf', archive, '-C', temporary]);
    compare(path.join(temporary, 'source'), path.join(source, 'libyuv/source'));
    compare(path.join(temporary, 'include'), path.join(source, 'libyuv/include'));
    const metadata = JSON.parse(fs.readFileSync(path.join(source, 'source-metadata.json'), 'utf8'));
    const blobs = { 'CMakeLists.txt': 'e2e34ae21772951f5b86053dcf58c0e695ace0d6', 'image_processing_util_jni.cc': 'f49947a757d9a9d52111c1d88bcbc0bd45bb0ed1', 'surface_util_jni.cc': 'd2a8437e5591bedc368bb4b5caaca8f46f8928ea', 'jni.lds': 'e324a17b1092f1364cdae330841eca9dbca5a728' };
    for (const [name, expected] of Object.entries(blobs)) {
      const bytes = fs.readFileSync(path.join(source, 'camera-core/src/main/cpp', name));
      const actual = crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex');
      if (actual !== expected || !metadata.fetched.some(entry => entry.name === name && entry.gitBlob === expected)) throw new Error(`Pinned Camera source bytes changed: ${name}`);
      evidence.push({ file: `camera-core/src/main/cpp/${name}`, gitBlob: actual, sha256: hash(bytes) });
    }
  }
  return { unchanged: true, comparedCompilerSourceFiles: evidence.length, files: evidence };
}
