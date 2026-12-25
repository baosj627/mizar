import { lstatSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

// Validate existing ancestors before creating descendants (including cache and
// lock directories). Do not resolve a link in a checkout into another project.
export function pluginDirectory(root, ...parts) {
  const path = resolve(root, ...parts);
  const local = relative(root, path);
  if (!local || isAbsolute(local) || local.split(sep).includes('..')) throw new Error('无效 Rust 插件路径');
  let dir = root;
  for (const part of local.split(sep)) {
    dir = resolve(dir, part);
    const stat = lstatSync(dir, { throwIfNoEntry: false });
    if (!stat) break;
    if (!stat.isDirectory()) throw new Error('Rust 插件目录不是普通目录：' + dir);
  }
  return path;
}
