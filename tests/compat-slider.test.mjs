import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compileStyle, parse } from '@vue/compiler-sfc';
import postcss from 'postcss';
import { addUnit, toStyle } from '../packages/ui-compat/src/uview/libs/util.ts';
import { Vue, controls, one, tick } from './compat-controls-fixture.mjs';

test('微信兼容滑块仅凭透传的类名即可把圆点居中定位到进度末端', async t => {
  const filename = 'packages/ui-compat/src/uview/components/u-slider/u-slider.vue';
  const source = readFileSync(new URL('../' + filename, import.meta.url), 'utf8');
  const [style] = parse(source, { filename }).descriptor.styles;
  const css = compileStyle({ source: style.content, scoped: style.scoped, filename, id: 'data-v-abc123' });
  assert.deepEqual(css.errors, []);
  const rules = new Map();
  postcss.parse(css.code).walkRules(rule => {
    assert.match(rule.selector, /^\.u-slider__[\w-]+$/);
    rules.set(rule.selector, Object.fromEntries(rule.nodes.map(d => [d.prop, d.value])));
  });
  // 使用实际的 MzCompatView，验证经过微信属性、尺寸转换后的节点。
  const h = controls('taro', { modules: { '../../runtime': { $u: { addUnit, toStyle } } } });
  const Slider = h.component('../../ui-compat/src/uview/components/u-slider/u-slider');
  const value = Vue.ref(0), trackWidth = 458;
  const touch = n => ({ detail: { x: trackWidth * 0.5 * n / 100 } }); // 未测量时按默认 0.5px/rpx 换算
  h.mountNativePage(() => Vue.h(Slider, {
    modelValue: value.value, blockWidth: 48, height: 10, trackWidth,
    'onUpdate:modelValue': n => { value.value = n; },
  }));
  t.after(() => h.stop());
  await tick();
  const track = one(h.root, 'u-slider').props;
  const styles = el => ({ ...rules.get('.' + el.props.class), ...el.props.style });
  for (const n of [0, 18, 100]) {
    track.onTouchstart(touch(value.value));
    track.onTouchmove(touch(n));
    track.onTouchend({});
    await tick();
    assert.equal(value.value, n);
    assert.ok(one(h.root, 'u-slider__track'), '细轨和手势区域应分开渲染');
    const rail = styles(one(h.root, 'u-slider__track'));
    const gap = styles(one(h.root, 'u-slider__gap'));
    const wrap = styles(one(h.root, 'u-slider__button-wrap'));
    const thumb = styles(one(h.root, 'u-slider__button'));
    assert.deepEqual([gap.width, gap.position, gap.overflow], [n + '%', 'relative', 'visible']);
    assert.ok(one(h.root, 'u-slider__button-wrap').parent === one(h.root, 'u-slider'));
    assert.deepEqual([wrap.position, wrap.left, wrap.top, wrap.transform], ['absolute', n + '%', '50%', 'translate(-50%, -50%)']);
    assert.deepEqual([rail.position, rail.left, rail.right, rail.top, rail.transform], ['absolute', '0', '0', '50%', 'translateY(-50%)']);
    assert.equal(track.style.height, thumb.height);
    assert.match(rail.height, /\* 10\)$/);
    assert.equal(gap.height, rail.height);
    assert.match(thumb.width, /\* 48\)$/);
    assert.deepEqual([wrap.width, wrap.height, thumb.height], Array(3).fill(thumb.width));
    assert.equal(thumb['border-radius'], '999px');
  }
});

test('App 兼容滑块从零拖动：触摸区域与细轨分开，禁用时保留完整圆点且不接收拖动', async t => {
  const h = controls('lynx', { appPlatform: 'android', modules: { '../../runtime': { $u: { addUnit, toStyle } } } });
  const Slider = h.component('../../ui-compat/src/uview/components/u-slider/u-slider');
  const disabled = Vue.ref(true), value = Vue.ref(0);
  h.mountNativePage(() => Vue.h(Slider, {
    disabled: disabled.value, modelValue: value.value, blockWidth: 48, height: 10, trackWidth: 400,
    customStyle: { minHeight: '72rpx' }, 'onUpdate:modelValue': n => { value.value = n; },
  }));
  t.after(() => h.stop());
  await tick();
  const root = one(h.root, 'u-slider'), thumb = one(h.root, 'u-slider__button-wrap');
  assert.ok(thumb.parent === root, '滑块圆点不能放在零宽的进度条内');
  assert.equal(thumb.props.style.left, '0%');
  assert.equal(root.props.style.opacity, undefined);
  assert.equal(thumb.props.style.height, '24px');
  assert.equal(root.props.style['min-height'], '36px');
  assert.equal(one(h.root, 'u-slider__track').props.style.height, '5px');
  for (const locked of [true, false]) {
    disabled.value = locked; await tick();
    assert.equal(thumb.props.style.opacity, locked ? '0.5' : '1');
    root.props.onTouchstart({ touches: [{ clientX: 70 }] });
    root.props.onTouchmove({ touches: [{ clientX: 106 }] });
    root.props.onTouchend({}); await tick();
    assert.equal(value.value, locked ? 0 : 18);
    assert.equal(thumb.props.style.left, value.value + '%');
    assert.equal(one(h.root, 'u-slider__gap').props.style.width, thumb.props.style.left);
  }
});
