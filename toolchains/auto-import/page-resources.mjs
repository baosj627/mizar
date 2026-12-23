import { parseSync, traverse } from '@babel/core';

const timers = new Set(['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout']);
const overlays = new Set(['showLoading', 'hideLoading', 'showModal', 'hideModal', 'showToast', 'on']);

/** 只重写 setup 或顶层组合函数内可确认归属的调用，服务、同名局部变量及宿主 API 保持原样。 */
export function bindPageResources(code, { filename, setup, offset, output, development, label, audit }) {
  if (!/\b(?:[sc](?:et|lear)(?:Timeout|Interval)|mz)\b/.test(code)) return false;
  const ast = parseSync(code, { filename, configFile: false, babelrc: false,
    parserOpts: { sourceType: 'module', plugins: ['typescript'], allowAwaitOutsideFunction: true } });
  const scopes = new Map();
  let factory;
  traverse(ast, {
    Program(path) { factory = path.scope.generateUidIdentifier('useMizarPageScope').name; },
    CallExpression(path) {
      const callee = path.node.callee;
      let method, timer = false;
      if (callee.type === 'Identifier' && timers.has(callee.name) && !path.scope.getBinding(callee.name)) {
        method = callee.name;
        timer = true;
      } else if (callee.type === 'MemberExpression' && !callee.computed && callee.object.name === 'mz' && overlays.has(callee.property.name)) {
        const binding = path.scope.getBinding('mz');
        if (binding && (!binding.path.isImportSpecifier() || binding.path.parent.source.value !== '@mizar/core' || binding.path.node.imported.name !== 'mz')) return;
        method = callee.property.name;
      } else return;
      const owner = setup ? path.findParent(p => p.isProgram()) : path.findParent(p => p.isFunctionDeclaration()
        && !p.node.async && /^use[A-Z]/.test(p.node.id?.name) && (p.parentPath.isProgram() || p.parentPath.isExportNamedDeclaration()));
      // 超时竞争和 Promise 结算必须有终态，不能把其唯一的 resolve/reject 定时器直接清掉。
      const settlement = timer && path.findParent(p => p.isNewExpression() && p.node.callee.name === 'Promise');
      audit?.({ method, ...path.node.loc.start, policy: !owner ? 'manual' : settlement ? 'settlement' : 'scope' });
      if (!owner || settlement) return;
      let scope = scopes.get(owner.node);
      if (!scope) {
        scope = owner.scope.generateUidIdentifier('mizarPage').name;
        scopes.set(owner.node, scope);
        const start = offset + (setup ? 0 : owner.node.body.start + 1);
        output.appendLeft(start, '\nconst ' + scope + ' = ' + factory + '(' + (development ? JSON.stringify(label) : '') + ');\n');
      }
      // 保留已有一次性回调和后台任务的时间语义，周期性刷新则仅在页面可见时运行。
      const background = method === 'setInterval' && path.node.leadingComments?.some(comment => comment.value.trim() === '@page-lifetime');
      const receiver = method === 'setTimeout' || background ? scope + '.lifetime' : scope;
      output.overwrite(offset + callee.start, offset + callee.end, receiver + '.' + method);
    },
  });
  if (!scopes.size) return false;
  output.prependRight(offset, "\nimport { usePageScope as " + factory + " } from '@mizar/ui';\n");
  return true;
}
