import { createTaroNativeScrollTestModule } from './taro-native-scroll-port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import * as Vue from 'vue';
import { parse, compileScript } from '@vue/compiler-sfc';
import ts from 'typescript';
import { createConditionalContext, preprocessConditional } from '../toolchains/conditional/transform.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dependencyRequire = createRequire(import.meta.url);
const hasAlipayTarget = !!JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts?.['build:mp-alipay'];
function targetTest(target, title, run) {
  return test(title, { skip: target === 'mp-alipay' && !hasAlipayTarget ? 'This consumer has no Alipay conditional build target.' : false }, run);
}
const tick = async () => { for (let i = 0; i < 8; i++) await Vue.nextTick(); };
const isCustomElement = tag => ['view', 'text', 'image', 'input', 'textarea', 'x-input', 'x-textarea'].includes(tag);
function harness(target, kind, initial = { modelValue: '' }, platform = 'Android') {
  const cache = new Map(), commands = [], events = [];
  const miniProgram = target.startsWith('mp-');
  let systemReads = 0;
  function load(filename) {
    if (cache.has(filename)) return cache.get(filename);
    let source = fs.readFileSync(filename, 'utf8');
    const result = preprocessConditional(source, { filename, context: createConditionalContext({ target, mode: 'production' }) });
    source = typeof result === 'string' ? result : result?.code ?? source;
    if (filename.endsWith('.vue')) source = compileScript(parse(source, { filename, templateParseOptions: { isCustomElement } }).descriptor, {
      id: kind, inlineTemplate: true, fs: { fileExists: fs.existsSync, readFile: file => fs.readFileSync(file, 'utf8') },
      templateOptions: { compilerOptions: { isCustomElement } },
    }).content;
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const module = { exports: {} }; cache.set(filename, module.exports);
    vm.runInNewContext(code, { module, exports: module.exports, console, setTimeout, clearTimeout,
      require: name => {
        if (name.endsWith('/taro-native-scroll.ts')) return createTaroNativeScrollTestModule();
        if (name === '@tarojs/taro') {
          assert.ok(miniProgram, 'App/H5 must not import the Taro input mode adapter');
          return { default: {
            getEnv: () => target === 'mp-alipay' ? 'ALIPAY' : 'WEAPP',
            getSystemInfoSync: () => { systemReads++; return { platform }; },
          } };
        }
        if (name === '@tarojs/shared') return dependencyRequire(name);
        if (name === '@mizar/core') return load(path.join(root, 'packages/core/src/errors.ts'));
        if (name === 'vue' || name === '@mizar/vue') return Vue;
        if (name.endsWith('/use-rpx-renderer.ts')) return { useRpxRenderer: () => ({ attrs: value => value }) };
        if (name.endsWith('/use-navigation-event.ts')) return { useNavigationEvent: () => action => action() };
        if (name.endsWith('/taro-scroll-query.ts')) return { queryTaroRects: () => Promise.resolve([]) };
        return load(path.resolve(path.dirname(filename), path.extname(name) ? name : name + '.ts'));
      },
    }, { filename });
    return module.exports;
  }
  const nodes = [];
  const node = (tag, text = '') => ({ tag, text, value: '', props: {}, children: [], parent: null });
  const renderer = Vue.createRenderer({
    createElement(tag) {
      const item = node(tag); nodes.push(item);
      if (!miniProgram) item.invoke = call => ({ exec() { commands.push(call.params?.value); item.value = call.params?.value; call.success?.(); } });
      return item;
    }, createText: text => node('#text', text), createComment: text => node('#comment', text),
    setText: (item, text) => { item.text = text; }, setElementText: (item, text) => { item.text = text; },
    patchProp(item, key, old, value) { item.props[key] = value; if (key === 'value') item.value = value; },
    insert(item, parent, anchor = null) {
      if (item.parent) item.parent.children.splice(item.parent.children.indexOf(item), 1);
      item.parent = parent;
      const index = anchor ? parent.children.indexOf(anchor) : -1;
      if (index < 0) parent.children.push(item); else parent.children.splice(index, 0, item);
    },
    remove(item) { item.parent?.children.splice(item.parent.children.indexOf(item), 1); },
    parentNode: item => item.parent, nextSibling: item => item.parent?.children[item.parent.children.indexOf(item) + 1],
  });
  const component = { UInput: 'u-input', USearch: 'u-search' }[kind];
  const Component = load(path.join(root, 'packages/ui-compat/src',
    component ? `uview/components/${component}/${component}.vue` : 'primitives/' + kind + '.vue')).default;
  const props = Vue.reactive({ ...initial });
  const app = renderer.createApp({ render: () => Vue.h(Component, { ...props, 'onUpdate:modelValue': value => {
    events.push(value); props.modelValue = value;
  } }) });
  app.mount(node('root'));
  return { props, events, commands, systemReads: () => systemReads, input: nodes.find(item => ['input', 'textarea', 'x-input', 'x-textarea'].includes(item.tag)), stop: () => app.unmount() };
}
test('微信 UInput：表单默认自动上推，聊天可关闭上推和完成栏并保留发送键', async t => {
  const area = harness('mp-weixin', 'UInput', { type: 'textarea', confirmType: 'send' });
  t.after(area.stop);
  assert.equal(area.input.props['adjust-position'], true);
  assert.equal(area.input.props['show-confirm-bar'], true);
  area.props.adjustPosition = false;
  area.props.showConfirmbar = false;
  await tick();
  assert.equal(area.input.props['adjust-position'], false);
  assert.equal(area.input.props['show-confirm-bar'], false);
  assert.equal(area.input.props['confirm-type'], 'send');
  const single = harness('mp-weixin', 'UInput', { adjustPosition: false });
  t.after(single.stop);
  assert.equal(single.input.props['adjust-position'], false);
  assert.equal(single.input.props['show-confirm-bar'], undefined);
});

test('微信 UInput：长文本使用整行，聚焦出现清除按钮后仍能收缩且不截断值', async t => {
  const h = harness('mp-weixin', 'UInput', { modelValue: '', type: 'text', height: 88, size: 30, maxlength: -1, trim: false });
  t.after(h.stop);
  const field = h.input;
  const number = 'AB' + '0123456789'.repeat(3);
  assert.equal(field.parent.props.style.minWidth, '0px');
  assert.equal(field.props.style.width, '100%');
  field.props.onFocus();
  field.props.onInput({ detail: { value: number } });
  await tick();
  assert.equal(h.props.modelValue, number);
  assert.equal(field.props.value, number);
  assert.ok(field.parent.children.some(n => n.props.class === 'u-input__right-icon' && n.children.some(child => child.tag === 'view')));
  assert.equal(field.props.style.width, '100%');
  assert.equal(field.props.style.minWidth, '0px');
  assert.equal(field.props.style.flexShrink, 1);
});

for (const target of ['app', 'h5', 'mp-weixin', 'mp-alipay']) {
  targetTest(target, target + ' USearch: native placeholder, usable field and independent trailing controls', async () => {
    const submitted = [];
    const h = harness(target, 'USearch', {
      modelValue: '', placeholder: '搜索内容', height: 74, showAction: false,
      actionStyle: { width: '112rpx' }, onSearch: value => submitted.push(value), onCustom: value => submitted.push(value),
    });
    try {
      const input = h.input, field = input.parent, content = field.parent, row = content.parent;
      const action = () => row.children.find(child => child.props.class?.includes('u-search__action'));
      const clear = () => content.children.find(child => child.props.class === 'u-search__clear');
      assert.equal(row.props.style.flexDirection, 'row');
      assert.equal(row.props.style.minWidth, '0px');
      assert.equal(input.props.placeholder, '搜索内容');
      assert.equal(input.props['placeholder-color'], '#909399');
      assert.equal(input.props['placeholder-style'], 'color:#909399');
      assert.equal(input.props.style.height, '74rpx');
      assert.equal(input.props.style.lineHeight, content.props.style.height);
      assert.equal(input.props.style.width, '100%');
      assert.equal(action(), undefined);
      h.props.showAction = true;
      h.props.placeholderColor = '#a1a6af';
      h.props.height = 58;
      await tick();
      assert.equal(input.props.style.height, '58rpx');
      assert.equal(input.props['placeholder-color'], '#a1a6af');
      assert.equal(input.props['placeholder-style'], 'color:#a1a6af');
      assert.equal(action().props.style.width, '112rpx');
      assert.match(action().props.class, /u-search__action--visible/);
      input.props.onFocus();
      input.props.onInput({ detail: { value: 'wen', isComposing: true } });
      await tick();
      assert.equal(clear(), undefined);
      input.props.onInput({ detail: { value: '文' } });
      await tick();
      input.props.onConfirm({ detail: { value: '文' } });
      assert.deepEqual(submitted, ['文']);
      action().props.onTap({ stopPropagation() {} });
      assert.deepEqual(submitted, ['文', '文']);
      const button = clear();
      (button.props.onTap ?? button.props.onClick)({});
      await tick();
      assert.equal(h.props.modelValue, '');
      assert.equal(clear(), undefined);
      h.props.showAction = false;
      await tick();
      assert.equal(action(), undefined);
    } finally { h.stop(); }
  });

  targetTest(target, target + ' UInput: search applies font and placeholder to the inner field', () => {
    const h = harness(target, 'UInput', { size: 24, height: 76, placeholderColor: '#9a9ea9', confirmType: 'search' });
    try {
      assert.equal(h.input.props.style.fontSize, '24rpx');
      assert.equal(h.input.props['placeholder-color'], '#9a9ea9');
      assert.match(h.input.props['placeholder-style'], /color:#9a9ea9;$/);
      assert.equal(h.input.props['confirm-type'], 'search');
    } finally { h.stop(); }
  });

  targetTest(target, target + ' UInput: single-line field fits its row without overriding inputStyle', async () => {
    const form = harness(target, 'UInput', { type: 'text' });
    try {
      const field = form.input;
      assert.equal(field.tag, target === 'h5' ? 'x-input' : 'input');
      const layout = () => [field.props.style.width, field.props.style.minWidth, field.props.style.flexShrink];
      const fillsRow = target === 'app' || target === 'mp-weixin';
      assert.deepEqual(layout(), fillsRow ? ['100%', '0px', 1] : [undefined, undefined, undefined]);
      form.props.type = 'password'; await tick();
      assert.ok(field.parent.children.some(n => n.props.class === 'u-input__right-icon' && n.children.some(child => child.tag === 'view')));
      if (fillsRow) assert.equal(field.props.style.flexShrink, 1, 'field can yield room for the trailing eye button');
      form.props.inputStyle = { width: '82px', minWidth: '12px', flexShrink: 0 };
      await tick();
      assert.deepEqual(layout(), ['82px', '12px', 0]);
    } finally { form.stop(); }
  });

  targetTest(target, target + ' UInput: textarea fills the WeChat row and respects custom sizing', async () => {
    const area = harness(target, 'UInput', {
      type: 'textarea', height: 216, maxlength: 500, trim: false, clearable: false,
      customStyle: { width: '100%', flexShrink: 0 }, inputStyle: { lineHeight: '40rpx' },
    });
    try {
      assert.equal(area.input.tag, target === 'h5' ? 'x-textarea' : 'textarea');
      const layout = () => {
        const { width, minWidth, flexShrink } = area.input.props.style;
        return [width, minWidth, flexShrink];
      };
      const wechat = target === 'mp-weixin';
      assert.deepEqual(layout(), wechat ? ['100%', '0px', 1] : [undefined, undefined, undefined]);
      assert.equal(area.input.parent.props.style.minWidth, wechat ? '0px' : undefined);
      assert.equal(area.input.parent.props.style.flexShrink, 0);
      assert.equal(area.input.props.style.lineHeight, '40rpx');
      if (wechat) {
        const value = '多行文本' + 'abcdefghij'.repeat(40) + '\n第二行';
        area.input.props.onInput({ detail: { value } });
        await tick();
        assert.equal(area.props.modelValue, value);
        assert.equal(area.input.props.value, value);
      }
      area.props.customStyle = { minWidth: '40px' };
      area.props.inputStyle = { width: '80%', minWidth: '24px', flexShrink: 0 };
      await tick();
      assert.equal(area.input.parent.props.style.minWidth, '40px');
      assert.deepEqual(layout(), ['80%', '24px', 0]);
    } finally { area.stop(); }
  });
}
