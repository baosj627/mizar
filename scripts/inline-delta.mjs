import { createHash } from 'node:crypto';
import { lstat, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const segmentPath = sha256 => 'static/inline/' + sha256 + '.bundle';

/** 只按字节拆分，不改动 Lynx 模板或解码图片。偏移始终相对于完整模板。 */
export function inlineSegments(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length > 64 * 1024 * 1024) throw new Error('Invalid inline delta bundle');
  const segments = [];
  // latin1 保证每字节恰好对应一个字符，包括图片前的二进制字段。
  const images = /data:image\/[a-zA-Z0-9+._-]{1,64};base64,[a-zA-Z0-9+/]+={0,2}/g;
  for (const match of bytes.toString('latin1').matchAll(images)) {
    const offset = match.index, size = match[0].length;
    if (size < 16 * 1024) continue;
    segments.push({ offset, size, sha256: digest(bytes.subarray(offset, offset + size)) });
    if (segments.length === 128) break;
  }
  return segments;
}

function plan(bytes, bundleFile) {
  const segments = inlineSegments(bytes);
  if (!segments.length) return;
  const prefix = 'main.' + digest(bytes).slice(0, 12);
  if (bundleFile !== prefix + '.lynx.bundle') throw new Error('Inline delta does not match the full bundle name');
  const slices = [], images = new Map();
  let start = 0;
  for (const { offset, size, sha256 } of segments) {
    slices.push(bytes.subarray(start, offset));
    start = offset + size;
    images.set(segmentPath(sha256), bytes.subarray(offset, start));
  }
  slices.push(bytes.subarray(start));
  const lite = Buffer.concat(slices);
  if (!lite.length || lite.length >= bytes.length) return;
  const file = prefix + '.lite.bundle';
  images.set(file, lite);
  return { delta: { file, size: lite.length, sha256: digest(lite), segments }, files: images };
}

/** 仅在本次发布的暂存目录生成可选旁路文件；原始整包仍供旧宿主与回退使用。 */
export async function stageInlineDelta(directory, bytes, bundleFile) {
  const split = plan(bytes, bundleFile);
  if (!split) return;
  const assets = join(directory, 'static');
  if (!(await lstat(directory)).isDirectory()) throw new Error('Invalid inline delta staging directory');
  await mkdir(assets, { recursive: true });
  if (!(await lstat(assets)).isDirectory()) throw new Error('Invalid inline delta asset directory');
  await mkdir(join(assets, 'inline'));
  for (const [file, data] of split.files) await writeFile(join(directory, file), data, { flag: 'wx' });
  return split.delta;
}

/** 完整模板已由发布清单校验；从它重算精简包和每个独立图片段，不信任清单给出的路径或偏移。 */
export function verifyInlineDelta(delta, fullBytes, files, bundleFile) {
  if (delta === undefined) return;
  const split = plan(fullBytes, bundleFile);
  if (!split || !isDeepStrictEqual(delta, split.delta)) throw new Error('Invalid inline delta manifest');
  for (const [file, data] of split.files) {
    const input = files.get(file);
    if (!input || !data.equals(input.bytes)) throw new Error('Inline delta integrity mismatch: ' + file);
  }
}
