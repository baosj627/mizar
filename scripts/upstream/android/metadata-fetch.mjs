import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { lock, upstream, digest } from './repository.mjs';
export const metadataPins = JSON.parse(fs.readFileSync(new URL('./metadata-lock.json', import.meta.url), 'utf8'));
export function metadataURL(coordinate) {
  if (!(coordinate in metadataPins)) throw new Error('Unpinned Maven metadata coordinate');
  const [group, name, version] = coordinate.split(':');
  const base = group.startsWith('androidx.') || ['com.google.mediapipe', 'org.chromium.net'].includes(group) ? 'https://dl.google.com/dl/android/maven2/' : 'https://repo.maven.apache.org/maven2/';
  return base + `${group.replaceAll('.', '/')}/${name}/${version}/${name}-${version}.pom`;
}
export function fetchMetadata() {
  const directory = path.join(upstream, 'metadata'); fs.mkdirSync(directory, { recursive: true });
  for (const spec of lock.artifacts) {
    const [, name, version] = spec.coordinate.split(':'), file = path.join(directory, `${name}-${version}.pom`);
    if (!fs.existsSync(file)) {
      const temporary = file + '.pending';
      try { execFileSync('curl', ['-fsSL', '--retry', '3', metadataURL(spec.coordinate), '-o', temporary], { stdio: 'inherit' }); if (digest(fs.readFileSync(temporary)) !== metadataPins[spec.coordinate]) throw new Error('Official POM hash changed'); fs.renameSync(temporary, file); }
      finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
    }
    if (digest(fs.readFileSync(file)) !== metadataPins[spec.coordinate]) throw new Error('Pinned original POM bytes changed: ' + spec.coordinate);
  }
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) { fetchMetadata(); console.log('[Mizar] All 15 original official POM SHA256 pins verified'); }
