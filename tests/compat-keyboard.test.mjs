import test from 'node:test';
import assert from 'node:assert/strict';
import { createKeyboardController } from '../packages/ui/src/keyboard.ts';
import { controls, Vue, tick } from './compat-controls-fixture.mjs';

test('微信自管键盘：两种聚焦时序都保留完整遮挡高度，缩窗、失焦或离页后不再占位', async t => {
  let subscriptions = 0;
  const modules = { mz: { async onKeyboardHeightChange() { subscriptions++; return () => {}; } } };
  const h = controls('taro', { modules });
  const keyboard = createKeyboardController();
  const ui = h.module('keyboard-context');
  modules['@mizar/ui'] = ui;
  const { useKeyboardInset } = h.module('../../ui-compat/src/use-keyboard-inset');
  const active = Vue.ref(true);
  let composer, shows = 0;
  const Input = { setup() {
    composer = useKeyboardInset({ platforms: ['mp-weixin'], isActive: () => active.value, onKeyboardShow: () => shows++ });
    return () => null;
  } };
  const Host = { setup() { ui.provideKeyboardContext(keyboard); return () => Vue.h(Input); } };
  const page = h.mountNativePage(() => Vue.h(Host));
  t.after(() => h.stop());
  assert.equal(subscriptions, 0, '应复用页面键盘快照，不能另行注册系统监听');
  const resize = (height, viewportResized = false) => keyboard.update({ height, viewportResized, duration: 0 });
  resize(310);
  assert.equal(composer.inset.value, 0);
  composer.onFocus();
  assert.equal(composer.inset.value, 310);
  await Vue.nextTick();
  resize(280);
  assert.equal(composer.inset.value, 280);
  await Vue.nextTick();
  assert.equal(shows, 1);
  resize(280, true);
  assert.equal(composer.inset.value, 0);
  composer.onBlur();
  resize(0);
  composer.onFocus();
  resize(300);
  assert.equal(composer.inset.value, 300);
  composer.onBlur();
  assert.equal(composer.inset.value, 0);
  composer.onFocus();
  active.value = false;
  active.value = true;
  assert.equal(composer.inset.value, 0);
  composer.onFocus();
  page.emit('hide');
  page.emit('show');
  assert.equal(composer.inset.value, 0);
});

function input(initial) {
  const h = controls('taro'), props = Vue.reactive(initial);
  const Input = h.component('../../ui-compat/src/uview/components/u-input/u-input');
  h.mountNativePage(() => Vue.h(Input, { ...props }));
  const find = el => ['textarea', 'input'].includes(el.tag) ? el : el.children.map(find).find(Boolean);
  return { props, input: find(h.root), stop: h.stop };
}

test('微信 UInput：表单默认自动上推，聊天可关闭上推和完成栏并保留发送键', async t => {
  const area = input({ type: 'textarea', confirmType: 'send' });
  t.after(area.stop);
  assert.equal(area.input.props['adjust-position'], true);
  assert.equal(area.input.props['show-confirm-bar'], true);
  area.props.adjustPosition = false;
  area.props.showConfirmbar = false;
  await tick();
  assert.equal(area.input.props['adjust-position'], false);
  assert.equal(area.input.props['show-confirm-bar'], false);
  assert.equal(area.input.props['confirm-type'], 'send');
  const single = input({ adjustPosition: false });
  t.after(single.stop);
  assert.equal(single.input.props['adjust-position'], false);
  assert.equal(single.input.props['show-confirm-bar'], undefined);
});
