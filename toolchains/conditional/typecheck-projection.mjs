import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative as relativePath, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { createConditionalContext, mayHaveConditionalDirectives, preprocessConditional } from './transform.mjs';
import { createAutoImportDeclarations } from '../auto-import/catalog.mjs';

const sourceDirectories = ['src', 'packages', 'plugins', 'toolchains', 'types'];
const sourceExtensions = /\.(?:vue|ts|mts|cts|js|mjs|cjs|tsx|jsx|css|scss|sass|less|html|htm)$/i;
const conditionalScope = /^(?:src|packages|plugins|toolchains)\//;
const modes = ['development', 'production'];
const platforms = ['android', 'ios', 'harmony'];

/** The same concrete targets used by App hosts; a generic App check checks all three. */
export function createCheckContexts({ target, platform, mode, defines = {} } = {}) {
  if (target !== undefined && !['app', 'h5', 'mp-weixin', 'mp-alipay'].includes(target)) throw new Error('Unknown check target; use app, h5, mp-weixin or mp-alipay.');
  if (platform !== undefined && !platforms.includes(platform)) throw new Error('Unknown App platform; use android, ios or harmony.');
  if (platform !== undefined && target !== 'app') throw new Error('--platform requires --target app.');
  if (mode !== undefined && !modes.includes(mode)) throw new Error('Unknown check mode; use development or production.');
  const contexts = [];
  for (const selectedTarget of target ? [target] : ['app', 'h5', 'mp-weixin', 'mp-alipay']) {
    for (const selectedPlatform of selectedTarget === 'app' ? platform ? [platform] : platforms : [undefined]) {
      for (const selectedMode of mode ? [mode] : modes) contexts.push(createConditionalContext({
        target: selectedTarget, platform: selectedPlatform, mode: selectedMode, defines,
      }));
    }
  }
  return contexts;
}

export function parseCheckArguments(argv = []) {
  const options = {};
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    if (argument === '--') continue; // npm/pnpm both forward a separator in some versions.
    const match = /^--(target|platform|mode)(?:=(.*))?$/.exec(argument);
    if (!match) throw new Error(`Unknown check option: ${argument}`);
    const value = match[2] ?? argv[++index];
    if (!value || value.startsWith('--')) throw new Error(`Missing value for --${match[1]}.`);
    if (Object.hasOwn(options, match[1])) throw new Error(`Duplicate check option: --${match[1]}.`);
    options[match[1]] = value;
  }
  createCheckContexts(options); // Validate before preparation writes generated route files.
  return options;
}

export function contextLabel(context) {
  return `${context.target}${context.platform ? '/' + context.platform : ''}/${context.mode}`;
}

export async function readConditionalConfiguration(root) {
  const filename = resolve(root, 'mizar.config.ts');
  let source;
  try { source = await readFile(filename, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
  if (mayHaveConditionalDirectives(source)) {
    // Config is evaluated before target compilation; do not execute a raw config
    // containing mutually exclusive declarations or pretend it is target-aware.
    let transformed;
    try { transformed = preprocessConditional(source, { filename, context: createConditionalContext({ target: 'h5', mode: 'development' }) }); }
    catch { throw new Error('[Mizar] Conditional directives are not supported in mizar.config.ts; put target differences in source files.'); }
    if (transformed) throw new Error('[Mizar] Conditional directives are not supported in mizar.config.ts; put target differences in source files.');
  }
  const config = (await import(pathToFileURL(filename).href)).default;
  const defines = config?.conditionalCompilation?.defines ?? {};
  createConditionalContext({ target: 'h5', mode: 'development', defines });
  return { defines };
}

/** Copy source ownership boundaries, not dependencies or native build outputs. */
export async function collectTypecheckFiles(root) {
  const files = new Map();
  const collect = async relative => {
    let entries;
    try { entries = await readdir(resolve(root, relative), { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    let nativeVendor;
    if (/^plugins\/[^/]+$/.test(relative)) {
      try { nativeVendor = JSON.parse(await readFile(resolve(root, relative, 'package.json'), 'utf8')).mizar?.nativeVendorDirectory; }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (nativeVendor !== undefined && (typeof nativeVendor !== 'string' || !/^[A-Za-z0-9_-]+$/.test(nativeVendor))) {
        throw new Error(`[Mizar] Invalid nativeVendorDirectory in ${relative}/package.json`);
      }
    }
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (['node_modules', '.git', 'dist'].includes(entry.name)) continue;
      // App-supplied commercial native libraries and certificates are not TS
      // sources; do not read or copy them into generated compiler projections.
      if (entry.name === nativeVendor) continue;
      const name = `${relative}/${entry.name}`;
      if (entry.isDirectory()) await collect(name);
      else if (entry.isFile()) files.set(name, await readFile(resolve(root, name)));
      else if (entry.isSymbolicLink()) throw new Error(`[Mizar] Typecheck source projection does not follow symlinks: ${name}`);
    }
  };
  for (const directory of sourceDirectories) await collect(directory);
  // Toolchain TS may import Node-side scripts with adjacent declaration
  // contracts. Mirror only top-level declarations for TS module resolution;
  // never recurse into scripts or copy executable helpers/private build inputs.
  let scriptEntries;
  try { scriptEntries = await readdir(resolve(root, 'scripts'), { withFileTypes: true }); }
  catch (error) { if (error.code !== 'ENOENT') throw error; scriptEntries = []; }
  for (const entry of scriptEntries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (!/\.d\.(?:ts|mts|cts)$/.test(entry.name)) continue;
    const name = `scripts/${entry.name}`;
    if (entry.isSymbolicLink()) throw new Error(`[Mizar] Typecheck source projection does not follow symlinks: ${name}`);
    if (entry.isFile()) files.set(name, await readFile(resolve(root, name)));
  }
  // Runtime entries import these generated files by relative path. They remain
  // under .generated in the mirror and are included only via those imports.
  await collect('.generated/lynx');
  await collect('.generated/taro');
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (entry.isFile() && (/^tsconfig(?:\..+)?\.json$/.test(entry.name) || ['mizar.config.ts', 'package.json'].includes(entry.name))) {
      files.set(entry.name, await readFile(resolve(root, entry.name)));
    }
  }
  const configs = new Set();
  const collectConfigParents = async filename => {
    if (configs.has(filename)) return;
    configs.add(filename);
    const contents = files.get(filename) ?? await readFile(resolve(root, filename));
    files.set(filename, contents);
    const parsed = ts.parseConfigFileTextToJson(filename, contents.toString('utf8'));
    if (parsed.error) throw new Error(ts.flattenDiagnosticMessageText(parsed.error.messageText, '\n'));
    const parents = parsed.config?.extends === undefined ? []
      : Array.isArray(parsed.config.extends) ? parsed.config.extends : [parsed.config.extends];
    for (const parent of parents) {
      if (typeof parent !== 'string' || (!parent.startsWith('.') && !isAbsolute(parent))) continue;
      let absolute = resolve(root, dirname(filename), parent);
      if (!/\.json$/i.test(absolute)) absolute += '.json';
      const local = relativePath(root, absolute).replaceAll('\\', '/');
      if (local.startsWith('../') || isAbsolute(local)) continue; // Preserve external config resolution.
      await collectConfigParents(local);
    }
  };
  for (const filename of [...files.keys()].filter(name => /^tsconfig(?:\..+)?\.json$/.test(name))) await collectConfigParents(filename);
  Object.defineProperty(files, 'configFiles', { value: configs });
  return files;
}

export function createTypecheckPlans(files, contexts) {
  const groups = new Map();
  let conditional = false;
  for (const context of contexts) {
    const projected = new Map();
    const config = ['mp-weixin', 'mp-alipay'].includes(context.target) ? 'tsconfig.json' : 'tsconfig.lynx.json';
    const hash = createHash('sha256').update(config);
    for (const [filename, contents] of files) {
      let value = contents;
      if (conditionalScope.test(filename) && sourceExtensions.test(filename)) {
        const source = contents.toString('utf8');
        if (mayHaveConditionalDirectives(source)) {
          const result = preprocessConditional(source, { filename, context });
          if (result) { conditional = true; value = Buffer.from(result.code); }
        }
      }
      projected.set(filename, value);
      hash.update(filename).update('\0').update(value).update('\0');
    }
    const fingerprint = hash.digest('hex');
    const existing = groups.get(fingerprint);
    if (existing) existing.contexts.push(context);
    else groups.set(fingerprint, { fingerprint, config, context, contexts: [context], files: projected,
      configFiles: files.configFiles ?? new Set([...files.keys()].filter(name => /^tsconfig(?:\..+)?\.json$/.test(name))) });
  }
  return { conditional, plans: [...groups.values()] };
}

export async function writeTypecheckProjection(root, plan) {
  const parent = resolve(root, '.generated/typecheck');
  await mkdir(parent, { recursive: true });
  const directory = await mkdtemp(resolve(parent, 'run-'));
  try {
    // A package-manager workspace link points back at the original checkout.
    // Public plugin exports must instead resolve to this target's preprocessed
    // sources, otherwise mutually exclusive component exports reappear.
    const pluginPaths = {};
    for (const [filename, contents] of plan.files) {
      if (!/^plugins\/[^/]+\/package\.json$/.test(filename)) continue;
      const manifest = JSON.parse(contents.toString('utf8'));
      if (typeof manifest.name !== 'string' || !manifest.name.startsWith('@mizar/plugin-')) continue;
      const exports = typeof manifest.exports === 'string' ? { '.': manifest.exports } : manifest.exports;
      for (const [entry, target] of Object.entries(exports ?? {})) {
        if ((entry !== '.' && !entry.startsWith('./')) || typeof target !== 'string' || !target.startsWith('./')) continue;
        const relative = relativePath(directory, resolve(directory, dirname(filename), target)).replaceAll('\\', '/');
        if (!relative.startsWith(dirname(filename) + '/') || !plan.files.has(relative)) continue;
        pluginPaths[manifest.name + (entry === '.' ? '' : entry.slice(1))] = [resolve(directory, relative)];
      }
    }
    for (const [filename, contents] of plan.files) {
      await mkdir(dirname(resolve(directory, filename)), { recursive: true });
      // Absolute in-workspace config paths must point at the projected sources,
      // not accidentally reintroduce the untouched mutually exclusive branches.
      let value = contents;
      if (plan.configFiles.has(filename)) {
        const parsed = ts.parseConfigFileTextToJson(filename, contents.toString('utf8'));
        if (!parsed.error) {
          const relocate = item => typeof item === 'string' && (item === root || item.startsWith(root + '/'))
            ? directory + item.slice(root.length)
            : Array.isArray(item) ? item.map(relocate)
            : item && typeof item === 'object' ? Object.fromEntries(Object.entries(item).map(([key, child]) => [key, relocate(child)]))
            : item;
          value = JSON.stringify(relocate(parsed.config), null, 2) + '\n';
        }
      }
      await writeFile(resolve(directory, filename), value);
    }
    if (Object.keys(pluginPaths).length > 0) {
      for (const filename of plan.configFiles) {
        const target = resolve(directory, filename);
        const parsed = ts.getParsedCommandLineOfConfigFile(target, {}, {
          ...ts.sys, onUnRecoverableConfigFileDiagnostic: diagnostic => {
            throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
          },
        });
        if (!parsed) throw new Error(`[Mizar] Cannot resolve projected config: ${filename}`);
        // Keep inherited aliases and their original base directory while adding
        // public plugin mappings, including configs that had no own paths map.
        const base = parsed.options.baseUrl ?? parsed.options.pathsBasePath ?? dirname(target);
        const inheritedPaths = Object.fromEntries(Object.entries(parsed.options.paths ?? {})
          .map(([name, entries]) => [name, entries.map(entry => resolve(base, entry))]));
        const config = JSON.parse(await readFile(target, 'utf8'));
        config.compilerOptions ??= {};
        config.compilerOptions.paths = { ...inheritedPaths, ...pluginPaths };
        await writeFile(target, JSON.stringify(config, null, 2) + '\n');
      }
    }
    if (plan.files.has('types/auto-imports.d.ts') && plan.files.has('packages/ui/src/index.ts')) {
      // Public component exports may themselves be conditional. Editor globals
      // in this private projection follow its effective catalog, not raw exports.
      await writeFile(resolve(directory, 'types/auto-imports.d.ts'), createAutoImportDeclarations(directory));
    }
    // pnpm can install a dependency only in a workspace's own node_modules (for
    // example UI's QR encoder). Keep that exact lookup boundary without copying,
    // editing or following the dependency tree while collecting source files.
    // All first-party framework imports still use the mirrored tsconfig aliases.
    for (const filename of plan.files.keys()) {
      if (!/^(?:packages|plugins)\/[^/]+\/package\.json$/.test(filename)) continue;
      const dependencyDirectory = resolve(root, dirname(filename), 'node_modules');
      let stat;
      try { stat = await lstat(dependencyDirectory); }
      catch (error) { if (error.code === 'ENOENT') continue; throw error; }
      if (!stat.isDirectory()) throw new Error(`[Mizar] Workspace node_modules must be a local directory: ${dependencyDirectory}`);
      await symlink(dependencyDirectory, resolve(directory, dirname(filename), 'node_modules'), 'dir');
    }
    return directory;
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
