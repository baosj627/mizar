import { resolve } from 'node:path';
import { verifyReleaseBundle } from './release-bundle.mjs';

if (process.argv.length !== 3) throw new Error('Usage: node scripts/verify-release-bundle.mjs <release-directory>');
const result = await verifyReleaseBundle(resolve(process.argv[2]));
console.log(`[Mizar] Verified ${result.manifest.bundle.sha256}; ${result.files} files; ${result.resourceBytes} resource bytes. Offline integrity verification only; nothing was uploaded.`);
