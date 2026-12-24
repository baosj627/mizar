import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const directory = path.join(root, '.cache/upstream/android/mediapipe');
export const source = path.join(directory, 'source');
export const pin = Object.freeze({
  version: '0.10.32', commit: '8317ba78778738ba90a521e7e4580a2ba0129c81',
  archiveSha256: 'b3c35e884ec8d4adbc831f14ecf575fae15a680b673be5bccfbf9f36ad839ca0',
  aarSha256: 'd6e69475707d07a24478e9ff00c437c48c9a834ffb04d4e6e0ba907defa87777',
  bazelVersion: '7.4.1', bazelDarwinArm64Sha256: '02b117b97d0921ae4d4f4e11d27e2c0930381df416e373435d5d0419c6a26f24',
  ndkVersion: '28.1.13356709', ndkDarwinArchiveSha1: '6dec1444aceeadd46cf5e1438c28bcc521fc6668',
  opencvVersion: '4.12.0', opencvArchiveSha256: 'fd7f2332331b4eb8b67e55137281cfb16823c9399d90deb9cfa3476783b99e35',
});
export const buildOnlyFiles = ['WORKSPACE', 'mediapipe/tasks/java/com/google/mediapipe/tasks/mediapipe_tasks_aar.bzl', 'third_party/zlib.BUILD', 'third_party/opencv_android.BUILD'];
export const patchNames = ['mediapipe-workspace.patch', 'mediapipe-common-page.patch', 'mediapipe-host-zlib.patch', 'mediapipe-static-opencv.patch'];
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

async function filesAt(folder, prefix = '', skipBuildTrees = false) {
  const files = [];
  for (const entry of await fsp.readdir(folder, { withFileTypes: true })) {
    if (skipBuildTrees && prefix === '' && (entry.name === '.git' || entry.name.startsWith('bazel-'))) continue;
    const relative = path.posix.join(prefix, entry.name), absolute = path.join(folder, entry.name);
    if (entry.isDirectory()) files.push(...await filesAt(absolute, relative, skipBuildTrees));
    else if (entry.isFile() || entry.isSymbolicLink()) files.push(relative);
  }
  return files.sort();
}
async function content(file) {
  const stat = await fsp.lstat(file);
  return stat.isSymbolicLink() ? Buffer.from(`symlink:${await fsp.readlink(file)}`) : await fsp.readFile(file);
}
export async function prepareMediaPipe({ workspace = directory } = {}) {
  await fsp.mkdir(directory, { recursive: true });
  const archive = path.join(directory, `mediapipe-${pin.commit}.tar.gz`);
  if (!fs.existsSync(archive)) {
    const response = await fetch(`https://codeload.github.com/google-ai-edge/mediapipe/tar.gz/${pin.commit}`);
    if (!response.ok) throw new Error(`Pinned MediaPipe source download failed: ${response.status}`);
    const data = Buffer.from(await response.arrayBuffer());
    if (hash(data) !== pin.archiveSha256) throw new Error('Pinned MediaPipe archive differs');
    await fsp.writeFile(archive, data);
  }
  if (hash(await fsp.readFile(archive)) !== pin.archiveSha256) throw new Error('Cached MediaPipe archive differs');
  const entries = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).trim().split('\n');
  if (entries.some(entry => entry.startsWith('/') || entry.split('/').includes('..'))) throw new Error('Unsafe source archive entry');
  const source = path.join(workspace, 'source');
  if (!fs.existsSync(path.join(source, 'WORKSPACE'))) {
    await fsp.mkdir(source, { recursive: true });
    if ((await fsp.readdir(source)).length) throw new Error('Incomplete MediaPipe source; move the existing source directory aside before retrying');
    execFileSync('tar', ['-xzf', archive, '-C', source, '--strip-components=1']);
  }
  // Gradle、IDE 等会改写已解压的示例工程，只有通过校验的归档能作为比较基线。
  const scratch = await fsp.mkdtemp(path.join(os.tmpdir(), 'mizar-mediapipe-check-'));
  try {
    const pristine = path.join(scratch, 'pristine');
    await fsp.mkdir(pristine);
    execFileSync('tar', ['-xzf', archive, '-C', pristine, '--strip-components=1']);
    const verified = await verifySource(source, pristine, path.join(scratch, 'expected-build'));
    await fsp.writeFile(path.join(workspace, 'source-verification.json'), JSON.stringify(verified, null, 2) + '\n');
    return verified;
  } finally {
    await fsp.rm(scratch, { recursive: true, force: true });
  }
}

async function verifySource(source, pristine, expected) {
  for (const file of buildOnlyFiles) {
    await fsp.mkdir(path.dirname(path.join(expected, file)), { recursive: true });
    await fsp.copyFile(path.join(pristine, file), path.join(expected, file));
  }
  const patchRecords = [];
  for (const name of patchNames) {
    const patch = path.join(root, 'scripts/upstream/android/patches', name);
    execFileSync('patch', ['--batch', '-p1', '-i', patch], { cwd: expected, stdio: 'pipe' });
    patchRecords.push({ name, sha256: hash(await fsp.readFile(patch)) });
  }
  // patch --batch -R 在未打补丁时可能自动正向试跑也返回成功。以字节比对为准，
  // 全部源码校验通过后才更新四个声明文件，其他改动一律保留原现场并报错。
  const recovery = '; move the existing MediaPipe source directory aside before retrying';
  const archiveFiles = await filesAt(pristine), checked = [], modified = [];
  const archiveSet = new Set(archiveFiles);
  const addedRuntimeFiles = (await filesAt(source, '', true)).filter(file => !archiveSet.has(file) && /\.(?:c|cc|cpp|cxx|h|hh|hpp|java|proto|bzl)$/.test(file));
  if (addedRuntimeFiles.length) throw new Error(`Unexpected added upstream runtime files: ${addedRuntimeFiles.join(', ')}${recovery}`);
  for (const file of archiveFiles) {
    const original = await content(path.join(pristine, file));
    const actual = await content(path.join(source, file));
    if (buildOnlyFiles.includes(file)) {
      if (!actual.equals(original) && !actual.equals(await content(path.join(expected, file)))) throw new Error(`Unexpected upstream build edit: ${file}${recovery}`);
    } else {
      if (!actual.equals(original)) throw new Error(`Pinned runtime/source differs: ${file}${recovery}`);
      checked.push({ file, sha256: hash(actual) });
    }
  }
  for (const file of [...buildOnlyFiles].sort()) {
    const target = path.join(source, file);
    const original = await content(path.join(pristine, file)), wanted = await content(path.join(expected, file));
    if ((await content(target)).equals(original)) await fsp.copyFile(path.join(expected, file), target);
    const actual = await content(target);
    if (wanted.equals(original) || !actual.equals(wanted)) throw new Error(`Build patch verification failed: ${file}${recovery}`);
    modified.push({ file, originalSha256: hash(original), currentSha256: hash(actual) });
  }
  return { archiveSha256: pin.archiveSha256, allRuntimeSourcesUnchanged: true, addedRuntimeFiles, checkedFiles: checked.length,
    runtimeTreeSha256: hash(Buffer.from(JSON.stringify(checked))), buildOnlyFiles: modified, patches: patchRecords };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(JSON.stringify(await prepareMediaPipe(), null, 2));
