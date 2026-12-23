import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const targets = ['h5', 'mp-weixin', 'mp-alipay', 'app'];

// DevTools keeps all scripts when only a subset of platforms is enabled.
export function enabledTargets(pkg) {
  const configured = Object.hasOwn(pkg, 'mizarDevTools');
  const meta = pkg.mizarDevTools;
  const list = configured ? meta?.platforms : targets.filter(key => pkg.scripts?.['dev:' + key]);
  if ((configured && meta?.schema !== 1) || !Array.isArray(list) || !list.length
      || list.some(key => !targets.includes(key) || !pkg.scripts?.['dev:' + key])) {
    throw new Error('请检查 package.json 的 mizarDevTools.platforms 和 dev:* 脚本。');
  }
  return [...new Set(list)];
}

function overview() {
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  const platforms = enabledTargets(pkg);
  console.log('Mizar · ' + (pkg.mizarDevTools?.platforms ? 'DevTools 已选平台' : '按开发脚本推断可用目标'));
  for (const key of platforms) {
    for (const platform of key === 'app' ? ['android', 'ios', 'harmony'] : ['']) {
      const flags = platform ? ' --platform ' + platform : '';
      console.log((platform || key) + ': pnpm dev:' + key + flags + '  ·  pnpm typecheck --target ' + key + flags);
    }
  }
  console.log('路由：mizar.config.ts → pages[].source（相对 src/pages/）；启动：src/main.ts；插件：src/plugins.ts');
  console.log('规则：AGENTS.md → .agents/skills/mizar-dev/SKILL.md');
  console.log('安装依赖后按名称查公开接口：pnpm ai:context mz.request MzScroll usePageNavigation');
}

function location(node) {
  const file = node.getSourceFile();
  const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
  return relative(root, file.fileName).replaceAll('\\', '/') + ':' + line;
}

function source(ts, path) {
  const file = resolve(root, path);
  return ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
}

// Follow the public UI barrel, including the two renderer implementations.
function uiFiles(ts, file, name) {
  const entry = source(ts, file).statements.find(node =>
    ts.isExportDeclaration(node) && node.exportClause && ts.isNamedExports(node.exportClause)
    && node.exportClause.elements.some(item => item.name.text === name));
  const spec = entry?.moduleSpecifier?.text;
  if (spec === '@mizar/ui-platform') {
    return ['lynx', 'taro'].flatMap(target => uiFiles(ts, 'packages/ui/src/' + target + '.ts', name));
  }
  if (spec?.startsWith('.')) {
    const path = resolve(root, dirname(file), spec);
    if (existsSync(path)) return [relative(root, path).replaceAll('\\', '/')];
  }
  return [entry ? location(entry) : file];
}

function autoImportFiles(ts, pkg, name) {
  if (pkg === '@mizar/ui' || pkg === '@mizar/ui-compat') {
    return uiFiles(ts, pkg.replace('@mizar/', 'packages/') + '/src/index.ts', name);
  }
  if (pkg === '@mizar/vue') {
    for (const file of ['page-context', 'page-share']) {
      const match = source(ts, 'packages/vue/src/' + file + '.ts').statements
        .find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
      if (match) return [location(match)];
    }
    return ['packages/vue/src/lynx.ts', 'packages/vue/src/taro.ts'];
  }
  if (pkg === '@mizar/core') return ['packages/core/src/index.ts'];
  const entry = pkg.replace('@mizar/plugin-', 'plugins/') + '/src/index.ts';
  return existsSync(resolve(root, entry)) ? uiFiles(ts, entry, name) : ['plugins/'];
}

async function lookup(names) {
  const { default: ts } = await import('typescript');
  const { getAutoImportCatalog } = await import('../toolchains/auto-import/catalog.mjs');
  const imports = new Map(Object.entries(getAutoImportCatalog(root))
    .flatMap(([pkg, values]) => values.map(name => [name, pkg])));
  // Resolve inherited and overloaded methods, not just text in the Mizar interface.
  const path = resolve(root, 'packages/core/src/types.ts');
  const program = ts.createProgram([path], {
    module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.ESNext, strict: true, types: [], skipLibCheck: true,
  });
  const checker = program.getTypeChecker();
  const api = program.getSourceFile(path).statements
    .find(node => ts.isInterfaceDeclaration(node) && node.name.text === 'Mizar');
  const methods = checker.getTypeAtLocation(api).getProperties();
  const symbols = new Map(methods.map(method => ['mz.' + method.name, method]));
  for (const name of names) {
    const method = symbols.get(name);
    if (method) {
      const type = checker.getTypeOfSymbolAtLocation(method, api);
      const signatures = type.getCallSignatures();
      for (const signature of signatures) {
        console.log(name + checker.signatureToString(signature, undefined, ts.TypeFormatFlags.NoTruncation));
        console.log('  ' + location(signature.getDeclaration() ?? method.declarations[0]));
      }
      if (!signatures.length) console.log(name + ': ' + checker.typeToString(type), location(method.declarations[0]));
    } else if (imports.has(name)) {
      const pkg = imports.get(name);
      console.log(name + ' · ' + pkg + '（src/ 自动导入）', ...autoImportFiles(ts, pkg, name));
    } else {
      const part = name.toLowerCase().replace(/^mz\.?/, '');
      const hits = [...symbols.keys(), ...imports.keys()].filter(s => s.toLowerCase().includes(part));
      console.error('未在 mz 接口或自动导入表中找到 ' + name, ...hits.slice(0, 8));
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  try {
    if (args.length) await lookup(args);
    else overview();
  } catch (error) {
    // Filesystem and JSON errors can include absolute paths or local configuration values.
    if (error.code === 'ERR_MODULE_NOT_FOUND') console.error('缺少依赖，请先执行 pnpm install --frozen-lockfile。');
    else if (args.length) console.error('查询失败，请检查框架源码和自动导入配置。');
    else console.error('无法读取平台配置，请检查 package.json 的格式、mizarDevTools.platforms 和 dev:* 脚本。');
    process.exitCode = 1;
  }
}
