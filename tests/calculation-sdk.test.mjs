import test from 'node:test';
import assert from 'node:assert/strict';
import { createMizar, mz } from '../packages/core/src/index.ts';
import { runCalculationDemo } from './fixtures/calculation-demo.ts';
import { createLynxAdapter } from '../packages/adapters/src/lynx.ts';
import { resolve } from 'node:path';
import { readIOSDevBaseIdentity } from '../scripts/ios-dev-base-identity.mjs';
import { enabledRustPlugins, rustIOSFlags } from '../scripts/rust-plugins.mjs';

test('calculation plugins independently select host libraries and invalidate iOS base reuse', async t => {
  const root = resolve(import.meta.dirname, '..');
  const previous = process.env.MIZAR_RUST_PLUGINS;
  t.after(() => {
    if (previous === undefined) delete process.env.MIZAR_RUST_PLUGINS;
    else process.env.MIZAR_RUST_PLUGINS = previous;
  });
  const identities = new Set();
  for (const ids of [[], ['decimal-processing'], ['geo-processing'], ['decimal-processing', 'geo-processing']]) {
    process.env.MIZAR_RUST_PLUGINS = ids.join(',') || 'none';
    for (const platform of ['android', 'ios', 'harmony']) {
      assert.deepEqual(enabledRustPlugins(root, undefined, platform), ids);
    }
    const flags = rustIOSFlags(ids).join(' ');
    assert.equal(flags.includes('MIZAR_RUST_FILE'), false);
    for (const key of ['decimal', 'geo']) {
      assert.equal(flags.includes('libmizar_' + key + '.a'), ids.includes(key + '-processing'));
    }
    identities.add((await readIOSDevBaseIdentity(root, { appId: 'test.calculation' })).nativeFingerprint);
  }
  assert.equal(identities.size, 4);
});

function setup(operations, respond, modules) {
  const calls = [];
  const adapter = createLynxAdapter({fetch: null, bridge: {
    getCapabilities(cb) { cb({data:{version:'2',operations}}); },
    invoke(op, raw, cb) {
      const { input } = JSON.parse(raw);
      calls.push([op,input]);
      cb({data:respond(op, input)});
    }
  }});
  return { api: createMizar({appId:'numeric-test',adapter,modules}), calls };
}

test('manual lab reports each accepted backend independently, not the configured build flags', async () => {
  const indices = Array.from({ length: 256 }, (_, i) => i === 255 ? 511 : i * 2).join(',');
  for (const [ops, decimal, geo, expected] of [
    [[], '', '', ['JS','JS']],
    [['decimalBatch','geoBatch'], '1278.72', indices, ['Rust','Rust']],
    [['decimalBatch','geoBatch'], 'bad', indices, ['JS','Rust']],
    [['decimalBatch','geoBatch'], '1278.72', '0,-1', ['Rust','JS']]
  ]) {
    const {api, calls} = setup(ops, op => op === 'decimalBatch' ? decimal : geo);
    try {
      assert.equal(await runCalculationDemo(api),
        '校验通过 · 金额 1278.72（' + expected[0] + '）· 轨迹 512 → 256 点（' + expected[1] + '）');
      assert.deepEqual(calls.map(([op]) => op).sort(), ops);
    } finally { api.dispose(); }
  }
});

test('backend observer is isolated and runs exactly once per result', async () => {
  const reports = [];
  const options = { onBackend(value) { reports.push(value); throw new Error('ignored by calculation'); } };
  const {api, calls} = setup(['decimalBatch'], () => '64');
  try {
    assert.equal(await api.decimal.sumAsync(Array(64).fill('1'), options), '64');
    assert.equal(await api.decimal.sumAsync(['1'], options), '1');
    const one = [{ latitude: 0, longitude: 0, coordinateSystem: 'wgs84' }];
    assert.deepEqual(await api.geo.simplifyAsync(one, 1, options), one);
    assert.deepEqual(reports, ['native', 'js', 'js']);
    assert.equal(calls.length, 1);
  } finally { api.dispose(); }
});

test('pure math before bootstrap, exact feature queries and no bridge for small work', async () => {
  assert.equal(mz.decimal.add('0.1','0.2'),'0.3');
  assert.equal(mz.decimal.multiply('19.99','3'),'59.97');
  const {api,calls} = setup(['decimalBatch','geoBatch'], () => undefined);
  try {
    for (const key of ['decimal','geo','decimal.sumAsync','geo.simplifyAsync']) assert.equal(api.canIUse(key),true);
    for (const key of ['decimal.other','geo.constructor','geo.distance.bad']) assert.equal(api.canIUse(key),false);
    assert.equal(await api.decimal.sumAsync(['1','2']),'3');
    assert.deepEqual(calls,[]);
  } finally { api.dispose(); }
});

test('batching is optional; never lose exactness on a disabled, old or malformed native path', async () => {
  const input = Array(4096).fill('0.10');
  for (const [enabled,ops,result] of [[true,[],null],[false,['decimalBatch'],null],
      [true,['decimalBatch'],'409.6'],[true,['decimalBatch'],'not decimal'],[true,['decimalBatch'],null]]) {
    const {api,calls} = setup(ops, () => result,{nativeTasks:enabled});
    try {
      assert.equal(await api.decimal.sumAsync(input),'409.6');
      assert.equal(calls.length,enabled && ops.length ? 1 : 0);
      if (calls.length) assert.deepEqual(calls[0],['decimalBatch',Array(input.length).fill('0.1').join(',')]);
    } finally { api.dispose(); }
  }
});

test('complex paths keep source metadata in JS and recover if the bridge returns invalid indices', async () => {
  const points = Array.from({length:1024}, (_,i) => ({latitude:36+(i%2)*0.001, longitude:120+i*0.0001,
    coordinateSystem:'wgs84', label:'local-only-'+i}));
  const {api,calls} = setup(['geoBatch'], () => '0,-1,3');
  try {
    const result = await api.geo.simplifyAsync(points,5);
    assert.deepEqual(result,api.geo.simplify(points,5));
    assert.equal(calls.length,1);
    assert.equal(calls[0][0],'geoBatch');
    assert.match(calls[0][1],/^[0-9,-]+$/);
    assert.equal(result[0],points[0]);
  } finally { api.dispose(); }
});
