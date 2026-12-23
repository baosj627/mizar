import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';

const sha256 = value => createHash('sha256').update(value).digest('hex');
function tableBytes(font, woff) {
  const start = woff ? 44 : 12, entrySize = woff ? 20 : 16;
  const count = font.readUInt16BE(woff ? 12 : 4), tables = new Map();
  if (count < 1 || count > 128 || start + count * entrySize > font.length) throw new Error('Invalid icon-font table directory');
  for (let index = 0; index < count; index++) {
    const entry = start + index * entrySize, tag = font.toString('ascii', entry, entry + 4);
    const offset = font.readUInt32BE(entry + (woff ? 4 : 8));
    const compressed = font.readUInt32BE(entry + (woff ? 8 : 12));
    const length = woff ? font.readUInt32BE(entry + 12) : compressed;
    if (tables.has(tag) || offset < start + count * entrySize || length < 1 || length > 1_000_000 || compressed > length || offset + compressed > font.length) throw new Error('Invalid icon-font table bounds');
    let bytes = font.subarray(offset, offset + compressed);
    if (woff && compressed < length) bytes = inflateSync(bytes, { maxOutputLength: length });
    if (bytes.length !== length) throw new Error('Icon-font decompressed table length differs');
    tables.set(tag, bytes);
  }
  return tables;
}

/** Verify every decoded table, including cmap, outlines, metrics and hint programs. */
export function verifyIconFontEncoding(ttf, woff) {
  if (!Buffer.isBuffer(ttf) || !Buffer.isBuffer(woff) || ttf.length < 12 || woff.length < 44 || woff.toString('ascii', 0, 4) !== 'wOFF' || woff.readUInt32BE(8) !== woff.length || woff.readUInt32BE(4) !== ttf.readUInt32BE(0)) throw new Error('Invalid icon-font container');
  const original = tableBytes(ttf, false), encoded = tableBytes(woff, true);
  if (original.size !== encoded.size) throw new Error('Icon-font tables were removed');
  const report = [];
  for (const [tag, bytes] of original) {
    const next = encoded.get(tag);
    if (!next) throw new Error('Icon-font table was removed: ' + tag);
    const normalized = value => tag === 'head' ? Buffer.concat([value.subarray(0, 8), Buffer.alloc(4), value.subarray(12)]) : value;
    if (!normalized(bytes).equals(normalized(next))) throw new Error('Icon-font table changed: ' + tag);
    report.push({ tag, bytes: bytes.length, sha256: sha256(normalized(bytes)), unchanged: true });
  }
  return report;
}

export function loadWechatIconFontEncoding(root) {
  const base = resolve(root, 'packages/ui/src');
  const source = readFileSync(resolve(base, '_iconfont.scss'), 'utf8').replace(/\r\n/g, '\n');
  const manifest = JSON.parse(readFileSync(resolve(base, 'vendor/fonts/mizar-uview-icons.woff.json'), 'utf8'));
  const woff = readFileSync(resolve(base, 'vendor/fonts/mizar-uview-icons.woff'));
  const embedded = source.match(/data:font\/ttf;charset=utf-8;base64,([A-Za-z\d+/=]+)/);
  if (manifest.schema !== 1 || manifest.fontFamily !== 'mizar-uview-icons' || !embedded || sha256(source) !== manifest.sourceScssSha256) throw new Error('[Mizar] The reviewed icon-font source changed. Regenerate and verify its complete WeChat WOFF encoding.');
  const ttf = Buffer.from(embedded[1], 'base64');
  if (sha256(ttf) !== manifest.sourceTtfSha256 || ttf.length !== manifest.sourceTtfBytes || sha256(woff) !== manifest.woffSha256 || woff.length !== manifest.woffBytes) throw new Error('[Mizar] Icon-font encoding fingerprint differs from its reviewed manifest.');
  const tables = verifyIconFontEncoding(ttf, woff);
  return { fontFamily: manifest.fontFamily, ttf, woff, tables, savedBase64Bytes: embedded[1].length - woff.toString('base64').length };
}

/** This target-only pass never changes arbitrary URLs or another font family. */
export function wechatIconFontEncoding({ root }) {
  const encoding = loadWechatIconFontEncoding(root);
  return {
    postcssPlugin: 'mizar-wechat-icon-font-encoding',
    Declaration(declaration) {
      if (declaration.prop !== 'src' || declaration.parent.type !== 'atrule' || declaration.parent.name !== 'font-face') return;
      const family = declaration.parent.nodes.find(node => node.type === 'decl' && node.prop === 'font-family');
      if (family?.value.replace(/^(['"])(.*)\1$/, '$2') !== encoding.fontFamily) return;
      const match = /^url\((['"])data:font\/ttf;charset=utf-8;base64,([A-Za-z\d+/=]+)\1\)\s+format\((['"])truetype\3\)$/.exec(declaration.value);
      if (!match) return;
      if (!Buffer.from(match[2], 'base64').equals(encoding.ttf)) throw declaration.error('[Mizar] Unexpected bytes for the reviewed framework icon font.');
      declaration.value = `url('${'data:font/woff;charset=utf-8;base64,' + encoding.woff.toString('base64')}') format('woff')`;
    },
  };
}
wechatIconFontEncoding.postcss = true;
