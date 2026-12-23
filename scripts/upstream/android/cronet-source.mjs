// Fixed Gitiles recipe sources only. This never clones/syncs Chromium or runs hooks.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../../../', import.meta.url));
export const base = path.join(root, '.cache/upstream/android/cronet');
export const lock = JSON.parse(fs.readFileSync(new URL('./cronet-lock.json', import.meta.url), 'utf8'));
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export function assertRecipeBytes(row, bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length !== row.bytes || digest(bytes) !== row.sha256) throw new Error('Fixed Chromium recipe source changed: ' + row.file);
}

export async function fetchRecipeSources() {
  const rows = [];
  const selected = [...lock.sources.map(row => ({ row, kind: 'chromium' })), ...[lock.depotTools.source, ...(lock.depotTools.recipeSources ?? [])].map(row => ({ row, kind: 'depot-tools' })), { row: lock.llvmRuntimeLicense.source, kind: 'llvm-runtime-license' }];
  for (const { row, kind } of selected) {
    if (!/^[A-Za-z0-9_.\/-]+$/.test(row.file) || row.file.split('/').some(part => part === '..' || part === '.' || !part)) throw new Error('Unsafe recipe file');
    const expected = kind === 'chromium' ? `https://chromium.googlesource.com/chromium/src/+/${lock.chromium.commit}/${row.file}?format=TEXT` : kind === 'depot-tools' ? `https://chromium.googlesource.com/chromium/tools/depot_tools/+/${lock.depotTools.commit}/${row.file}?format=TEXT` : `https://chromium.googlesource.com/external/github.com/llvm/llvm-project/+/${lock.llvmRuntimeLicense.commit}/${row.file}?format=TEXT`;
    const fileBudget = kind === 'chromium' && row.file === 'third_party/android_toolchain/NOTICE' ? 1024 * 1024 : 512 * 1024;
    if (row.url !== expected || row.bytes > fileBudget) throw new Error('Unexpected recipe origin or budget');
    const destination = path.join(base, kind === 'chromium' ? 'recipe-source' : kind === 'depot-tools' ? 'recipe-source-tools' : 'recipe-source-llvm', row.file);
    if (fs.existsSync(destination)) {
      assertRecipeBytes(row, fs.readFileSync(destination));
    } else {
      const response = await fetch(expected, { redirect: 'error', signal: AbortSignal.timeout(30000) });
      if (!response.ok || !response.body) throw new Error('Gitiles recipe HTTP status ' + response.status);
      const limit = Math.ceil(row.bytes / 3) * 4 + 8;
      const reader = response.body.getReader(), chunks = []; let size = 0;
      try {
        while (true) {
          const result = await reader.read(); if (result.done) break;
          size += result.value.byteLength;
          if (size > limit) throw new Error('Gitiles recipe response exceeds locked budget');
          chunks.push(Buffer.from(result.value));
        }
      } catch (error) { await reader.cancel().catch(() => {}); throw error; }
      finally { reader.releaseLock(); }
      const encoded = Buffer.concat(chunks).toString('ascii');
      if (!/^[A-Za-z0-9+/]*={0,2}\s*$/.test(encoded)) throw new Error('Gitiles did not return base64 source');
      const bytes = Buffer.from(encoded.trim(), 'base64'); assertRecipeBytes(row, bytes);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, bytes, { flag: 'wx' });
    }
    rows.push({ kind, file: row.file, bytes: row.bytes, sha256: row.sha256 });
  }
  fs.mkdirSync(base, { recursive: true });
  const receipt = { schema: 1, chromiumCommit: lock.chromium.commit, sourceOnly: true, chromiumCheckout: false, rebuilt: false, rows };
  fs.writeFileSync(path.join(base, 'recipe-receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
  return receipt;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  fetchRecipeSources().then(receipt => console.log(JSON.stringify({ sourceOnly: true, rebuilt: false, sources: receipt.rows.length }))).catch(error => { console.error(error.message); process.exitCode = 1; });
}
