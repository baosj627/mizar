import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Fragment, h, nextTick } from 'vue';
import { createVirtualListFixture as fixture } from './virtual-list-fixture.mjs';

const rows = Array.from({ length: 49 }, (_, id) => ({ id, text: String(id) }));
const signal = 'mizar-list-reset-anchor';
const host = f => f.tree.children.find(node => node.tag === 'list');

test('声明式加载行、嵌套分组和两个静态尾行：仅旧行全在数据后方时解除锚点', t => {
  const f = fixture('app', {}, 0);
  t.after(() => f.stop());
  const { compatListRows, shouldResetInitialAnchor } = f.load(fileURLToPath(new URL('../packages/ui/src/virtual-list/native-list.ts', import.meta.url)));
  const item = key => h({ name: 'MzVirtualListItem' }, { 'item-key': key });
  const tail = [item('more'), item('inset')], batch = { end: 0 };
  const old = compatListRows([item('loading'), h(Fragment, []), ...tail], [], batch);
  assert.equal(batch.end, 0);
  const group = h(Fragment, [item('summary'), h(Fragment, [item('entry')]), item('actions')]);
  const next = compatListRows([group, ...tail], old, batch);
  assert.equal(batch.end, 3);
  assert.equal(shouldResetInitialAnchor(old, next, batch.end), true);
  assert.equal(shouldResetInitialAnchor(old, next.slice(0, 3), 3), false);
  assert.equal(shouldResetInitialAnchor(compatListRows([item('entry'), ...tail]), next, batch.end), false);
});

for (const target of ['h5', 'mp-weixin', 'mp-alipay']) test(target + '：已测量的页脚不触发首屏滚动，后续前插仍保位', async t => {
  const f = fixture(target, {}, 0, { standard: true, data: true, footer: true });
  t.after(() => f.stop());
  await f.advance(120);
  assert.equal(f.instance.value.getLayout().totalHeight, 80);
  f.rows.value = rows; await f.advance(120);
  assert.equal(f.instance.value.getLayout().start, 0);
  assert.equal(f.cards()[0].props['data-row'], 0);
  assert.equal(f.commands.some(command => command.method === 'scrollTo'), false);
  f.rows.value = [{ id: -1 }, ...rows]; await f.advance(120);
  assert.equal(f.scrollTop(), 80, '真实首行前插入一行，原行仍在原位');
});

for (const platform of ['Android', 'iOS', 'Harmony']) {
  for (const data of [true, false]) test(platform + (data ? ' 数据模式' : ' 声明模式') + '：只在首批前插时解除旧尾锚点', async t => {
    const f = fixture('app', { footerRecyclable: false }, 0, { standard: true, data, footer: true, platform });
    t.after(() => f.stop());
    const list = host(f), footer = list.children.find(node => node.tag === 'list-item');
    assert.ok(footer);
    f.attrs['data-footer'] = '加载失败，请重试'; await nextTick();
    assert.equal(list.props[signal], undefined);
    f.rows.value = rows; await nextTick();
    assert.equal(host(f), list);
    assert.equal(list.props[signal], 1);
    assert.equal(list.children.at(-1), footer, '常驻表单不随首批数据重建');
    assert.equal(f.counts().rowSlots, 0, '不为判定首批而实例化卡片');
    f.scroll(360); f.hide(); f.show();
    f.rows.value = [...rows, { id: 50 }]; await nextTick();
    f.rows.value = [{ id: -1 }, ...f.rows.value]; await nextTick();
    assert.equal(host(f), list);
    assert.equal(list.props[signal], 1);
    assert.equal(f.commands.some(command => command.method.startsWith('scroll')), false);
  });
}

test('数据首批不抢占指定位置、触摸、滚动、固定头部或真实消息锚点', async () => {
  for (const [name, attrs, options, before] of [
    ['初始定位', { 'initial-scroll-index': 14 }],
    ['指定锚点', { 'anchor-priority': 'end' }],
    ['横向列表', { 'scroll-orientation': 'horizontal' }],
    ['固定头', {}, { header: true }],
    ['历史消息前插', {}, { count: 1 }],
    ['手势', {}, {}, f => host(f).props.onTouchstart({})],
    ['已滚动', {}, {}, f => { f.scroll(40); f.scroll(0); }],
    ['主动定位', {}, {}, f => f.instance.value.invoke({ method: 'scrollToPosition', params: { position: 0 } }).exec()],
  ]) {
    const f = fixture('app', attrs, options?.count ?? 0, { standard: true, data: true, footer: true, ...options });
    try {
      before?.(f);
      f.rows.value = [...rows.slice(1), rows[0]]; await nextTick();
      assert.equal(host(f).props[signal], undefined, name);
    } finally { f.stop(); }
  }
});
