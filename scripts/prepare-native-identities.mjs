import { readFile, writeFile, rename, lstat, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { nativePlatforms, nativeProfiles, getNativeProduct, iosIdentityConfig } from './native-identity.mjs';
import { workspaceDirectory } from './native-plan.mjs';

export async function prepareNativeIdentities(root) {
  const workspace = JSON.parse(await readFile(resolve(root, 'mizar.workspace.json'), 'utf8'));
  for (const platform of nativePlatforms) for (const profile of nativeProfiles) getNativeProduct(workspace, platform, profile);
  const host = workspaceDirectory(root, workspace.hosts.ios);
  const destination = resolve(host, 'MizarIdentity.xcconfig'), content = iosIdentityConfig(workspace);
  const info = await lstat(destination).catch(error => { if (error.code === 'ENOENT') return undefined; throw error; });
  if (info && (!info.isFile() || info.nlink !== 1)) throw new Error('iOS identity config must be an ordinary framework-owned file');
  if (info && await readFile(destination, 'utf8') === content) return { changed: false, destination };
  const temporary = resolve(host, `.mizar-identity-${randomUUID()}.xcconfig`);
  try { await writeFile(temporary, content, { flag: 'wx' }); await rename(temporary, destination); }
  finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
  return { changed: true, destination };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  if (process.argv.length !== 2) throw new Error('Usage: prepare-native-identities.mjs');
  const root = fileURLToPath(new URL('..', import.meta.url));
  const result = await prepareNativeIdentities(root);
  const { prepareIOSLocalSigning } = await import('./ios-local-signing.mjs');
  await prepareIOSLocalSigning(root);
  console.log(`[Mizar] native identities validated; iOS config ${result.changed ? 'updated' : 'already current'}; optional local signing prepared; no native project changes`);
}
