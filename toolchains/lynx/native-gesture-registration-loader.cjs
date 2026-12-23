const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const ts = require('typescript');

const sources = ['../../packages/ui/src/primitives/native-gesture-worklet.ts', '../../packages/ui/src/primitives/use-native-gesture-visual.ts'].map(file => path.resolve(__dirname, file));

function registrationStatements(code, filename) {
  const parsed = ts.createSourceFile(filename + '.js', code, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS);
  if (parsed.parseDiagnostics.length) throw new Error('Mizar: 主线程注册输出无法解析');
  const statements = [];
  for (const statement of parsed.statements) {
    if (ts.isImportDeclaration(statement)) {
      const specifier = statement.moduleSpecifier.text;
      if (!specifier.startsWith('.') || !sources.includes(path.resolve(path.dirname(filename), specifier))) throw new Error('Mizar: 主线程注册模块包含未审计依赖');
      continue;
    }
    if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression) || !ts.isIdentifier(statement.expression.expression) || statement.expression.expression.text !== 'registerWorkletInternal') throw new Error('Mizar: 主线程注册模块不得执行其他顶层语句');
    const args = statement.expression.arguments;
    if (args.length !== 3 || !ts.isStringLiteral(args[0]) || !ts.isStringLiteral(args[1]) || !ts.isFunctionExpression(args[2])) throw new Error('Mizar: 主线程注册调用格式已变化，请重新审核固定版本编译器');
    statements.push(statement.getText(parsed));
  }
  if (!statements.length) throw new Error('Mizar: 主线程注册模块缺少 worklet 实现');
  return statements.join('\n');
}

async function compileRegistrations(context) {
  const plugin = require.resolve('vue-lynx/plugin');
  const file = path.resolve(path.dirname(plugin), 'loaders/worklet-loader-mt.js');
  context.addDependency?.(file);
  const { default: mainThreadLoader } = await import(pathToFileURL(file).href);
  const chunks = [];
  for (const filename of sources) {
    context.addDependency?.(filename);
    const source = fs.readFileSync(filename, 'utf8');
    const code = await new Promise((resolve, reject) => mainThreadLoader.call({
      resourcePath: filename, resourceQuery: '', context: path.dirname(filename), rootContext: context.rootContext,
      cacheable() {}, getOptions: () => ({ ifr: false, elementTemplates: false }),
      // 不跟随 @mizar/vue 等后台模块；相对 worklet 引用必须在上方显式清单中。
      getResolve: () => async () => null,
      emitError: reject, async: () => (error, value) => error ? reject(error) : resolve(value),
    }, source));
    chunks.push(registrationStatements(code, filename));
  }
  return chunks.join('\n');
}

module.exports = function nativeGestureRegistrationLoader() {
  this.cacheable?.(true);
  const callback = this.async();
  compileRegistrations(this).then(code => callback(null, code), callback);
};
module.exports.compileRegistrations = compileRegistrations;
module.exports.registrationStatements = registrationStatements;
module.exports.sources = sources;
