import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, readdir, rename, rm, stat, utimes } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { constants, createBrotliCompress, createGzip } from 'node:zlib';

// 标准同名旁路文件供静态服务器按 Accept-Encoding 协商；浏览器仍请求原始 URL。
const compressible = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.xml', '.webmanifest', '.wasm', '.bundle']);
const formats = [
  ['gz', () => createGzip({ level: 9 })],
  ['br', () => createBrotliCompress({ params: { [constants.BROTLI_PARAM_QUALITY]: 6 } })],
];

async function encode(source, original, suffix, encoder, signal) {
  const sidecar = source + '.' + suffix;
  // 稳定 URL 可能用覆盖上传发布。即使新版很小或压缩后更大，也要替换服务器上
  // 上一版同名 .gz/.br；只在本地省略副本会让不同浏览器拿到不同版本的代码。
  const temporary = join(dirname(source), '.mizar-z-' + randomUUID() + '.tmp');
  try {
    await pipeline(createReadStream(source), encoder(), createWriteStream(temporary, { flags: 'wx' }), { signal });
    // 静态资源的编码表示使用与原件相同的修改时间。
    await utimes(temporary, original.atime, original.mtime);
    await rename(temporary, sidecar);
  } finally {
    await rm(temporary, { force: true });
  }
}

/** 只遍历 H5 发行资源。逐文件、逐编码流式处理，大型 Bundle/WASM 不整文件驻留内存。 */
export async function precompressH5(output, { signal } = {}) {
  const totals = { gz: 0, br: 0 };
  async function visit(path, info) {
    signal?.throwIfAborted();
    if (info.isDirectory()) {
      for (const entry of await readdir(path, { withFileTypes: true })) await visit(join(path, entry.name), entry);
    } else if (info.isFile() && compressible.has(extname(path).toLowerCase())) {
      const source = await stat(path);
      for (const [suffix, encoder] of formats) {
        await encode(path, source, suffix, encoder, signal);
        totals[suffix]++;
      }
    }
  }
  // 外部 MIZAR_DIST_ROOT 可能含其他文件，仅对发行包所属的路径创建压缩表示。
  for (const name of ['index.html', 'main.web.bundle', 'mizar-modules.json', 'runtime', 'vendor', 'plugins', 'static']) {
    const path = join(output, name);
    let info;
    try { info = await lstat(path); } catch (error) {
      if (error.code === 'ENOENT' && name !== 'index.html' && name !== 'main.web.bundle') continue;
      throw error;
    }
    await visit(path, info);
  }
  return totals;
}
