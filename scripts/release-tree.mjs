import { chmod, lstat, mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { appPlatforms } from '../toolchains/conditional/build-context.mjs';
import { acquireBuildOutputLock } from './build-output-lock.mjs';
import { verifyReleaseBundle } from './release-bundle.mjs';

export async function verifyUploadTree(directory, { allowLegacy = false } = {}) {
  const entries = await readdir(directory, { withFileTypes: true });
  if (entries.length !== appPlatforms.length || entries.some(entry => !entry.isDirectory() || !appPlatforms.includes(entry.name))) {
    throw new Error('Expected only the three platform directories: ' + directory);
  }
  for (const platform of appPlatforms) {
    const { manifest } = await verifyReleaseBundle(join(directory, platform));
    if ((!allowLegacy && manifest.bundleRevision === undefined) ||
        manifest.layout !== 'upload' || manifest.environment !== 'production' ||
        Object.keys(manifest.hostVersions).length !== 1 || manifest.hostVersions[platform] !== manifest.appVersion) {
      throw new Error('Invalid upload for ' + platform);
    }
  }
}

// 三端各自编译，不能把通用包复制三份。临时目录与目标同卷，校验完成前不改动旧产物。
export async function buildReleaseTree(root, build) {
  const lock = acquireBuildOutputLock(root, 'release-all', 'build');
  const parent = join(root, 'dist', 'release');
  const output = join(parent, 'mizar');
  let staging;
  try {
    await mkdir(parent, { recursive: true });
    const existing = await lstat(output).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (existing) {
      if (!existing.isDirectory()) throw new Error('Not a release directory: ' + output);
      // 不覆盖自建目录、软链接或被手动修改的文件。
      await verifyUploadTree(output, { allowLegacy: true });
    }
    staging = await mkdtemp(join(parent, '.mizar-all-'));
    const next = join(staging, 'mizar');
    await mkdir(next);
    for (const platform of appPlatforms) {
      const result = await build({ platform, environment: 'production', uploadOnly: true, outputDirectory: staging });
      const target = join(next, platform);
      await rename(result.output, target);
      await chmod(target, 0o755);
    }
    await verifyUploadTree(next);
    const previous = join(staging, 'previous');
    if (existing) {
      await verifyUploadTree(output, { allowLegacy: true });
      await rename(output, previous);
    }
    try {
      await rename(next, output);
    } catch (error) {
      if (existing) {
        try { await rename(previous, output); }
        catch (restoreError) {
          staging = undefined; // 保留原产物供人工恢复。
          throw new AggregateError([error, restoreError], 'Previous upload retained at ' + previous);
        }
      }
      throw error;
    }
    return output;
  } finally {
    try { if (staging) await rm(staging, { recursive: true, force: true }); }
    finally { lock.release(); }
  }
}
