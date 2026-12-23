import { lstat, readFile, unlink } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';

const pluginName = 'MizarMiniCompactOutput';
const compiledAsset = /\.(?:js|css|acss|wxss)$/;

async function plainDirectory(directory) {
  try { const stat = await lstat(directory); return stat.isDirectory() && !stat.isSymbolicLink(); }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

async function emittedSubpackageRoots(root, names) {
  // afterEmit assets may be SizeOnlySource: inspect the just-emitted manifest,
  // never an old app.json left by output.clean=false or a linked outside file.
  if (!names.has('app.json')) return [];
  try {
    const manifest = join(root, 'app.json'), stat = await lstat(manifest);
    if (!stat.isFile() || stat.isSymbolicLink()) return [];
    const app = JSON.parse(await readFile(manifest, 'utf8'));
    const declarations = app?.subPackages ?? app?.subpackages;
    if (!Array.isArray(declarations)) return [];
    return declarations.map(item => item?.root).filter(value => typeof value === 'string' && /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(value));
  } catch { return []; }
}

/** Remove only obsolete maps paired with this successful compilation's assets.
 * Alipay watch retains the previous complete output; never clean that directory
 * or remove unknown/still-emitted maps while switching to compact watch mode.
 */
export class MiniCompactOutputPlugin {
  apply(compiler) {
    compiler.hooks.afterEmit.tapPromise(pluginName, async compilation => {
      if (compilation.errors.length) return;
      const output = compiler.options.output?.path;
      if (typeof output !== 'string' || !isAbsolute(output)) return;
      const root = resolve(output);
      if (!await plainDirectory(root)) return;
      const assets = compilation.getAssets(), names = new Set(assets.map(asset => asset.name));
      const subpackageRoots = await emittedSubpackageRoots(root, names);
      for (const { name } of assets) {
        if (!compiledAsset.test(name) || names.has(`${name}.map`)) continue;
        const parts = name.split('/');
        if (isAbsolute(name) || /[\\\0]/.test(name) || parts.some(part => !part || part === '.' || part === '..')) continue;
        try {
          let directory = root, safe = true;
          for (const part of parts.slice(0, -1)) {
            directory = join(directory, part);
            if (!await plainDirectory(directory)) { safe = false; break; }
          }
          if (!safe) continue;
          const mapPath = join(directory, `${parts.at(-1)}.map`);
          const stat = await lstat(mapPath);
          if (!stat.isFile() || stat.isSymbolicLink()) continue;
          let map;
          try { map = JSON.parse(await readFile(mapPath, 'utf8')); } catch (error) {
            if (error instanceof SyntaxError) continue;
            throw error;
          }
          // Taro moves shared chunks into declared subpackages but may retain
          // their original file field, e.g. sub-common/hash.js. Strip only a
          // current manifest's exact package prefix, never an arbitrary folder.
          const matchesFile = map?.file === name || subpackageRoots.some(packageRoot => name.startsWith(`${packageRoot}/`) && map?.file === name.slice(packageRoot.length + 1));
          if (map?.version !== 3 || !matchesFile || !Array.isArray(map.sources) || typeof map.mappings !== 'string') continue;
          // Preserve a file replaced while reading instead of deleting a new map.
          const current = await lstat(mapPath);
          if (!current.isFile() || current.isSymbolicLink() || current.dev !== stat.dev || current.ino !== stat.ino || current.size !== stat.size || current.mtimeMs !== stat.mtimeMs) continue;
          await unlink(mapPath);
        } catch (error) {
          if (error.code !== 'ENOENT') compilation.warnings.push(new Error(`[Mizar] 旧 source map 未清理，已保留 ${name}.map：${error.message}`));
        }
      }
    });
  }
}
