import test from 'node:test';
import assert from 'node:assert/strict';
import { addUnit, toStyle } from '../packages/ui-compat/src/uview/libs/util.ts';
import { Vue, controls, one, tick } from './compat-controls-fixture.mjs';

const nodes = root => [root, ...root.children.flatMap(nodes)];
const event = () => ({ stopPropagation() {}, preventDefault() {} });

// 挂载真实弹窗和表单控件，只替换原生传送层、滚动容器和装饰节点。
function setup(t, platform = 'taro') {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stub = tag => ({ __esModule: true, default: tag });
  const modules = {
    '@mizar/ui': { MzRootPortal: 'portal' },
    '../../runtime': { $u: { addUnit, toStyle } },
    '../../../primitives/MzCompatScroll.vue': stub('scroll'),
    '../u-button/u-button.vue': stub('button'),
    '../u-icon/u-icon.vue': stub('icon'),
    '../u-mask/u-mask.vue': stub('mask'),
  };
  const h = controls(platform, { modules });
  const settle = async () => {
    await tick();
    t.mock.timers.tick(500);
    await tick();
  };
  const back = () => nodes(h.root).find(el => el.tag === 'portal').props['back-handler']();
  const component = type => h.component(`../../ui-compat/src/uview/components/u-${type}/u-${type}`);
  return { ...h, component, settle, back };
}

for (const platform of ['lynx', 'taro']) {
  test(`${platform}：父级切换弹窗不清空表单，退场中返回和重复点击只关闭一次`, async t => {
    const h = setup(t, platform), Popup = h.component('popup');
    const visible = Vue.ref(false), updates = [], lifecycle = [];
    let draft = '00123';
    h.mountNativePage(() => Vue.h(Popup, {
      modelValue: visible.value, mode: 'center', duration: 100,
      'onUpdate:modelValue': value => {
        updates.push(value);
        if (!value) draft = '';
        visible.value = value;
      },
      onOpen: () => lifecycle.push('open'), onClose: () => lifecycle.push('close'),
    }));
    t.after(() => h.stop());
    visible.value = true; await h.settle();
    visible.value = false; await h.settle();
    assert.deepEqual(lifecycle, ['open', 'close']);
    assert.deepEqual(updates, []);
    visible.value = true; await h.settle();
    visible.value = false; await tick();
    h.back(); await h.settle();
    assert.deepEqual(updates, []);
    assert.equal(draft, '00123');
    visible.value = true; await h.settle();
    const tap = one(h.root, 'u-drawer').props.onTap;
    tap(event()); tap(event()); h.back();
    await h.settle();
    assert.equal(draft, '');
    assert.deepEqual(updates, [false]);
    assert.deepEqual(lifecycle, ['open', 'close', 'open', 'close', 'open', 'close']);
  });
}

for (const type of ['picker', 'select', 'calendar']) {
  test(`${type}：父级收起不回写，确认和主动返回分别只回写一次`, async t => {
    const h = setup(t), Control = h.component(type);
    const visible = Vue.ref(true), updates = [], inputs = [], confirmed = [];
    const options = type === 'picker' ? { mode: 'selector', range: ['甲', '乙'] } :
      type === 'select' ? { list: [{ label: '甲', value: 'a' }, { label: '乙', value: 'b' }] } : { defaultDate: '2026-01-01' };
    h.mountNativePage(() => Vue.h(Control, {
      ...options, modelValue: visible.value,
      'onUpdate:modelValue': value => { updates.push(value); visible.value = value; },
      ...(type === 'calendar' ? { onInput: v => inputs.push(v), onChange: v => confirmed.push(v) }
        : { onConfirm: v => confirmed.push(v) }),
    }));
    t.after(() => h.stop());
    await h.settle();
    visible.value = false; await h.settle();
    assert.equal(one(h.root, 'u-drawer'), undefined);
    assert.deepEqual(updates, []);
    assert.deepEqual(inputs, []);
    visible.value = true; await h.settle();
    const confirm = type === 'picker' ? one(h.root, 'u-btn-picker--primary') :
      type === 'select' ? nodes(h.root).filter(n => n.props.class === 'u-select__header__btn')[1] :
        nodes(one(h.root, 'u-calendar__bottom__btn')).find(n => n.tag === 'button');
    const press = () => type === 'calendar' ? confirm.props.onClick() : confirm.props.onTap(event());
    press(); await tick();
    press(); await h.settle();
    assert.equal(confirmed.length, 1);
    assert.deepEqual(updates, [false]);
    assert.deepEqual(inputs, type === 'calendar' ? [false] : []);
    visible.value = true; await h.settle();
    h.back(); await h.settle();
    assert.deepEqual(updates, [false, false]);
    assert.equal(confirmed.length, 1);
  });
}
