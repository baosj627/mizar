import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep, isAbsolute } from 'node:path';
import { brotliDecompress as brotliDecompressCallback, gunzip as gunzipCallback } from 'node:zlib';
import { conditionalReceiptContext, conditionalStagePlatforms } from '../toolchains/conditional/build-context.mjs';
import { precompressDirectory } from './precompress-assets.mjs';
import { stageInlineDelta, verifyInlineDelta } from './inline-delta.mjs';
import { highestHostVersion, readReleaseHostVersions, validHostVersion } from './release-host-version.mjs';

const run = promisify(execFile), digest = bytes => createHash('sha256').update(bytes).digest('hex');
const brotliDecompress = promisify(brotliDecompressCallback), gunzip = promisify(gunzipCallback);
const buildMetadata = new Set(['mizar-conditional.json', 'mizar-modules.json']);
const safeName = name => typeof name === 'string' && name && !/[\\\x00-\x1f]/.test(name) && name.split('/').every(part => part && part !== '.' && part !== '..' && !part.startsWith('.'));

async function ordinaryTree(root) {
  const files = new Map();
  let total = 0;
  async function visit(directory, prefix = '') {
    const directoryInfo = await lstat(directory);
    if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink()) throw new Error('Release source must be an ordinary directory');
    for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const file = join(directory, entry.name), name = prefix + entry.name, info = await lstat(file);
      if (!safeName(name) || info.isSymbolicLink() || !info.isDirectory() && (!info.isFile() || info.nlink !== 1)) throw new Error('Release resources must be ordinary unlinked files and directories');
      if (info.isDirectory()) await visit(file, `${name}/`);
      else {
        if (info.size > 64 * 1024 * 1024 || (total += info.size) > 256 * 1024 * 1024) throw new Error('Release resources exceed the bounded distribution size');
        const bytes = await readFile(file);
        if (bytes.length !== info.size) throw new Error('Build output changed while the release was being collected');
        files.set(name, { bytes, size: info.size });
      }
    }
  }
  await visit(root);
  return files;
}

async function gitMetadata(root) {
  const git = async args => run('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }).then(result => result.stdout.trim()).catch(() => undefined);
  const [commit, changes] = await Promise.all([git(['rev-parse', '--short=12', 'HEAD']), git(['status', '--porcelain'])]);
  return { commit: commit && /^[a-f0-9]{7,64}$/.test(commit) ? commit : 'unknown', dirty: changes === undefined ? null : changes.length > 0 };
}

/** Offline integrity verification of the complete local distribution. */
export async function verifyReleaseBundle(directory) {
  const files = await ordinaryTree(resolve(directory));
  const manifestBytes = files.get('bundle-manifest.json')?.bytes;
  if (!manifestBytes) throw new Error('Release manifest is missing');
  if (manifestBytes.length > 256 * 1024) throw new Error('Release manifest exceeds the native 256 KiB limit');
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  // 旧发布目录仍须能做完整性检查和原子替换；新宿主不接受缺少序号的清单。
  if (manifest.bundleRevision !== undefined && (!Number.isSafeInteger(manifest.bundleRevision) || manifest.bundleRevision <= 0)) {
    throw new Error('Invalid release bundleRevision');
  }
  if (manifest.schema !== 1 || !validHostVersion(manifest.minHostVersion) || !['production', 'development'].includes(manifest.environment)
      || !/^main\.[a-f0-9]{12}\.lynx\.bundle$/.test(manifest.bundle?.file ?? '') || !/^[a-f0-9]{64}$/.test(manifest.bundle?.sha256 ?? '')
      || manifest.bundle.file !== `main.${manifest.bundle.sha256.slice(0, 12)}.lynx.bundle`) throw new Error('Invalid release manifest');
  const verify = item => {
    if (!item || !safeName(item.file) || !/^[a-f0-9]{64}$/.test(item.sha256 ?? '') || !Number.isSafeInteger(item.size) || item.size < 0) throw new Error('Invalid release resource entry');
    const input = files.get(item.file);
    if (!input || input.bytes.length !== item.size || digest(input.bytes) !== item.sha256) throw new Error(`Release integrity mismatch: ${item.file}`);
    return input.bytes;
  };
  const bundle = verify(manifest.bundle);
  verifyInlineDelta(manifest.inlineDelta, bundle, files, manifest.bundle.file);
  const embedded = files.get('main.lynx.bundle')?.bytes;
  const uploadOnly = manifest.layout === 'upload';
  if (uploadOnly ? embedded !== undefined : !embedded || !bundle.equals(embedded)) throw new Error('Embedded and downloadable bundle bytes differ');
  if (manifest.inventory?.file !== 'release-files.json') throw new Error('Release inventory is missing');
  const inventory = JSON.parse(verify(manifest.inventory).toString('utf8'));
  if (inventory.schema !== 1 || !Array.isArray(inventory.files) || !Array.isArray(manifest.resources)) throw new Error('Invalid release inventory');
  const names = new Set();
  for (const item of inventory.files) {
    if (names.has(item.file)) throw new Error('Duplicate release inventory file');
    names.add(item.file); verify(item);
    if (/\.(?:br|gz)$/.test(item.file)) {
      const source = files.get(item.file.slice(0, -3))?.bytes;
      if (!source) throw new Error('Compressed release file has no original');
      const decompress = item.file.endsWith('.br') ? brotliDecompress : gunzip;
      const decompressed = await decompress(files.get(item.file).bytes, { maxOutputLength: source.length + 1 });
      if (!decompressed.equals(source)) throw new Error('Compressed release file does not match its original');
    }
  }
  if (!names.has(manifest.bundle.file) || names.has('main.lynx.bundle') === uploadOnly) throw new Error('Bundle missing from release inventory');
  if (uploadOnly && files.size !== names.size + 2) throw new Error('Unexpected files in upload directory');
  const resourceNames = new Set();
  for (const item of manifest.resources) {
    if (!names.has(item.file) || resourceNames.has(item.file)) throw new Error('Resource missing or duplicated in release inventory');
    resourceNames.add(item.file); verify(item);
  }
  const deltaFiles = new Set();
  if (manifest.inlineDelta) {
    deltaFiles.add(manifest.inlineDelta.file);
    for (const segment of manifest.inlineDelta.segments) deltaFiles.add('static/inline/' + segment.sha256 + '.bundle');
    for (const file of deltaFiles) if (!names.has(file)) throw new Error('Missing inline delta inventory file');
  }
  const expectedResources = [...names].filter(name => !deltaFiles.has(name) && name !== manifest.bundle.file && name !== 'main.lynx.bundle' && !/\.(?:br|gz)$/.test(name));
  if (resourceNames.size !== expectedResources.length || expectedResources.some(name => !resourceNames.has(name))) throw new Error('Release resource set does not match its inventory');
  return { manifest, files: inventory.files.length, resourceBytes: manifest.resources.reduce((total, item) => total + item.size, 0) };
}

/** A complete, immutable schema-1 distribution; this function never publishes. */
export async function packageReleaseBundle(root, { minHostVersion, environment = 'production', platform, sourceDirectory = join(root, 'dist/app'), outputDirectory = join(root, 'dist/release'), uploadOnly = false } = {}) {
  if (minHostVersion !== undefined && !validHostVersion(minHostVersion)) throw new Error('minHostVersion must be a bounded numeric dotted host version');
  if (!['production', 'development'].includes(environment)) throw new Error('Release environment must be production or development');
  if (platform !== undefined && !['android', 'ios', 'harmony'].includes(platform)) throw new Error('Invalid release platform');
  const source = resolve(sourceDirectory), destination = resolve(outputDirectory), nested = relative(source, destination);
  if (!nested || nested !== '..' && !nested.startsWith(`..${sep}`) && !isAbsolute(nested)) throw new Error('Release output must not overwrite its build input');
  const inputs = await ordinaryTree(source), bytes = inputs.get('main.lynx.bundle')?.bytes;
  if (!bytes?.length || bytes.length > 64 * 1024 * 1024) throw new Error('Bundle must be 1..64 MiB');
  const sha256 = digest(bytes), short = sha256.slice(0, 12), file = `main.${short}.lynx.bundle`;
  const receiptBytes = inputs.get('mizar-conditional.json')?.bytes;
  const receipt = receiptBytes === undefined ? undefined : JSON.parse(receiptBytes.toString('utf8'));
  if (uploadOnly && (!platform || receipt?.platform !== platform || receipt.assetDelivery !== 'ota' || environment !== 'production')) throw new Error('Upload requires a matching production OTA platform build');
  if (receipt === undefined && platform !== undefined) throw new Error('A platform release requires a conditional compilation receipt; run build:app with --platform first');
  if (receipt !== undefined) {
    const context = conditionalReceiptContext(receipt, bytes);
    if (receipt.mode !== 'production') throw new Error('A release requires an optimized production-mode build receipt');
    if (receipt.environment !== undefined && receipt.environment !== environment || receipt.environment === undefined && environment !== 'production') throw new Error('Release environment does not match the frontend build receipt');
    if (context.platform && platform === undefined) throw new Error('An OS-specific bundle requires the matching release --platform');
    conditionalStagePlatforms(receipt, context, bytes, platform);
  }
  const hostVersions = await readReleaseHostVersions(root, platform);
  const appVersion = highestHostVersion(hostVersions);
  minHostVersion ??= appVersion;
  const resources = [];
  for (const [name, input] of inputs) {
    if (name === 'main.lynx.bundle' || buildMetadata.has(name) || /\.(?:map|br|gz)$/.test(name)) continue;
    if (name === 'bundle-manifest.json' || name === 'release-files.json' || /^main\.[a-f0-9]+\.lynx\.bundle$/.test(name)) throw new Error('Build input contains a stale release artifact');
    resources.push({ file: name, sha256: digest(input.bytes), size: input.bytes.length });
  }
  const parent = join(destination, ...(platform ? [platform] : [])), output = join(parent, short);
  await mkdir(parent, { recursive: true });
  const temporary = await mkdtemp(join(parent, '.mizar-release-'));
  try {
    await writeFile(join(temporary, file), bytes, { flag: 'wx' });
    if (!uploadOnly) await writeFile(join(temporary, 'main.lynx.bundle'), bytes, { flag: 'wx' });
    for (const resource of resources) {
      const target = join(temporary, resource.file);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, inputs.get(resource.file).bytes, { flag: 'wx' });
    }
    const inlineDelta = receipt?.assetDelivery === 'ota' ? await stageInlineDelta(temporary, bytes, file) : undefined;
    const compression = await precompressDirectory(temporary, { exclude: name => name === 'main.lynx.bundle' });
    const staged = await ordinaryTree(temporary);
    const files = [...staged].map(([name, input]) => ({ file: name, sha256: digest(input.bytes), size: input.bytes.length }));
    const inventory = { schema: 1, files }, inventoryBytes = Buffer.from(JSON.stringify(inventory, null, 2) + '\n');
    await writeFile(join(temporary, 'release-files.json'), inventoryBytes, { flag: 'wx' });
    const metadata = await gitMetadata(root);
    const manifest = { schema: 1, ...(receipt ? { bundleRevision: receipt.bundleRevision } : {}),
      bundle: { file, sha256, size: bytes.length }, ...(inlineDelta ? { inlineDelta } : {}), minHostVersion, appVersion,
      hostVersions, environment, ...(uploadOnly ? { layout: 'upload' } : {}), ...metadata, builtAt: new Date().toISOString(), resources,
      inventory: { file: 'release-files.json', sha256: digest(inventoryBytes), size: inventoryBytes.length } };
    const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
    if (manifestBytes.length > 256 * 1024) throw new Error('Release manifest exceeds the native 256 KiB limit');
    // Every resource is finalized before the discoverable manifest is written.
    await writeFile(join(temporary, 'bundle-manifest.json'), manifestBytes, { flag: 'wx' });
    await verifyReleaseBundle(temporary);
    const existing = await lstat(output).catch(error => { if (error.code === 'ENOENT') return undefined; throw error; });
    if (existing) {
      if (!existing.isDirectory() || existing.isSymbolicLink()) throw new Error('Existing release must be an ordinary content-addressed directory');
      await ordinaryTree(output);
      const previous = JSON.parse(await readFile(join(output, 'bundle-manifest.json'), 'utf8'));
      if (receipt && (!Number.isSafeInteger(previous.bundleRevision) || previous.bundleRevision <= 0)) {
        throw new Error('Existing archive has no valid bundleRevision; use a fresh release directory');
      }
      for (const key of ['schema', 'bundle', 'inlineDelta', 'minHostVersion', 'appVersion', 'hostVersions', 'environment', 'resources', 'inventory']) {
        if (JSON.stringify(previous[key]) !== JSON.stringify(manifest[key])) throw new Error('An existing hash release has different metadata/resources; refusing to overwrite published content');
      }
      for (const item of [...files, { file: 'release-files.json', sha256: digest(inventoryBytes), size: inventoryBytes.length }]) {
        const target = join(output, item.file), info = await lstat(target);
        if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size !== item.size || digest(await readFile(target)) !== item.sha256) throw new Error('Existing release files were modified; refusing to replace user data');
      }
      return { output, manifest: previous, compression, reused: true };
    }
    await rename(temporary, output);
    return { output, manifest, compression, reused: false };
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
