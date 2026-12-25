import test from 'node:test';
import assert from 'node:assert/strict';
import { createGeo } from '../packages/core/src/geo.ts';

const geo = createGeo();
const point = (latitude, longitude, coordinateSystem = 'wgs84') => ({ latitude, longitude, coordinateSystem });
const approx = (a, b, epsilon = 1e-8) => assert.ok(Math.abs(a - b) < epsilon, a + ' ≠ ' + b);
const origin = point(0, 0);
const invalid = { code: 'INVALID_ARGUMENT' };

test('geo: old WGS84 forward projection and six-step inverse, explicit BD09 path', () => {
  const wgs = point(39.908823, 116.39747), gcj = point(39.91022649807321, 116.4037135824225, 'gcj02');
  const projected = geo.convert({ ...wgs, address: 'not geometry' }, 'gcj02');
  approx(projected.latitude, gcj.latitude, 1e-11);
  approx(projected.longitude, gcj.longitude, 1e-11);
  assert.equal(projected.coordinateSystem, 'gcj02');
  assert.equal(projected.address, undefined);
  assert.deepEqual(geo.convert(gcj, 'gcj02'), gcj);
  const reverse = geo.convert(gcj, 'wgs84');
  approx(reverse.latitude, wgs.latitude, 1e-11);
  approx(reverse.longitude, wgs.longitude, 1e-11);
  assert.deepEqual(geo.convert(point(-34, 151), 'gcj02'), point(-34, 151, 'gcj02'));
  const bd = geo.convert(gcj, 'bd09');
  approx(bd.latitude, 39.9165658186413);
  approx(bd.longitude, 116.41008645442567);
  assert.deepEqual(geo.convert(wgs, 'bd09'), bd);
  assert.ok(geo.distance(geo.convert(bd, 'wgs84'), wgs) < 0.15);
});

test('geo: spherical meters, bearing clockwise from north, boundary inclusive and poles coincide', () => {
  const east = point(0, 1);
  approx(geo.distance(origin, east), 6378137 * Math.PI / 180);
  approx(geo.distance(origin, point(0, 180)), 6378137 * Math.PI);
  assert.equal(geo.distance(point(90, 3), point(90, 137)), 0);
  assert.equal(geo.distance(point(5, -180), point(5, 180)), 0);
  assert.equal(geo.inCircle(east, origin, geo.distance(origin, east)), true);
  assert.equal(geo.inCircle(east, origin, 111319), false);
  assert.equal(geo.bearing(origin, east), 90);
  assert.equal(geo.bearing(east, origin), 270);
  assert.equal(geo.bearing(origin, point(15, 0)), 0);
  assert.equal(geo.bearing(origin, point(-1, 0)), 180);
});

test('geo: concave ring, horizontal/vertical edges, vertices, closed point and date line', () => {
  const polygon = [origin, point(0, 2), point(1, 1), point(2, 2), point(2, 0), origin];
  for (const p of [origin, point(0, 1), point(1, 0), point(0.5, 1.5), point(1, 0.8)]) {
    assert.equal(geo.inPolygon(p, polygon), true);
  }
  assert.equal(geo.inPolygon(point(1, 1.8), polygon), false);
  const seam = [point(0, 179), point(1, 179), point(1, -179), point(0, -179)];
  assert.equal(geo.inPolygon(point(0.5, 180), seam), true);
  assert.equal(geo.inPolygon(point(0.5, -180), seam), true);
  assert.equal(geo.inPolygon(point(0.5, 0), seam), false);
  const expected = 6378137 ** 2 * Math.PI / 90 * Math.sin(Math.PI / 180);
  approx(geo.area(seam), expected, 1e-4);
  approx(geo.area([...seam, seam[0]].reverse()), expected, 1e-4);
  assert.deepEqual(geo.bounds(seam), {
    west: 179, east: -179, south: 0, north: 1, crossesAntimeridian: true, coordinateSystem: 'wgs84',
  });
  const bounds = geo.bounds(polygon);
  assert.equal(bounds.west, 0);
  assert.equal(bounds.east, 2);
  assert.equal(bounds.crossesAntimeridian, false);
});

test('geo: nearby is stable, preserves source records, never sorts caller array; spatial groups cross seams', () => {
  const points = Object.freeze([point(1, 5), { ...point(0, 1), id: 'A' }, point(0, -1), origin]);
  const nearby = geo.nearby(origin, points, 112000);
  assert.deepEqual(nearby.map(item => item.index), [3, 1, 2]);
  assert.equal(nearby[1].point, points[1]);
  assert.equal(nearby[1].point.id, 'A');
  assert.equal(geo.nearby(origin, points, 200000, 1)[0].distance, 0);
  assert.equal(geo.nearby(origin, points, 200000, 0).length, 0);
  const a = point(0, 179.9999), b = point(0, -179.9999);
  const groups = geo.cluster([a, origin, b, origin], 30);
  assert.deepEqual(groups, [{ anchor: a, points: [a, b] }, { anchor: origin, points: [origin, origin] }]);
  assert.deepEqual(geo.cluster([], 20), []);
});

test('geo: spatial bins match brute-force nearest fixed anchors (including high latitudes)', () => {
  const points = Array.from({ length: 550 }, (_, i) => point(89.98 + Math.cos(i) * 0.01, Math.sin(i * 0.23) * 180));
  const expected = [];
  for (const p of points) {
    const match = geo.nearby(p, expected.map(g => g.anchor), 700, 1)[0];
    if (match) expected[match.index].points.push(p);
    else expected.push({ anchor: p, points: [p] });
  }
  assert.deepEqual(geo.cluster(points, 700), expected);
});

test('geo: invalid or mixed coordinates and out-of-scope rings are rejected', () => {
  for (const p of [null, {}, { latitude: 0, longitude: 0 }, point(NaN, 1), point(0, Infinity), point(91, 1),
    point(1, -181), point('1', 0), point(0, 0, 'unknown'), point(3, 1, 'gcj02')]) {
    assert.throws(() => geo.distance(origin, p), invalid);
    assert.throws(() => geo.nearby(origin, [p], 300), invalid);
    assert.throws(() => geo.cluster([origin, p], 1), invalid);
    assert.throws(() => geo.simplify([origin, p], 10), invalid);
  }
  assert.throws(() => geo.bounds([]), invalid);
  assert.throws(() => geo.area([origin, origin]), invalid);
  assert.throws(() => geo.area([origin, point(1, 110), point(1, -110)]), invalid);
  assert.throws(() => geo.nearby(origin, [], Infinity), invalid);
  assert.throws(() => geo.nearby(origin, [], 10, 1.5), invalid);
  assert.throws(() => geo.convert(origin, 'WGS84'), invalid);
  assert.throws(() => geo.inCircle(origin, origin, -1), invalid);
  assert.throws(() => geo.cluster([origin], 0), invalid);
  assert.throws(() => geo.simplify(Array(8193).fill(origin), 1), { code: 'RESOURCE_EXHAUSTED' });
});

test('geo: simplify handles degenerate segments, unwrapped tracks, original objects and short input', async () => {
  const calls = [];
  const sdk = createGeo(async wire => { calls.push(wire); });
  const middle = { ...point(0.00001, 180), at: 123 };
  const track = [point(0, 179.99), middle, point(0, -179.99)];
  assert.deepEqual(geo.simplify([], 1), []);
  assert.deepEqual(geo.simplify([origin], 1), [origin]);
  assert.deepEqual(geo.simplify([origin, point(0.1, 1), origin], 1), [origin, point(0.1, 1), origin]);
  assert.equal(geo.simplify(track, 1)[1], middle);
  assert.deepEqual(await sdk.simplifyAsync(track, 2), [track[0], track[2]]);
  assert.equal(calls.length, 0);
});

const denseTrack = (n = 512) => Array.from({ length: n }, (_, i) =>
  ({ ...point(36 + (i % 2) * 0.001, 120 + i * 0.0001), secret: 'fixture' }));

test('geo: smooth 2048-point track stays local even on a capable host', async () => {
  const track = Array.from({ length: 2048 }, (_, i) => point(36 + Math.sin(i / 10) * 0.001, 120 + i * 0.0001));
  let calls = 0;
  const sdk = createGeo(async () => { calls++; });
  assert.deepEqual(await sdk.simplifyAsync(track, 5), geo.simplify(track, 5));
  assert.equal(calls, 0);
});

test('geo: dense track one native call, bounded quantized wire, no metadata and stable array order', async () => {
  const track = denseTrack(), expected = geo.simplify(track, 5);
  const reply = expected.map(p => track.indexOf(p)).join(',');
  const calls = [];
  const sdk = createGeo(async wire => {
    calls.push(wire);
    track.reverse();
    return reply;
  });
  assert.deepEqual(await sdk.simplifyAsync(track, 5), expected);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /^5000,0,0,(?:-?\d+,){1021}-?\d+$/);
  assert.ok(calls[0].split(',').every(n => Math.abs(Number(n)) <= 1e9));
  assert.equal(track[0], expected.at(-1));
});

test('geo: old host or bad response resumes the pending JS stack; no dispatch over 4096 points', async () => {
  const points = denseTrack();
  const expected = geo.simplify(points, 5);
  assert.ok(expected.length > 2);
  let calls = 0;
  for (const reply of [undefined, '0,21', '0,0,511', '0,512,511', '0,18,7,511', '0,1e1,511', '0,NaN,511']) {
    const sdk = createGeo(async () => { calls++; return reply; });
    assert.deepEqual(await sdk.simplifyAsync(points, 5), expected);
  }
  assert.equal(calls, 7);
  assert.deepEqual(await createGeo(async () => { throw Error('missing'); }).simplifyAsync(points, 5), expected);
  const tooLarge = denseTrack(4097);
  const sdk = createGeo(async () => { calls++; });
  assert.deepEqual(await sdk.simplifyAsync(tooLarge, 5), geo.simplify(tooLarge, 5));
  assert.equal(calls, 7);
});
