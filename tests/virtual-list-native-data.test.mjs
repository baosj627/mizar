import test from 'node:test';
import assert from 'node:assert/strict';
import { nextTick } from 'vue';
import { createVirtualListFixture } from './virtual-list-fixture.mjs';

const walk = node => [node, ...node.children.flatMap(walk)];
for (const platform of ['Android', 'iOS', 'Harmony']) {
  test(platform + ': generated rows listen only while measuring content and reject stale layouts', async () => {
    const f = createVirtualListFixture('app', { itemHeight: 64 }, 100, { standard: true, data: true, platform });
    try {
      const list = walk(f.tree).find(el => el.tag === 'list');
      const rows = walk(f.tree).filter(el => el.tag === 'list-item');
      const row = rows[0];
      assert.equal(rows.length, 100);
      assert.ok(rows.every(el => !el.props.onLayoutchange));
      const packet = { listToken: list.props['mizar-list-token'], rowToken: row.props['mizar-list-row-token'], itemKey: row.props['item-key'] };
      let sequence = 0;
      const show = async present => { f.nativeEvent({ ...packet, sequence: ++sequence, present }); await nextTick(); };
      await show(true);
      assert.equal(f.cards().length, 1);
      assert.ok(!row.props.onLayoutchange);
      f.attrs.itemHeight = 'auto'; await nextTick();
      assert.equal(rows.filter(el => el.props.onLayoutchange).length, 1);
      const stale = row.props.onLayoutchange;
      stale({ detail: { height: 123 } });
      await show(false);
      assert.equal(row.props.style.height, '123px');
      assert.ok(!row.props.onLayoutchange);
      await show(true);
      stale({ detail: { height: 456 } });
      await show(false);
      assert.equal(row.props.style.height, '123px');
      f.attrs['scroll-orientation'] = 'horizontal'; await nextTick();
      assert.equal(row.props.style.width, '80px');
      f.attrs.virtual = false; await nextTick();
      assert.equal(f.cards().length, 100);
      assert.equal(f.rowRegistrations.size, 0);
      f.attrs.virtual = true; await nextTick();
      assert.notEqual(row.props['mizar-list-row-token'], packet.rowToken);
      await show(true);
      assert.equal(f.cards().length, 0);
    } finally { f.stop(); }
  });
}
