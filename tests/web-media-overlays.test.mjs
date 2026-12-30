import test from 'node:test';
import assert from 'node:assert/strict';
import { createWebSystemRuntime } from '../packages/adapters/src/web-system.mjs';
import { createMediaSelectionAPI } from '../packages/core/src/media-selection.ts';
import { createCaptureAPI } from '../packages/core/src/capture.ts';

function fixture(t) {
  const listeners = new Map();
  const document = { createElement(tag) {
    return {
      style: {}, children: [], tagName: tag.toUpperCase(), ...(tag === 'input' ? { files: [] } : {}),
      setAttribute(name, value) { this[name] = value; },
      focus() { document.activeElement = this; },
      click() { this.onclick?.(); },
      append(...items) {
        for (const child of items) { child.remove(); child.parent = this; this.children.push(child); }
      },
      remove() { if (this.parent) this.parent.children = this.parent.children.filter(item => item !== this); this.parent = null; },
    };
  } };
  const body = document.body = document.createElement('body');
  const runtime = createWebSystemRuntime({
    navigator: {}, document, isSecureContext: false,
    URL: { createObjectURL: () => 'blob:test', revokeObjectURL() {} },
    addEventListener(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
    removeEventListener(name, fn) { listeners.get(name)?.delete(fn); },
  });
  t.after(() => runtime.dispose());
  const walk = node => [node, ...node.children.flatMap(walk)];
  return {
    body, runtime, document, nodes: () => walk(body),
    emit(name) { for (const fn of [...listeners.get(name) ?? []]) fn({ type: name }); },
    checkCleanup() { for (const name of ['popstate', 'hashchange', 'pagehide', 'keydown']) assert.equal(listeners.get(name)?.size ?? 0, 0, name); },
  };
}

test('H5 photo source menu respects camera availability without substituting album for camera-only', async () => {
  for (const photo of [false, true]) {
    const calls = [];
    const adapter = {
      target: 'web', getCapabilities: () => ({ operations: { chooseMedia: true }, capture: { photo } }),
      chooseMedia({ sourceType }) {
        calls.push(sourceType);
        return { files: [{ id: 'sample', path: 'blob:example', type: 'image', size: 10 }] };
      },
    };
    const api = createMediaSelectionAPI({
      adapter, capture: createCaptureAPI(adapter),
      overlay: { async showActionSheet() { calls.push('menu'); return { tapIndex: 1, cancel: false }; } },
    });
    await api.chooseMedia({ sourceType: ['camera', 'album'] });
    assert.deepEqual(calls, photo ? ['menu', ['camera']] : [['album']]);
    await api.chooseMedia({ sourceType: ['camera'] });
    assert.deepEqual(calls.at(-1), ['camera']);
    api.dispose();
  }
});

test('H5 image and PDF selectors share a secondary cancel action and retire cleanly on return', async t => {
  const f = fixture(t);
  for (const event of ['popstate', 'hashchange', 'pagehide', 'cancel']) {
    for (const op of ['chooseMedia', 'chooseFile']) {
      const image = op === 'chooseMedia';
      const result = assert.rejects(f.runtime.invoke(op, image ? { mediaType: ['image'] } : { extensions: ['pdf'] }), { code: 'CANCELLED' });
      const cancel = f.nodes().find(node => node.textContent === '取消');
      const choose = f.nodes().find(node => node.textContent?.startsWith('打开系统'));
      assert.equal(cancel.style.background, '#676D78');
      assert.equal(choose.style.background, '#D83A48');
      assert.equal(f.nodes().find(node => node.tagName === 'INPUT').accept, image ? 'image/*' : '.pdf');
      if (image) assert.ok(f.nodes().some(node => node.textContent?.includes('系统选择器中拍照')));
      f.emit('blur');
      assert.equal(f.body.children.length, 1);
      if (event === 'cancel') cancel.click(); else f.emit(event);
      assert.equal(f.body.children.length, 0);
      await result;
      f.checkCleanup();
    }
  }
});

test('H5 preview opens above an existing dialog and restores its scroll lock and focus', async t => {
  const f = fixture(t);
  const dialog = f.document.createElement('div');
  dialog.style.cssText = 'position:fixed;z-index:2147483647';
  f.body.append(dialog);
  f.body.style.overflow = 'hidden';
  dialog.focus();
  for (const event of ['close', 'popstate']) {
    await f.runtime.invoke('previewImage', { urls: ['https://example.test/photo.png'] });
    const preview = f.body.children.at(-1);
    assert.equal(preview['aria-label'], '图片预览');
    assert.match(preview.style.cssText, /z-index:2147483647\b/);
    if (event === 'close') f.nodes().find(node => node['aria-label'] === '关闭预览').click();
    else f.emit(event);
    assert.deepEqual(f.body.children, [dialog]);
    assert.equal(f.document.activeElement, dialog);
    assert.equal(f.body.style.overflow, 'hidden');
    f.checkCleanup();
  }
});
