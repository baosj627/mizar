import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { lstat, readFile, readdir, realpath, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

const filename = 'runtime/web-startup.js';
const ordinary = info => info.isFile() && info.nlink === 1;
const version = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16);

// 仅清理本次入口确实合并的直属文件；Worker、其余独立入口和按需加载的模块
// 仍从原地址加载。对保留文件递归追踪相对引用（含再导出、URL 和动态导入）。
async function pruneStartupCopies(output, metafile) {
  const removable = new Map(), references = new Map();
  const emitted = metafile.outputs[filename]?.inputs ?? {};
  for (const [file, input] of Object.entries(metafile.inputs)) {
    if (!/^runtime\/[\w-]+\.js$/.test(file) || !emitted[file]?.bytesInOutput
      || file === filename || file === 'runtime/web-runtime.js') continue;
    const info = await lstat(join(output, file));
    if (ordinary(info) && info.size === input.bytes) removable.set(file, info);
  }
  if (!removable.size) return;

  // 外部入口可能来自其它 HTML、插件或独立脚本；匹配文件名而非只认 import，
  // 宁可保留同名文件。无法穷举的间接加载不做裁剪。
  const retained = new Set();
  async function visit(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name), file = relative(output, path).split(sep).join('/');
      if (entry.isSymbolicLink()) return false;
      if (entry.isDirectory()) { if (!await visit(path)) return false; continue; }
      if (!entry.isFile() || !/\.(?:[cm]?js|html?|json|css|bundle)$/i.test(file)) continue;
      const source = await readFile(path, 'utf8');
      // 第三方引擎内部拆包不由 runtime 提供；仍扫描它们对宿主的显式引用。
      if (!/^(?:vendor\/web-core\/|vendor\/svga\.min\.js$|plugins\/wildfire-engine\/|main\.web\.bundle$)/.test(file)) {
        if (/\b(?:import|(?:Shared)?Worker|importScripts)\s*\((?!\s*["'][^"'\\%]*["']\s*[,)])/.test(source)
          || /(?:\.{1,2}\/|runtime\/)[^"'\\\s]*[%\\]/.test(source)) return false;
      }
      const targets = removable.has(file) ? new Set() : retained;
      for (const [, name] of source.matchAll(/([\w-]+\.js)\b/g)) {
        const target = 'runtime/' + name;
        if (removable.has(target)) targets.add(target);
      }
      if (removable.has(file)) references.set(file, targets);
    }
    return true;
  }
  if (!await visit(output)) return;
  // Set 迭代也会遍历新加入的节点，循环依赖只访问一次。
  for (const file of retained) for (const dependency of references.get(file) ?? []) retained.add(dependency);
  const runtime = join(output, 'runtime');
  for (const [file, before] of removable) {
    if (retained.has(file) || await realpath(runtime) !== runtime) continue;
    const path = join(output, file), current = await lstat(path);
    if (ordinary(current) && current.ino === before.ino && current.ctimeMs === before.ctimeMs) await unlink(path);
  }
}

// 从发行目录（模块裁剪和 JS 文件名转换之后）合并 document 启动代码。
// 开发监听、Worker 独立入口，以及首次使用才会导入的 SDK 都保留原生命周期。
export async function bundleH5Startup(output) {
  if (!(await lstat(output)).isDirectory()) throw new Error('Invalid H5 output directory');
  output = await realpath(output);
  if (!(await lstat(join(output, 'runtime'))).isDirectory() || !ordinary(await lstat(join(output, 'index.html')))) {
    throw new Error('Invalid H5 startup paths');
  }
  const existing = await lstat(join(output, filename)).catch(error => { if (error.code !== 'ENOENT') throw error; });
  if (existing && !ordinary(existing)) throw new Error('Invalid H5 startup output');
  const entry = join(output, 'index.html'), html = await readFile(entry, 'utf8');
  const starts = [...html.matchAll(/<!-- MIZAR_H5_STARTUP -->\s*<script type="module">([\s\S]*?)<\/script>/g)];
  if (starts.length !== 1) throw new Error('Expected exactly one H5 startup entry');
  // 先更新程序包引用，再对最终启动脚本取版本；只刷新 HTML 就能逐层避开旧缓存。
  const bundle = join(output, 'main.web.bundle');
  const reference = "new URL('./main.web.bundle', document.baseURI)";
  if (starts[0][1].split(reference).length !== 2 || !ordinary(await lstat(bundle))) {
    throw new Error('Expected exactly one local H5 bundle entry');
  }
  const bundleVersion = version(await readFile(bundle));
  const contents = starts[0][1].replace(reference, `new URL('./main.web.bundle?v=${bundleVersion}', document.baseURI)`);
  const result = await build({
    absWorkingDir: output, metafile: true,
    stdin: { contents, resolveDir: output, sourcefile: 'web-startup-entry.js' },
    outfile: join(output, filename), bundle: true, platform: 'browser', target: 'es2022',
    format: 'esm', minify: true, legalComments: 'inline', write: false,
    plugins: [{ name: 'keep-lazy-web-imports', setup(builder) {
      // 发行 runtime 中的相对动态导入仍以 runtime/ 为基准。不要提前内联可选能力。
      builder.onResolve({ filter: /.*/ }, args => {
        if (args.kind !== 'dynamic-import') return;
        const path = /^\.\.?\//.test(args.path)
          ? './' + relative(dirname(join(output, filename)), resolve(args.resolveDir, args.path)).split(sep).join('/')
          : args.path;
        return { path, external: true };
      });
    } }],
  });
  const startup = result.outputFiles[0].contents;
  await writeFile(join(output, filename), startup);
  await writeFile(entry, html.replace(starts[0][0], () => `<script type="module" src="./${filename}?v=${version(startup)}"></script>`));
  await pruneStartupCopies(output, result.metafile);
}
