import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const venue = { latitude: 36.7, longitude: 119.1 };
const tick = () => new Promise(resolve => setImmediate(resolve));

// 运行真实选点脚本，替换 DOM、地图 SDK 和宿主消息出口，不使用真实定位或服务凭证。
async function picker(options) {
  const messages = [], elements = {}, events = {};
  const element = () => ({
    children: [], dataset: {}, classList: { toggle() {} },
    append() {}, appendChild() {}, replaceChildren() {}, setAttribute() {},
    addEventListener(type, fn) { this[type] = fn; }
  });
  const el = name => elements[name] ??= element();
  const document = { body: element(), createElement: element, createElementNS: element, getElementById: el };
  const map = {
    on(name, fn) { events[name] = fn; },
    getBounds: () => ({ getWest: () => 118, getEast: () => 120, getSouth: () => 36, getNorth: () => 37 }),
    getZoom: () => 16, getCenter: () => venue, setView() {}, marker() {},
    request: async operation => operation === 'reverse'
      ? { status: 0, result: { formatted_address: '示例路 6 号' } }
      : { pois: [] }, tilesAvailable: () => true
  };
  const window = {
    addEventListener() {}, MizarTianditu: { load: async () => {}, create: () => map },
    MizarLocationPicker: { postMessage: raw => messages.push(JSON.parse(raw)) }
  };
  const context = vm.createContext({ window, document, location: { hash: '' }, URL, URLSearchParams, setTimeout() {}, clearTimeout() {} });
  for (const file of ['core', 'picker']) vm.runInContext(read('toolchains/map/' + file + '.js'), context);
  window.__mizarLocalMapInit({
    mode: 'choose', version: 1, requestId: 'test', key: 'test', provider: 'tianditu', coordinateSystem: 'WGS84',
    projection: 'EPSG:4326', sdkUrl: 'https://api.tianditu.gov.cn/api',
    vectorTileUrl: 'https://t0.tianditu.gov.cn/vec_c/wmts', labelTileUrl: 'https://t0.tianditu.gov.cn/cva_c/wmts', ...options
  });
  await tick();
  events.tileschange();
  return { window, messages, events, el };
}

test('未授权不自动定位，底图加载与清空搜索不产生默认选点，拖动后可确认', async () => {
  const { messages, events, el } = await picker({ locateOnOpen: false });
  el('clearSearch').click();
  await tick();
  assert.equal(el('confirmBtn').disabled, true);
  el('confirmBtn').click();
  assert.deepEqual(messages.map(m => m.type), ['map-ready']);
  events.dragstart(); events.moveend(); await tick();
  assert.equal(el('confirmBtn').disabled, false);
  el('confirmBtn').click();
  assert.equal(messages.at(-1).payload.latitude, venue.latitude);
});

test('已有选点允许手动确认；授权才自动取当前位置，迟到 GPS 不覆盖新选点', async () => {
  const edit = await picker({ ...venue, locateOnOpen: false });
  assert.equal(edit.el('confirmBtn').disabled, false);
  edit.el('locateBtn').click();
  assert.equal(edit.messages.at(-1).type, 'locate');
  for (const manual of [true, false]) {
    const { messages, window, events, el } = await picker({ locateOnOpen: true });
    const request = messages.at(-1);
    assert.equal(request.type, 'locate');
    if (manual) events.click({ latlng: venue });
    window.__mizarMapLocationReply({ ...request, ok: true, data: { latitude: 31, longitude: 120, coordinateSystem: 'wgs84' } });
    await tick();
    el('confirmBtn').click();
    assert.equal(messages.at(-1).payload.latitude, manual ? venue.latitude : 31);
    assert.equal(messages.at(-1).payload.address, '示例路 6 号');
  }
});

test('Android 只允许宿主通过已授权的粗略或精确定位打开自动定位', () => {
  const owner = read('hosts/android/app/src/main/java/org/mizar/playground/MizarMapOwner.java');
  const init = owner.slice(owner.indexOf('if ("map-ready"'), owner.indexOf('script("__mizarLocalMapInit"'));
  assert.match(init, /"choose"\.equals[\s\S]*"locateOnOpen"[\s\S]*ACCESS_COARSE_LOCATION[\s\S]*\|\|[\s\S]*ACCESS_FINE_LOCATION/);
  assert.doesNotMatch(owner.slice(owner.indexOf('private void validate'), owner.indexOf('private void show')), /locateOnOpen/);
});
