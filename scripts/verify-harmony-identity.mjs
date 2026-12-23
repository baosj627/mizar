import { statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateNativeBundleId } from './native-identity.mjs';
import { openZipArchive } from './zip-read.mjs';

const METADATA_ENTRY = 'module.json';
const MAX_METADATA_BYTES = 1048576;
const MAX_HAP_BYTES = 1073741824;
const fail = () => new Error('Harmony HAP identity metadata does not match the selected product.');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Identity projection only: not signature, provisioning or device acceptance. */
export function validateHarmonyBundleMetadata(bytes, expectedBundleId, expectedProfile) {
  validateNativeBundleId(expectedBundleId, 'harmony');
  if (expectedProfile !== undefined && !['app', 'explorer'].includes(expectedProfile)) throw fail();
  if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > MAX_METADATA_BYTES) throw fail();
  const text = bytes.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(bytes)) throw fail();
  let metadata;
  try { metadata = JSON.parse(text); } catch (_) { throw fail(); }
  if (!object(metadata) || Object.keys(metadata).some(key => !['app', 'module'].includes(key))
    || !object(metadata.app) || Object.keys(metadata.app).length > 128
    || !object(metadata.module) || Object.keys(metadata.module).length > 128
    || metadata.app.bundleName !== expectedBundleId || metadata.app.bundleType !== 'app'
    || metadata.module.name !== 'entry' || metadata.module.type !== 'entry') throw fail();
  // Current SDK does not emit its product name here. Do not invent one from
  // the expected bundleId or archive filename; verify it only if actually present.
  let actualProductProfile = null;
  if (Object.prototype.hasOwnProperty.call(metadata.app, 'productName')) {
    actualProductProfile = metadata.app.productName;
    if (!['default', 'app', 'explorer'].includes(actualProductProfile)
      || expectedProfile !== undefined && (actualProductProfile === 'default' ? 'app' : actualProductProfile) !== expectedProfile) throw fail();
  }
  return {
    bundleId: expectedBundleId, moduleName: 'entry', expectedProfile: expectedProfile ?? null,
    actualProductProfile, productProfileVerified: actualProductProfile !== null,
    source: 'hap-module-json', metadataSha256: createHash('sha256').update(bytes).digest('hex'),
    signatureVerified: false, deviceAcceptance: false,
  };
}

/** Read the exact generated archive; bounded member names and bounded extraction
 * reject duplicate metadata, traversal lookalikes and compressed metadata bombs. */
export function verifyHarmonyIdentity(hap, expectedBundleId, expectedProfile) {
  validateNativeBundleId(expectedBundleId, 'harmony');
  if (expectedProfile !== undefined && !['app', 'explorer'].includes(expectedProfile)) throw fail();
  const file = resolve(hap), before = statSync(file);
  if (!before.isFile() || before.size < 1 || before.size > MAX_HAP_BYTES) throw fail();
  let bytes;
  try {
    const archive = openZipArchive(file), names = archive.entries;
    if (names.length > 8192 || new Set(names).size !== names.length || !names.includes(METADATA_ENTRY)
      || names.some(name => !name || name.length > 4096 || name.startsWith('/') || name.includes('\\')
        || /[\x00-\x1f\x7f]/.test(name) || name.split('/').some(part => part === '..' || part === '.'))) throw fail();
    bytes = archive.read(METADATA_ENTRY, { maxBytes: MAX_METADATA_BYTES });
  } catch (_) { throw fail(); }
  const after = statSync(file);
  if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeMs !== after.mtimeMs) throw fail();
  return validateHarmonyBundleMetadata(bytes, expectedBundleId, expectedProfile);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (![4, 5].includes(process.argv.length)) throw new Error('Usage: verify-harmony-identity.mjs <hap> <expectedBundleId> [app|explorer]');
  console.log(JSON.stringify(verifyHarmonyIdentity(process.argv[2], process.argv[3], process.argv[4]), null, 2));
}
