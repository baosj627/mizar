import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

// 从发行目录（模块裁剪和 JS 文件名转换之后）合并 document 启动代码。
// 开发监听、Worker 独立入口，以及首次使用才会导入的 SDK 都保留原生命周期。
export async function bundleH5Startup(output) {
  const entry = join(output, 'index.html'), html = await readFile(entry, 'utf8');
  const starts = [...html.matchAll(/<!-- MIZAR_H5_STARTUP -->\s*<script type="module">([\s\S]*?)<\/script>/g)];
  if (starts.length !== 1) throw new Error('Expected exactly one H5 startup entry');
  const filename = 'runtime/web-startup.js';
  const result = await build({
    stdin: { contents: starts[0][1], resolveDir: output, sourcefile: 'web-startup-entry.js' },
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
  await writeFile(join(output, filename), result.outputFiles[0].contents);
  await writeFile(entry, html.replace(starts[0][0], () => '<script type="module" src="./' + filename + '"></script>'));
}
