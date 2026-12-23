import { readdir, readFile, lstat, writeFile } from 'node:fs/promises';
import { relative, join, sep } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress as brotli, gzip as gzipCallback, constants } from 'node:zlib';

const compressBrotli = promisify(brotli), compressGzip = promisify(gzipCallback);
export const COMPRESSIBLE_RE = /\.(?:js|mjs|cjs|css|html|json|svg|wasm|txt|bundle)$/i;

/** Keep original bytes; nginx can serve the smaller precompressed sibling. */
export async function precompressDirectory(root, { threshold = 1024, concurrency = 4, exclude = () => false } = {}) {
  const candidates = [];
  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = join(directory, entry.name), name = relative(root, file).split(sep).join('/');
      if (entry.isSymbolicLink()) throw new Error('Release compression cannot follow symbolic links');
      if (entry.isDirectory()) await visit(file);
      else if (entry.isFile() && COMPRESSIBLE_RE.test(name) && !exclude(name)) {
        const info = await lstat(file);
        if (info.size >= threshold) candidates.push({ file, name });
      }
    }
  }
  await visit(root);
  const results = [];
  let next = 0;
  async function worker() {
    while (next < candidates.length) {
      const { file, name } = candidates[next++], source = await readFile(file);
      const [br, gz] = await Promise.all([
        compressBrotli(source, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: source.length } }),
        compressGzip(source, { level: 9 }),
      ]);
      const result = { file: name, size: source.length, br: null, gz: null };
      for (const [extension, bytes] of [['br', br], ['gz', gz]]) if (bytes.length < source.length) {
        await writeFile(`${file}.${extension}`, bytes, { flag: 'wx' });
        result[extension] = bytes.length;
      }
      results.push(result);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, candidates.length)) }, worker));
  return results.sort((left, right) => left.file.localeCompare(right.file));
}
