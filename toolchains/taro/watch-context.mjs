import { statSync } from 'node:fs';
import path from 'node:path';
const wrappedWatchFilesystems = new WeakSet();

/** Webpack/Watchpack contexts are directories. Exact-file aliases can arrive
 * in that set through dependency collection; reclassify only proven regular
 * files, retaining parent-directory watching for editor atomic replacements.
 * This neither excludes dependencies nor changes resolution or output assets.
 */
export function normalizeWechatWatchContexts(compilation, { stat = statSync, pathAPI = path } = {}) {
  const contexts = compilation?.contextDependencies, files = compilation?.fileDependencies;
  if (!contexts || typeof contexts[Symbol.iterator] !== 'function' || typeof contexts.delete !== 'function' || typeof contexts.add !== 'function'
      || !files || typeof files.add !== 'function' || typeof stat !== 'function') throw new Error('Watch context normalization requires actual dependency sets');
  let filesReclassified = 0, parentDirectoriesAdded = 0;
  for (const dependency of [...contexts]) {
    if (typeof dependency !== 'string' || !pathAPI.isAbsolute(dependency)) continue;
    let entry, parentEntry;
    const parent = pathAPI.dirname(dependency);
    try { entry = stat(dependency); if (entry?.isFile() !== true) continue; parentEntry = stat(parent); }
    catch { continue; } // Missing/inaccessible paths retain their original watch/error behavior.
    if (parentEntry?.isDirectory() !== true) continue;
    const hadParent = typeof contexts.has === 'function' ? contexts.has(parent) : [...contexts].includes(parent);
    files.add(dependency);
    contexts.add(parent);
    contexts.delete(dependency);
    filesReclassified++;
    if (!hadParent) parentDirectoriesAdded++;
  }
  return { filesReclassified, parentDirectoriesAdded };
}

/** Preserve compilation/resolver snapshots. Only the exact OS watch inputs
 * are retargeted while a real file makes a missing child physically unreachable.
 * Watching the blocker plus its real parent causes replacement/removal to
 * invalidate; if it becomes a directory, the next watch restores the original
 * missing entry automatically. Ordinary missing and unknown errors are kept.
 */
export function normalizeWechatWatchInputs(files, directories, missing, { stat = statSync, pathAPI = path } = {}) {
  const fileInputs = new Set(files), directoryInputs = new Set(directories), missingInputs = new Set(missing);
  const result = normalizeWechatWatchContexts({ fileDependencies: fileInputs, contextDependencies: directoryInputs }, { stat, pathAPI });
  let blockedMissingRetargeted = 0;
  for (const candidate of missingInputs) {
    if (typeof candidate !== 'string' || !pathAPI.isAbsolute(candidate)) continue;
    const blocker = pathAPI.dirname(candidate), parent = pathAPI.dirname(blocker);
    let blocked = false;
    try { stat(candidate); }
    // Windows 查询“文件/子路径”可能返回 ENOENT，而扫描这个文件仍报 ENOTDIR。
    // 错误码只触发复核：必须证实父路径是普通文件、上级是真目录才改派监听。
    catch (error) { blocked = error?.code === 'ENOTDIR' || error?.code === 'ENOENT'; }
    if (!blocked) continue;
    let blockerEntry, parentEntry;
    try { blockerEntry = stat(blocker); parentEntry = stat(parent); } catch { continue; }
    if (blockerEntry?.isFile() !== true || parentEntry?.isDirectory() !== true) continue;
    if (!directoryInputs.has(parent)) result.parentDirectoriesAdded++;
    fileInputs.add(blocker); directoryInputs.add(parent); missingInputs.delete(candidate);
    blockedMissingRetargeted++;
  }
  return { files: fileInputs, directories: directoryInputs, missing: missingInputs, ...result, blockedMissingRetargeted };
}

export class WechatWatchContextPlugin {
  apply(compiler) {
    // Install at the final boundary, not against the wrong compilation set.
    // Watchpack also scans dirname(missingFile), which may itself be a file.
    compiler.hooks.afterCompile.tap({ name: 'MizarWechatWatchContext', stage: Number.MAX_SAFE_INTEGER }, () => {
      const filesystem = compiler.watchFileSystem;
      if (!filesystem || typeof filesystem.watch !== 'function') throw new Error('WeChat watch normalization requires its own watch filesystem');
      if (wrappedWatchFilesystems.has(filesystem)) return;
      const original = filesystem.watch;
      filesystem.watch = function(files, directories, missing, ...rest) {
        const result = normalizeWechatWatchInputs(files, directories, missing);
        if (compiler.watchMode === true && (result.filesReclassified || result.blockedMissingRetargeted)) {
          process.stdout.write(`[Mizar:watch-dependencies-retargeted] ${JSON.stringify({ contextFiles: result.filesReclassified, blockedMissingCandidates: result.blockedMissingRetargeted, parentDirectoriesAdded: result.parentDirectoriesAdded })}\n`);
        }
        return Reflect.apply(original, this, [result.files, result.directories, result.missing, ...rest]);
      };
      wrappedWatchFilesystems.add(filesystem);
    });
  }
}
