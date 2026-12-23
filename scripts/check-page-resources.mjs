import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@vue/compiler-sfc';
import MagicString from 'magic-string';
import { bindPageResources } from '../toolchains/auto-import/page-resources.mjs';
import { createCheckContexts, readConditionalConfiguration } from '../toolchains/conditional/typecheck-projection.mjs';
import { preprocessConditional } from '../toolchains/conditional/transform.mjs';

const root = fileURLToPath(new URL('../src/', import.meta.url));
const counts = {}, review = [];
const { defines } = await readConditionalConfiguration(resolve(root, '..'));
const contexts = createCheckContexts({ defines });
let files = 0, covered = 0;
for (const folder of ['pages', 'components']) {
  const base = resolve(root, folder);
  if (!existsSync(base)) continue;
  for (const name of readdirSync(base, { recursive: true }).sort()) {
    if (!/\.(vue|ts|m?js)$/.test(name) || name.endsWith('.d.ts')) continue;
    const filename = resolve(base, name), source = readFileSync(filename, 'utf8');
    files++;
    const seen = new Set(), variants = new Set();
    for (const context of contexts) {
      const cut = preprocessConditional(source, { filename, context })?.code ?? source;
      if (variants.has(cut)) continue;
      variants.add(cut);
      const block = name.endsWith('.vue') ? parse(cut, { filename }).descriptor.scriptSetup : undefined;
      const code = block?.content ?? cut;
      if (name.endsWith('.vue') && !block) continue;
      const lines = code.split('\n');
      if (bindPageResources(code, {
        setup: !!block, filename, offset: 0, output: new MagicString(code),
        audit({ policy, method, line, column }) {
          const key = [policy, method, line, column].join(':');
          if (seen.has(key)) return;
          seen.add(key);
          if (policy === 'scope') counts[method] = (counts[method] ?? 0) + 1;
          else {
            const reason = lines[line - 2]?.match(/^\s*\/\/\s*@page-owned\s+(.+\S)\s*$/)?.[1];
            review.push([folder + '/' + name, line + (block?.loc.start.line ?? 1) - 1, method, policy, reason]);
          }
        },
      })) seen.add('covered');
    }
    if (seen.has('covered')) covered++;
  }
}
console.log('[Mizar] 源文件', files, '自动托管文件', covered, '调用点（各端合并去重）', counts);
for (const [file, line, method, policy, reason] of review) {
  console.log(file + ':' + line, method, policy === 'settlement' ? '异步结算' : '手动管理', reason || '未声明资源归属');
}
const unknown = review.filter(entry => !entry[4]).length;
console.log('[Mizar] 显式管理调用点', review.length - unknown, '未声明归属', unknown);
if (unknown) {
  console.error('[Mizar] 请使用页面作用域，或在调用上一行用 // @page-owned 说明持有者和释放条件。');
  process.exitCode = 1;
}
