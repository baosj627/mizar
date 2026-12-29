import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { transformSync } from 'esbuild';
import { effectScope } from 'vue';
import { createPageContext } from '../packages/vue/src/page-context-core.ts';
import { MizarError } from '../packages/core/src/errors.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
function load(name, deps = {}) {
  const source = readFileSync(resolve(root, 'packages/ui/src', name), 'utf8');
  const code = transformSync(source, { loader: 'ts', format: 'cjs' }).code;
  const module = { exports: {} };
  new Function('require', 'module', code)(key => deps[key] ?? assert.fail(key), module);
  return module.exports;
}

test('保留标签共用页面标识时，隐藏标签和已卸载组件不能借用当前页跳转', async () => {
  const page = createPageContext({ path: '/tabs', key: 'tabs' });
  page.emit('load'); page.emit('show');
  const tab = { value: true }, calls = [];
  const send = options => { calls.push(options); };
  const { usePageNavigation } = load('use-page-navigation.ts', {
    '@mizar/vue': { ...await import('vue'), usePageContext: () => page },
    '@mizar/core': { MizarError, mz: { navigateTo: send, navigateBack: send, redirectTo: send, openPage: send, switchTab: send, reLaunch: send } },
    '../../core/src/event-channel.ts': { normalizeOpenPageOptions: options => options },
    './tab-visibility.ts': { useTabVisibility: () => tab },
  });
  const component = effectScope(), nav = component.run(usePageNavigation);
  const late = Promise.resolve().then(() => nav.navigateBack());
  tab.value = false;
  await assert.rejects(late, { code: 'CANCELLED' });
  for (const action of ['navigateTo', 'redirectTo', 'reLaunch', 'switchTab', 'openPage']) {
    await assert.rejects(nav[action]({ url: '/detail' }), { code: 'CANCELLED' });
  }
  tab.value = true;
  await nav.navigateTo({ url: '/detail' });
  page.emit('hide');
  await assert.rejects(nav.navigateBack(), { code: 'CANCELLED' });
  page.emit('show');
  await nav.navigateBack();
  component.stop();
  await assert.rejects(nav.navigateBack(), { code: 'CANCELLED' });
  assert.deepEqual(calls, [{ url: '/detail', sourceKey: 'tabs' }, { delta: 1, sourceKey: 'tabs' }]);
});
