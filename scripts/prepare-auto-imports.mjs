import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createAutoImportDeclarations } from '../toolchains/auto-import/catalog.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const file = resolve(root, 'types/auto-imports.d.ts');
// Declarations are checked in: fresh checkout / editor / typecheck need no prior
// bundle build. Do not let simultaneous App/H5/Taro compilers rewrite this file.
const declarations = createAutoImportDeclarations(root);
let current;
try { current = readFileSync(file, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
if (current !== declarations) {
  if (process.argv.includes('--check')) throw new Error('Mizar automatic-import declarations are stale; run npm run prepare:auto-imports.');
  writeFileSync(file, declarations);
}
