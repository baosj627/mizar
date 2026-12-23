import { lstat, open, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const maximum = 64 * 1024 * 1024; // 原生宿主与 OTA 校验使用同一模板上限。
function validateSize(size) {
  if (size < 1 || size > maximum) throw new Error('Embedded native bundle must be nonempty and at most 64 MiB. Reduce imported artwork or move large media to an explicit remote URL before rebuilding.');
}

async function firstOutput(dir, relative = 'static/image') {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === '.DS_Store') continue;
    const name = relative + '/' + entry.name;
    if (!entry.isDirectory()) return name;
    const output = await firstOutput(join(dir, entry.name), name);
    if (output) return output;
  }
  return null;
}

/** Native host staging copies only the template, not an OTA resource directory. */
export async function readEmbeddedBundleForStage(source, receipt) {
  const command = 'npm run build:app' + (['android', 'ios', 'harmony'].includes(receipt?.platform)
    ? ' -- --platform ' + receipt.platform : '');
  if (receipt?.assetDelivery !== undefined && receipt.assetDelivery !== 'embedded') {
    throw new Error('stage:hosts requires an embedded build, not an OTA or unknown delivery profile. Rebuild with ' + command + '.');
  }
  // Older receipts lack a profile. Even new embedded builds may force asset/resource with ?url.
  const images = join(dirname(source), 'static/image');
  const info = await lstat(images).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
  const external = !info ? null : info.isDirectory() ? await firstOutput(images) : 'static/image';
  if (external) throw new Error('Cannot stage external image ' + external + ': native hosts only embed main.lynx.bundle. Remove forced external image imports (e.g. ?url) and rebuild with ' + command + '.');
  const file = await open(source, 'r');
  try {
    validateSize((await file.stat()).size);
    const bytes = await file.readFile();
    validateSize(bytes.length);
    return bytes;
  } finally {
    await file.close();
  }
}
