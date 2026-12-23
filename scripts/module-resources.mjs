import { cp, lstat, mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { relative, resolve, dirname, isAbsolute } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
const marker = '.mizar-resource-owner.json';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const safeRelative = name => typeof name === 'string' && name && !isAbsolute(name) && !name.includes('\\') && name.split('/').every(part => part && part !== '.' && part !== '..');
async function ordinaryPath(root, path) {
  const inside = relative(resolve(root), resolve(path));
  if (!safeRelative(inside.split('\\').join('/'))) throw new Error('Generated module resource path must stay within its project');
  let cursor = resolve(root);
  for (const part of inside.split(/[\\/]/)) {
    cursor = resolve(cursor, part);
    const entry = await lstat(cursor).catch(error => { if (error.code === 'ENOENT') return undefined; throw error; });
    if (entry?.isSymbolicLink()) throw new Error('Refusing a linked generated module resource path');
  }
}
async function tree(directory) {
  const files = Object.create(null);
  async function visit(folder, prefix = '') {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const name = prefix + entry.name, path = resolve(folder, entry.name);
      if (entry.isSymbolicLink()) throw new Error('Refusing linked module resources');
      if (entry.isDirectory()) await visit(path, name + '/');
      else if (entry.isFile()) {
        const stat = await lstat(path);
        if (stat.nlink !== 1 || stat.size > 64 * 1024 * 1024) throw new Error('Module resource must be an ordinary bounded file');
        files[name] = digest(await readFile(path));
      } else throw new Error('Unsupported generated module resource');
    }
  }
  await visit(directory);
  return files;
}

/** Retire only known generated trees; foreign/modified files are preserved by failing closed. */
export async function stageModuleResource({ root, destination, sources, enabled }) {
  await ordinaryPath(root, destination);
  const planned = Object.create(null);
  for (const source of sources) {
    const prefix = source.prefix ?? '';
    if (prefix && !safeRelative(prefix)) throw new Error('Invalid generated resource prefix');
    if (source.file && !safeRelative(source.file)) throw new Error('Invalid generated resource filename');
    if (source.file) planned[(prefix ? prefix + '/' : '') + source.file] = digest(await readFile(source.path));
    else for (const [name, hash] of Object.entries(await tree(source.path))) planned[(prefix ? prefix + '/' : '') + name] = hash;
  }
  const info = await lstat(destination).catch(error => { if (error.code === 'ENOENT') return undefined; throw error; });
  if (info && !info.isDirectory()) throw new Error('Generated module resource target must be a directory');
  if (info) {
    const current = await tree(destination);
    let owned = planned; // Recognize only byte-identical legacy framework staging.
    if (Object.hasOwn(current, marker)) {
      const declaration = JSON.parse(await readFile(resolve(destination, marker), 'utf8'));
      if (declaration.schema !== 1 || declaration.generator !== 'mizar-module-resources' || !declaration.files || typeof declaration.files !== 'object' || Array.isArray(declaration.files)) throw new Error('Invalid generated resource ownership receipt');
      owned = declaration.files;
      delete current[marker];
    }
    for (const [name, hash] of Object.entries(current)) {
      if (!safeRelative(name) || !Object.hasOwn(owned, name) || owned[name] !== hash) throw new Error(`Preserved unowned or modified resource: ${relative(root, destination)}/${name}; move it explicitly before rebuilding`);
    }
    // A changed template or disabled group must not retain old generated files.
    const replace = !enabled || Object.keys(current).some(name => !(name in planned) || planned[name] !== current[name]);
    if (replace) {
      const retired = resolve(root, '.cache/module-resources', randomUUID(), relative(root, destination));
      await ordinaryPath(root, retired);
      await mkdir(dirname(retired), { recursive: true });
      await rename(destination, retired);
      console.log(`[Mizar] retired generated resources to ${relative(root, retired)} (recoverable)`);
    }
  }
  if (!enabled) return;
  await mkdir(destination, { recursive: true });
  for (const source of sources) {
    const target = resolve(destination, source.prefix ?? '');
    await mkdir(target, { recursive: true });
    await cp(source.path, source.file ? resolve(target, source.file) : target, { recursive: !source.file });
  }
  await writeFile(resolve(destination, marker), JSON.stringify({ schema: 1, generator: 'mizar-module-resources', files: planned }) + '\n');
}
