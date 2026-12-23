import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import JSON5 from 'json5';

export const validHostVersion = value => typeof value === 'string' && value.length <= 64 && /^\d+(?:\.\d+){0,3}$/.test(value);
export function compareHostVersions(left, right) {
  const a = left.split('.').map(BigInt), b = right.split('.').map(BigInt);
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    if ((a[index] ?? 0n) !== (b[index] ?? 0n)) return (a[index] ?? 0n) < (b[index] ?? 0n) ? -1 : 1;
  }
  return 0;
}

/** Read installed-host version sources, never the npm template's package version. */
export async function readReleaseHostVersions(root, platform) {
  const versions = {};
  for (const selected of platform ? [platform] : ['android', 'ios', 'harmony']) {
    let values;
    if (selected === 'android') {
      const source = await readFile(resolve(root, 'hosts/android/app/build.gradle'), 'utf8');
      values = [...source.matchAll(/^\s*versionName\s+['"](\d+(?:\.\d+){0,3})['"]\s*$/gm)].map(match => match[1]);
      // Refuse guessing when a product/build-type changes the installed version.
      if (/^\s*versionNameSuffix\s+/m.test(source) || (source.match(/^\s*versionName\s+/gm) ?? []).length !== values.length) values = [];
    } else if (selected === 'ios') {
      const source = await readFile(resolve(root, 'hosts/ios/Mizar.xcodeproj/project.pbxproj'), 'utf8');
      values = [...source.matchAll(/buildSettings\s*=\s*\{([\s\S]*?)\n\s*\};\s*name\s*=\s*([^;]+);/g)]
        .filter(match => /\bMIZAR_PRODUCT_PROFILE\s*=\s*app;/.test(match[1]) && match[2].replaceAll('"', '').trim() === 'Release')
        .map(match => /\bMARKETING_VERSION\s*=\s*"?(\d+(?:\.\d+){0,3})"?;/.exec(match[1])?.[1]);
    } else {
      const source = JSON5.parse(await readFile(resolve(root, 'hosts/harmony/AppScope/app.json5'), 'utf8'));
      values = [source?.app?.versionName];
    }
    const unique = [...new Set(values)];
    if (unique.length !== 1 || !validHostVersion(unique[0])) throw new Error(`Cannot determine the ${selected} App host version from its native Release configuration`);
    versions[selected] = unique[0];
  }
  return versions;
}

export function highestHostVersion(versions) {
  return Object.values(versions).sort(compareHostVersions).at(-1);
}
