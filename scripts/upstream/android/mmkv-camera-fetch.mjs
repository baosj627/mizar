import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const upstream = path.join(root, '.cache/upstream/android');
export const pins = {
  mmkv: { version: '1.3.17', commit: '8bf97e7816dbfe016273cc2b8f5c3f1b36f9621c', archiveSha256: 'c374150c9bacf2fa586987cad5e2635bde502ef826e546b5c596c656a42d3010' },
  camera: { version: '1.4.2', commit: '3e0a72e3dcd61a1dee78ce48b9092c6b3267b331', manifestCommit: '623d6ff380ca4c54faa0ae6730fafb5625077bb2', libyuvCommit: 'b6334639e6fada9d8b607ef0a9979bab7e29b7f8', libyuvArchiveSha256: '7a3cf5aff6e8e55b97a31be704e5eea1053c6e78c8a6e149c646048b57d5d762' },
};
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const gitBlob = bytes => crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex');
async function get(url) { const response = await fetch(url); if (!response.ok) throw new Error(`Upstream download failed ${response.status}: ${url}`); return Buffer.from(await response.arrayBuffer()); }
async function archive(file, url, expected) {
  let bytes;
  try { bytes = await fs.readFile(file); } catch (error) { if (error.code !== 'ENOENT') throw error; bytes = await get(url); }
  if (hash(bytes) !== expected) throw new Error(`Pinned upstream archive digest differs: ${file}`);
  await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, bytes);
}
export async function prepareMmkv() {
  const directory = path.join(upstream, 'mmkv'), tar = path.join(directory, 'mmkv-v1.3.17.tar.gz');
  await archive(tar, `https://codeload.github.com/Tencent/MMKV/tar.gz/${pins.mmkv.commit}`, pins.mmkv.archiveSha256);
  // Source archives are vendored under ignored .cache; no nested Git/NPM project.
  try { await fs.access(path.join(directory, 'Core/MMKV.cpp')); }
  catch { execFileSync('tar', ['-xzf', tar, '-C', directory, '--strip-components=1']); }
  return directory;
}
export async function prepareCamera() {
  const directory = path.join(upstream, 'camera'), sourcePath = 'camera/camera-core/src/main/cpp';
  const treeUrl = `https://android.googlesource.com/platform/frameworks/support/+/${pins.camera.commit}/${sourcePath}/?format=JSON`;
  const treeRaw = (await get(treeUrl)).toString('utf8'), tree = JSON.parse(treeRaw.slice(treeRaw.indexOf('\n') + 1));
  const fetched = [];
  for (const name of ['CMakeLists.txt', 'image_processing_util_jni.cc', 'surface_util_jni.cc', 'jni.lds']) {
    const entry = tree.entries.find(entry => entry.name === name && entry.type === 'blob'); if (!entry) throw new Error(`Pinned Camera tree omitted ${name}`);
    const bytes = Buffer.from((await get(`https://android.googlesource.com/platform/frameworks/support/+/${pins.camera.commit}/${sourcePath}/${name}?format=TEXT`)).toString('utf8'), 'base64');
    if (gitBlob(bytes) !== entry.id) throw new Error(`Pinned Camera Git blob digest differs: ${name}`);
    const output = path.join(directory, 'camera-core/src/main/cpp', name); await fs.mkdir(path.dirname(output), { recursive: true }); await fs.writeFile(output, bytes);
    fetched.push({ name, gitBlob: entry.id, sha256: hash(bytes) });
  }
  const manifest = await get(`https://raw.githubusercontent.com/aosp-mirror/platform_manifest/${pins.camera.manifestCommit}/default.xml`);
  const xml = manifest.toString('utf8');
  if (!xml.includes(`name="platform/frameworks/support" revision="${pins.camera.commit}"`) || !xml.includes(`revision="${pins.camera.libyuvCommit}"`)) throw new Error('Camera release manifest does not lock the expected Support/LibYUV sources');
  await fs.writeFile(path.join(directory, 'release-default.xml'), manifest);
  const license = Buffer.from((await get(`https://android.googlesource.com/platform/frameworks/support/+/${pins.camera.commit}/LICENSE.txt?format=TEXT`)).toString('utf8'), 'base64');
  await fs.writeFile(path.join(directory, 'LICENSE-Camera.txt'), license);
  const tar = path.join(directory, 'libyuv-b6334639.tar.gz'), libyuv = path.join(directory, 'libyuv');
  await archive(tar, `https://android.googlesource.com/platform/external/libyuv/+archive/${pins.camera.libyuvCommit}.tar.gz`, pins.camera.libyuvArchiveSha256);
  await fs.mkdir(libyuv, { recursive: true });
  try { await fs.access(path.join(libyuv, 'CMakeLists.txt')); } catch { execFileSync('tar', ['-xzf', tar, '-C', libyuv]); }
  await fs.writeFile(path.join(directory, 'source-metadata.json'), JSON.stringify({ ...pins.camera, manifestSha256: hash(manifest), fetched, fetchedAt: new Date().toISOString() }, null, 2) + '\n');
  return directory;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const selected = process.argv[2];
  if (selected === 'mmkv') console.log(await prepareMmkv());
  else if (selected === 'camera') console.log(await prepareCamera());
  else throw new Error('Usage: node scripts/upstream/android/mmkv-camera-fetch.mjs <mmkv|camera>');
}
