import assert from 'node:assert/strict';
import test from 'node:test';
import { createDecimal } from '../packages/core/src/decimal.ts';
import { createMizar, mz } from '../packages/core/src/index.ts';

const d = mz.decimal;
test('decimal: public facade is synchronous before platform binding, preserves signs and decimal digits', () => {
  assert.equal(d.add('0.1', '0.2'), '0.3');
  assert.equal(d.multiply('19.99', 3), '59.97');
  assert.equal(d.percent('19.99', '2.5'), '0.49975');
  assert.equal(d.normalize(' +000.0300 '), '0.03');
  assert.equal(d.normalize('-.00'), '0');
  assert.equal(d.normalize('1.'), '1');
  assert.equal(d.normalize(1e-8), '0.00000001');
  assert.equal(d.subtract('-0.005', '-0.01'), '0.005');
  assert.equal(d.sum([]), '0');
  assert.equal(d.sum(['0.1', '-0.1', '.7', '-.7000', 42]), '42');
  assert.equal(d.compare('1.00', '1'), 0);
  assert.equal(d.compare('-0.1', '-0.02'), -1);
  assert.equal(d.compare('-0.00001', '-0.1'), 1);
  assert.equal(d.add('999999999999999999999.99999999', '.00000001'), '1000000000000000000000');
  assert.equal(d.multiply('-999999999999999999999', '123456789.123456789'),
    '-123456789123456788999876543210.876543211');
  assert.equal(d.divide('1', '3', 18), '0.333333333333333333');
  assert.equal(d.divide('-10', '3', 2), '-3.33');
  assert.equal(d.divide('2.5', '.005', 0), '500');
  assert.equal(d.divide('.005', '2.5', 3), '0.002');
  assert.equal(d.divide('1', '0.3', 3, 'ceil'), '3.334');
  assert.equal(d.divide('-1', '0.3', 3, 'down'), '-3.333');
  assert.equal(d.fromUnits('-1', 6), '-0.000001');
  assert.equal(d.toUnits('9007199254740993.009', 2, 'down'), '900719925474099300');
  assert.equal(d.toFixed('-0.001', 2), '0.00');
  assert.equal(d.toFixed('3', 0), '3');
  assert.equal(d.round('1.995', 2), '2');
  assert.equal(d.toFixed('1.995', 2), '2.00');
});

test('decimal: ties, directed rounding, scaled division and exact allocation', () => {
  for (const [mode, positive, negative] of [
    ['half-up', '1.03', '-1.03'], ['half-even', '1.02', '-1.02'], ['half-ceil', '1.03', '-1.02'],
    ['up', '1.03', '-1.03'], ['down', '1.02', '-1.02'], ['floor', '1.02', '-1.03'], ['ceil', '1.03', '-1.02'],
  ]) {
    assert.equal(d.round('1.025', 2, mode), positive);
    assert.equal(d.round('-1.025', 2, mode), negative);
    assert.equal(d.divide('41', '40', 2, mode), positive);
    assert.equal(d.divide('-41', '40', 2, mode), negative);
    assert.equal(d.divide('102', 100, 2, mode), '1.02');
  }
  assert.equal(d.round('1.035', 2, 'half-even'), '1.04');
  assert.equal(d.round('1.0250000000000000001', 2, 'half-even'), '1.03');
  assert.deepEqual(d.allocate('1', [1, 1, 1]), ['0.34', '0.33', '0.33']);
  assert.deepEqual(d.allocate('-0.01', [0, 1, 1]), ['0.00', '-0.01', '0.00']);
  assert.deepEqual(d.allocate('0.035', ['0.1', '0.3'], 2), ['0.01', '0.03']);
  assert.deepEqual(d.allocate('0', [1, 3, 7], 0), ['0', '0', '0']);
  const large = '-123456789012345678901234567890.12';
  assert.equal(d.sum(d.allocate(large, ['0.123', '0', '3.5', '9.7'])), large);
});

test('decimal: rejects malformed values, unsafe integers, sparse lists, invalid rounding and invalid weights', async () => {
  const bad = { code: 'INVALID_ARGUMENT' };
  for (const value of [null, undefined, true, {}, [], '0e2', '3.4.5', 'NaN', '.', '', NaN, Infinity,
    Number.MAX_SAFE_INTEGER + 1, '1'.repeat(1025)]) assert.throws(() => d.normalize(value), bad);
  for (const op of [() => d.divide(1, '0'), () => d.fromUnits('0.01'), () => d.round(0, -1),
    () => d.toFixed(1, 0, 'bad'), () => d.toUnits(1, 1025), () => d.sum(Array(2)),
    () => d.allocate(10, []), () => d.allocate(10, [0]), () => d.allocate(10, [-1, 2])]) assert.throws(op, bad);
  await assert.rejects(d.sumAsync(['2', 'abc']), bad);
});

test('decimal: batch admission, canonical payload and portable fallback after a failed bridge', async () => {
  const calls = [];
  const sdk = createDecimal(async csv => { calls.push(csv); return '8'; });
  const input = Array(64).fill('+00.1250');
  assert.equal(await sdk.sumAsync(input.slice(1)), '7.875');
  assert.equal(calls.length, 0);
  assert.equal(await sdk.sumAsync(input), '8');
  assert.deepEqual(calls, [Array(64).fill('0.125').join(',')]);
  assert.equal(await sdk.sumAsync(Array(4097).fill(1)), '4097');
  const long = Array(4096).fill('100000000000000000000000000000000');
  assert.equal(await sdk.sumAsync(long), d.sum(long));
  assert.equal(calls.length, 1);
  for (const reply of ['08', '-0', 'not-a-decimal', null, undefined]) {
    assert.equal(await createDecimal(async () => reply).sumAsync(input), '8');
  }
  const pending = createDecimal(async () => { throw Error('unsupported'); }).sumAsync(input);
  input.fill('2');
  assert.equal(await pending, '8');
  const app = createMizar({ appId: 'decimal-test' });
  try {
    assert.equal(app.canIUse('decimal'), true);
    for (const method of Object.keys(d)) assert.equal(app.canIUse('decimal.' + method), true, method);
    assert.equal(app.canIUse('decimal.invalid'), false);
    assert.equal(await app.decimal.sumAsync(input), '128');
  } finally { app.dispose(); }
});
