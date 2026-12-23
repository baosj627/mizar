import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { directory } from './mediapipe-source.mjs';

const opencvCommit = '49486f61fb25722cbcf586b7f4320921d46fb38e'; // Official 4.12.0 annotated tag.
const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');
const blobSha1 = data => crypto.createHash('sha1').update(Buffer.from(`blob ${data.length}\0`)).update(data).digest('hex');
const sourceFiles = [
  { file: '3rdparty/ittnotify/src/ittnotify/BSD-3-Clause.txt', blob: '37478a55f35f5accc52724d38618d91aa79b8304' },
  { file: '3rdparty/ittnotify/src/ittnotify/ittnotify_static.c', blob: '1913839dd8b8472bd1924e7867e1e81114fa791d' },
  { file: 'hal/carotene/hal/tegra_hal.hpp', blob: '7bf470eccc45640ff116581b223402b5e49bac16' },
  { file: '3rdparty/libwebp/COPYING', blob: '7a6f99547d4d6b4c5e6d5321acfaeba313e08de3' },
  { file: '3rdparty/libtiff/COPYRIGHT', blob: '8282186151e224ac83d9990805062ff7b8effa00' },
];
async function get(url) {
  const response = await fetch(url); if (!response.ok) throw new Error(`Pinned permission source download failed: ${response.status} ${url}`);
  return Buffer.from(await response.arrayBuffer());
}
async function archive(spec) {
  const file = path.join(directory, spec.name), data = fs.existsSync(file) ? await fsp.readFile(file) : await get(spec.url);
  if (sha256(data) !== spec.sha256 || crypto.createHash('md5').update(data).digest('hex') !== spec.md5 || (spec.blob && blobSha1(data) !== spec.blob)) throw new Error(`Pinned permission archive differs: ${spec.name}`);
  if (!fs.existsSync(file)) await fsp.writeFile(file, data);
  return { file, url: spec.url, sha256: spec.sha256, md5: spec.md5, gitBlob: spec.blob ?? null };
}
export async function prepareOpenCvNotices() {
  const folder = path.join(directory, 'opencv-permissions'); await fsp.mkdir(folder, { recursive: true });
  const provenance = [];
  for (const spec of sourceFiles) {
    const destination = path.join(folder, spec.file), url = `https://raw.githubusercontent.com/opencv/opencv/${opencvCommit}/${spec.file}`;
    const data = fs.existsSync(destination) ? await fsp.readFile(destination) : await get(url);
    if (blobSha1(data) !== spec.blob) throw new Error(`Pinned OpenCV permission source differs: ${spec.file}`);
    await fsp.mkdir(path.dirname(destination), { recursive: true }); await fsp.writeFile(destination, data);
    provenance.push({ file: spec.file, url, sourceCommit: opencvCommit, gitBlob: spec.blob, sha256: sha256(data), permissionSelection: spec.file.includes('ittnotify') ? 'GPL-2.0-only OR BSD-3-Clause: use the BSD-3-Clause option, retain original copyright/SPDX declaration' : null });
  }
  const ipp = await archive({ name: 'ippicv_2022.1.0_lnx_intel64_20250130_general.tgz',
    url: 'https://raw.githubusercontent.com/opencv/opencv_3rdparty/767426b2a40a011eb2fa7f44c677c13e60e205ad/ippicv/ippicv_2022.1.0_lnx_intel64_20250130_general.tgz',
    sha256: 'bd3eba2f9de3ff3d3d65c9ee8ac243e803d1615e1ddb0b0d6ffa85f726cc9347', md5: '98ff71fc242d52db9cc538388e502f57', blob: 'bb2e1a4413f559e2d0a5c4dcede74dcb75e295e7' });
  const kleidi = await archive({ name: 'kleidicv-0.5.0.tar.gz',
    url: 'https://gitlab.arm.com/kleidi/kleidicv/-/archive/0.5.0/kleidicv-0.5.0.tar.gz',
    sha256: '0bea874606252d8b5b4149500a3cf39f8c4de0d5d960244cfa995ed655f7a36b', md5: 'ba5648f8df678548f337d19d8ac607d6' });
  const permissions = [
    [ipp, 'ippicv_lnx/EULA.txt'], [ipp, 'ippicv_lnx/third-party-programs.txt'], [ipp, 'ippicv_lnx/icv/readme.htm'], [ipp, 'ippicv_lnx/iw/readme.htm'],
    [kleidi, 'kleidicv-0.5.0/LICENSES/Apache-2.0.txt'], [kleidi, 'kleidicv-0.5.0/README.md'],
  ];
  for (const [origin, entry] of permissions) {
    const data = execFileSync('tar', ['-xOf', origin.file, entry], { maxBuffer: 8 * 1024 * 1024 });
    const destination = path.join(folder, entry); await fsp.mkdir(path.dirname(destination), { recursive: true }); await fsp.writeFile(destination, data);
    provenance.push({ file: entry, url: origin.url, archiveSha256: origin.sha256, archiveMd5: origin.md5, gitBlob: origin.gitBlob, sha256: sha256(data) });
  }
  const metadata = { opencvVersion: '4.12.0', opencvCommit, files: provenance,
    scope: 'Actual existing official OpenCV SDK static dependency permissions, including proprietary Intel IPP redistribution terms; not all dependencies are OSI open source and this is not a legal clearance' };
  await fsp.writeFile(path.join(folder, 'metadata.json'), JSON.stringify(metadata, null, 2) + '\n');
  return { folder, metadata };
}
