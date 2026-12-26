import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileScript, parse } from '@vue/compiler-sfc';
import { transformSync } from 'esbuild';
import * as Vue from 'vue';
import { createOverlayController } from '../packages/ui/src/overlays.ts';
import { createPageContext } from '../packages/vue/src/page-context-core.ts';
import { createAvatarCropController } from '../packages/ui/src/avatar-crop-controller.ts';
import { createTaskQueue } from '../packages/core/src/task-queue.ts';
import { createImageTaskRuntime } from '../packages/adapters/src/image-task.mjs';

const filename = 'packages/ui/src/MzOverlayHost.vue';
const source = readFileSync(new URL('../' + filename, import.meta.url), 'utf8');
const { content } = compileScript(parse(source, { filename }).descriptor, { id: 'overlay', inlineTemplate: true });
const code = transformSync(content, { loader: 'ts', format: 'cjs' }).code;
const tick = () => new Promise(resolve => setImmediate(resolve));
const image = id => ({ id, path: '/' + id, type: 'image', width: 512, height: 512 });
const selection = { source: image('original'), aspectRatio: 1, outputWidth: 512, quality: 80, format: 'jpeg' };

// Taro keeps hidden pages mounted. Use the actual overlay SFC and the real per-runtime
// image lock, replacing only the crop screen's drawing surface and native decoder.
function fixture() {
  const controller = createOverlayController(), reads = [], errors = [], screens = new Map();
  const tasks = createImageTaskRuntime({}, async operation => {
    await tick();
    return operation === 'getImageInfo' ? { width: 800, height: 600 } : image('preview');
  }, async () => {});
  const api = {
    createTaskQueue, releaseMedia: async () => {},
    getImageCompositionCapabilities: async () => ({ image: true, transform: true }),
    composeImage: async () => image('rotated'),
    getImageInfo: input => tasks.run('getImageInfo', input),
    compressImage: input => tasks.run('compressImage', input)
  };
  const node = tag => ({ tag, props: {}, children: [], parent: null });
  const renderer = Vue.createRenderer({
    createElement: node, createText: text => ({ ...node('#text'), text }), createComment: text => ({ ...node('#comment'), text }),
    setText(target, text) { target.text = text; }, setElementText(target, text) { target.text = text; target.children = []; },
    parentNode: target => target.parent,
    nextSibling(target) { const children = target.parent?.children ?? []; return children[children.indexOf(target) + 1] ?? null; },
    insert(target, parent, anchor = null) { if (target.parent) target.parent.children.splice(target.parent.children.indexOf(target), 1); target.parent = parent; const index = anchor ? parent.children.indexOf(anchor) : -1; if (index < 0) parent.children.push(target); else parent.children.splice(index, 0, target); },
    remove(target) { if (target.parent) target.parent.children.splice(target.parent.children.indexOf(target), 1); target.parent = null; },
    patchProp(target, name, _old, value) { target.props[name] = value; },
  });
  function mount(page) {
    const key = page?.key ?? 'shell';
    const crop = Vue.defineComponent({
      props: ['screen', 'controller'],
      setup({ screen }) {
        reads.push(key);
        const editor = createAvatarCropController(api, () => ({ aspectRatio: 1, interactiveTransforms: true }), {
          error: event => errors.push(event.error.message)
        });
        screens.set(key, editor);
        void editor.setSource(screen.source);
        Vue.onBeforeUnmount(() => {
          controller.cancelMediaCrop(screen.id);
          void editor.dispose();
        });
        return () => null;
      }
    });
    const module = { exports: {} };
    const modules = {
      vue: Vue, '@mizar/vue': { ...Vue, useOptionalPageContext: () => page },
      '@mizar/ui-platform': {}, './use-ui-animation.ts': { useUiAnimation() {} },
      './MzMediaCropScreen.vue': crop
    };
    Function('module', 'exports', 'require', code)(module, module.exports, name => modules[name] ?? {});
    const app = renderer.createApp(module.exports.default, { controller });
    app.mount(node('root'));
    return app;
  }
  async function ready() { await Vue.nextTick(); await tick(); await tick(); await tick(); }
  return { controller, reads, errors, screens, mount, ready };
}

test('小程序保留前页时仅栈顶页首次读取头像，隐藏页卸载不取消裁剪', async () => {
  const f = fixture();
  const account = createPageContext({ key: 'account', path: '/pages/list' });
  account.emit('show');
  const first = f.mount(account);
  account.emit('hide');
  const profile = createPageContext({ key: 'profile', path: '/pages/editor' });
  const second = f.mount(profile);
  profile.emit('show');
  const result = f.controller.provider.showMediaCrop(selection);
  const settled = result.catch(error => error.code);
  await f.ready();
  try {
    assert.deepEqual(f.errors, []);
    assert.deepEqual(f.reads, ['profile']);
    const editor = f.screens.get('profile');
    assert.equal(editor.snapshot().status, 'ready');
    assert.equal(await editor.rotate(), true);
    assert.equal(editor.snapshot().rotation, 90);
    const id = f.controller.getSnapshot().mediaCrop.id;
    first.unmount();
    assert.equal(f.controller.confirmMediaCrop(image('output'), id), true);
    assert.deepEqual(await settled, image('output'));
  } finally { second.unmount(); f.controller.provider.dispose(); }
});

test('应用级单宿主仍能裁剪，取消后再次选图不受旧实例影响', async () => {
  const f = fixture(), shell = f.mount();
  try {
    for (let i = 0; i < 2; i++) {
      const result = f.controller.provider.showMediaCrop(selection);
      await f.ready();
      assert.equal(f.screens.get('shell').snapshot().status, 'ready');
      f.controller.cancelMediaCrop(f.controller.getSnapshot().mediaCrop.id);
      await assert.rejects(result, { code: 'CANCELLED' });
      await Vue.nextTick();
    }
    assert.deepEqual(f.reads, ['shell', 'shell']);
    assert.deepEqual(f.errors, []);
  } finally { shell.unmount(); f.controller.provider.dispose(); }
});

test('当前页退出裁剪只取消自己的请求，原页重显时可以重新选图', async () => {
  const f = fixture();
  const page = createPageContext({ key: 'profile', path: '/pages/editor' });
  page.emit('show');
  const host = f.mount(page);
  try {
    for (const event of ['hide', 'unload']) {
      const result = f.controller.provider.showMediaCrop(selection);
      await f.ready();
      assert.equal(f.screens.get('profile').snapshot().status, 'ready');
      page.emit(event);
      assert.equal(f.controller.getSnapshot().mediaCrop, null);
      await assert.rejects(result, { code: 'CANCELLED' });
      if (event === 'hide') page.emit('show');
    }
    assert.deepEqual(f.reads, ['profile', 'profile']);
    assert.deepEqual(f.errors, []);
  } finally { host.unmount(); f.controller.provider.dispose(); }
});
