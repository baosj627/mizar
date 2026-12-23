import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packageReleaseBundle } from './release-bundle.mjs';
import { buildReleaseTree } from './release-tree.mjs';
import { validHostVersion } from './release-host-version.mjs';
import { parseConditionalPlatform } from '../toolchains/conditional/build-context.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(process.argv[2] === '--' ? 3 : 2);

async function build(options) {
  const { environment, platform } = options;
  const sourceDirectory = await mkdtemp(join(tmpdir(), 'mizar-release-build-'));
  try {
    await new Promise((resolveBuild, reject) => {
      const child = spawn(process.execPath, ['scripts/mizar.mjs', 'build', 'app', ...(platform ? ['--platform', platform] : [])], {
        cwd: root, stdio: 'inherit',
        env: { ...process.env, MIZAR_NATIVE_ASSET_DELIVERY: 'ota', MIZAR_ENVIRONMENT: environment, MIZAR_DIST_ROOT: sourceDirectory }
      });
      const stop = () => child.kill('SIGINT');
      process.once('SIGINT', stop);
      child.once('error', reject);
      child.once('close', code => {
        process.removeListener('SIGINT', stop);
        if (code === 0) resolveBuild();
        else reject(new Error('Release build failed: ' + (platform ?? 'app')));
      });
    });
    const result = await packageReleaseBundle(root, { ...options, sourceDirectory });
    const { manifest } = result;
    console.log(`[Mizar] ${platform ?? 'app'}: ${manifest.bundle.file}, ${manifest.bundle.size} bundle bytes, ${manifest.resources.length} resources; host >= ${manifest.minHostVersion}; ${manifest.environment}.`);
    if (manifest.dirty === true) console.warn('[Mizar] Release includes uncommitted changes; commit application changes before publishing a production release.');
    return result;
  } finally {
    await rm(sourceDirectory, { recursive: true, force: true });
  }
}

if (args[0] === '--all') {
  if (args.length !== 1) throw new Error('build:release:all does not accept additional flags');
  const output = await buildReleaseTree(root, build);
  console.log('[Mizar] 三端生产资源已校验。上传整个 mizar 文件夹：' + output);
  console.log('[Mizar] 合并上传，保留服务器历史资源，最后更新各端 bundle-manifest.json。未自动上传。');
} else {
  let environment = 'production', minHostVersion, platform, outputDirectory;
  const seen = new Set();
  for (let index = 0; index < args.length; index += 2) {
    const option = args[index], value = args[index + 1];
    if (!value) throw new Error('Missing release option');
    if (seen.has(option)) throw new Error('Duplicate ' + option);
    seen.add(option);
    if (option === '--environment') environment = value;
    else if (option === '--min-host-version') minHostVersion = value;
    else if (option === '--platform') platform = value;
    else if (option === '--out') outputDirectory = resolve(root, value);
    else throw new Error('Unknown release option');
  }
  platform = parseConditionalPlatform('app', platform === undefined ? [] : ['--platform', platform]);
  if (!['production', 'development'].includes(environment) || minHostVersion !== undefined && !validHostVersion(minHostVersion)) {
    throw new Error('Invalid release environment or host version');
  }
  const result = await build({ environment, minHostVersion, platform, outputDirectory });
  console.log('[Mizar] release: ' + result.output);
  console.log('[Mizar] Upload content-addressed bundle/resources and release-files.json first, bundle-manifest.json last. Keep existing hashed resources. For an offline embedded bundle use build:app, not the OTA copy. No upload or publishing was performed.');
}
