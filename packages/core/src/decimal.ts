import { MizarError } from './errors.ts';
import { calculationResult, type CalculationOptions } from './calculation-result.ts';

export type DecimalInput = string | number;
export type DecimalRounding = 'half-up' | 'half-even' | 'half-ceil' | 'down' | 'up' | 'floor' | 'ceil';

interface Value {
  negative: boolean;
  digits: string;
  scale: number;
}

const LIMIT = 1024;
const ZERO: Value = { negative: false, digits: '0', scale: 0 };

function invalid(reason: string): never {
  throw new MizarError('INVALID_ARGUMENT', reason, { operation: 'decimal' });
}

function places(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > LIMIT) invalid('Decimal places must be in 0..1024');
  return n;
}

function clean(n: string): string {
  return n.replace(/^0+/, '') || '0';
}

// 值始终是有符号的十进制系数与小数位数；不把字符串金额转成浮点数。
function value(negative: boolean, coefficient: string, scale: number): Value {
  const digits = clean(coefficient);
  if (digits === '0') return ZERO;
  let end = digits.length;
  while (scale > 0 && digits.charCodeAt(end - 1) === 48) { end--; scale--; }
  return { negative, digits: digits.slice(0, end), scale };
}

function read(input: DecimalInput): Value {
  const numeric = typeof input === 'number';
  if (numeric && (!Number.isFinite(input) || (Number.isInteger(input) && !Number.isSafeInteger(input)))) {
    invalid('Use decimal strings for large values');
  }
  if (!numeric && typeof input !== 'string') invalid('Expected a decimal string or number');
  const text = String(input).trim();
  if (text.length > LIMIT + 2) invalid('Decimal input too long');
  // 只接受 JS 自身序列化 number 时产生的指数，拒绝协议里的指数、千分符和空值。
  const [mantissa, exponent = '0'] = numeric ? text.split('e') : [text];
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(mantissa)) invalid('Invalid decimal');
  const [whole, fraction = ''] = mantissa.replace(/^[+-]/, '').split('.');
  if (whole.length + fraction.length > LIMIT) invalid('Decimal input too long');
  const scale = fraction.length - Number(exponent);
  return value(mantissa[0] === '-', whole + fraction + '0'.repeat(Math.max(0, -scale)), Math.max(0, scale));
}

function write(v: Value): string {
  const n = v.digits.padStart(v.scale + 1, '0');
  return (v.negative ? '-' : '') + (v.scale ? n.slice(0, -v.scale) + '.' + n.slice(-v.scale) : n);
}

function atScale(v: Value, scale: number) {
  return v.digits === '0' ? '0' : v.digits + '0'.repeat(scale - v.scale);
}

function cmp(a: string, b: string): -1 | 0 | 1 {
  return a === b ? 0 : a.length === b.length ? (a < b ? -1 : 1) : (a.length < b.length ? -1 : 1);
}

// 无符号系数加减，减法只在 a >= b 时执行。
function combine(a: string, b: string, sign: 1 | -1): string {
  let out = '', carry = 0;
  for (let i = a.length - 1, j = b.length - 1; i >= 0 || j >= 0; i--, j--) {
    const n = carry + (i < 0 ? 0 : a.charCodeAt(i) - 48) + sign * (j < 0 ? 0 : b.charCodeAt(j) - 48);
    carry = Math.floor(n / 10);
    out = (n - carry * 10) + out;
  }
  return clean(carry ? '1' + out : out);
}

function plus(a: Value, b: Value): Value {
  const scale = Math.max(a.scale, b.scale), x = atScale(a, scale), y = atScale(b, scale);
  if (a.negative === b.negative) return value(a.negative, combine(x, y, 1), scale);
  return cmp(x, y) >= 0 ? value(a.negative, combine(x, y, -1), scale) : value(b.negative, combine(y, x, -1), scale);
}

function product(a: string, b: string): string {
  if (a === '0' || b === '0') return '0';
  const out = new Array<number>(a.length + b.length).fill(0);
  for (let i = 0; i < a.length; i++) {
    const digit = a.charCodeAt(i) - 48;
    for (let j = 0; j < b.length; j++) out[i + j + 1] += digit * (b.charCodeAt(j) - 48);
  }
  for (let i = out.length - 1; i > 0; i--) {
    out[i - 1] += Math.floor(out[i] / 10);
    out[i] %= 10;
  }
  return clean(out.join(''));
}

// 长除保留完整余数：无需浮点除法，也不提前舍入权重或比率。
function divmod(a: string, b: string) {
  if (b === '0') invalid('Division by zero');
  if (b === '1') return { quotient: a, remainder: '0' };
  let quotient = '', remainder = '0';
  for (const digit of a) {
    remainder = remainder === '0' ? digit : remainder + digit;
    let q = 0;
    while (cmp(remainder, b) >= 0) {
      remainder = combine(remainder, b, -1);
      q++;
    }
    quotient += q;
  }
  return { quotient: clean(quotient), remainder };
}

function rounded(negative: boolean, digits: string, hasRest: boolean, half: number, mode: DecimalRounding) {
  let up: boolean;
  switch (mode) {
    case 'down': up = false; break;
    case 'up': up = true; break;
    case 'floor': up = negative; break;
    case 'ceil': up = !negative; break;
    case 'half-up': up = half >= 0; break;
    case 'half-ceil': up = half > 0 || (half === 0 && !negative); break;
    case 'half-even': up = half > 0 || (half === 0 && Number(digits.slice(-1)) % 2 === 1); break;
    default: invalid('Unknown decimal rounding mode');
  }
  const n = up && hasRest ? combine(digits, '1', 1) : digits;
  return (negative && n !== '0' ? '-' : '') + n;
}

function units(v: Value, scale: number, mode: DecimalRounding) {
  places(scale);
  if (scale >= v.scale) return rounded(v.negative, atScale(v, scale), false, -1, mode);
  const drop = v.scale - scale;
  const rest = v.digits.slice(-drop).padStart(drop, '0');
  const half = cmp(rest, '5' + '0'.repeat(drop - 1));
  return rounded(v.negative, v.digits.slice(0, -drop) || '0', true, half, mode);
}

function shift(n: string, scale: number, fixed: boolean) {
  const negative = n[0] === '-';
  const digits = (negative ? n.slice(1) : n).padStart(scale + 1, '0');
  return write(fixed ? { negative, digits, scale } : value(negative, digits, scale));
}

function divide(a: DecimalInput, b: DecimalInput, scale = 2, mode: DecimalRounding = 'half-up') {
  const x = read(a), y = read(b);
  const exponent = places(scale) + y.scale - x.scale;
  const denominator = atScale(y, y.scale + Math.max(0, -exponent));
  const { quotient, remainder } = divmod(atScale(x, x.scale + Math.max(0, exponent)), denominator);
  const half = cmp(combine(remainder, remainder, 1), denominator);
  return shift(rounded(x.negative !== y.negative, quotient, remainder !== '0', half, mode), scale, false);
}

// 金额先按指定精度舍入一次，然后按最大余数法分配最小单位。同余数按原顺序。
function allocate(amount: DecimalInput, weights: readonly DecimalInput[], scale = 2, mode: DecimalRounding = 'half-up'): string[] {
  if (!Array.isArray(weights) || !weights.length || weights.length > 4096) invalid('Expected 1..4096 weights');
  const total = units(read(amount), scale, mode);
  const negative = total[0] === '-', magnitude = negative ? total.slice(1) : total;
  const ratios = Array.from(weights, read);
  if (ratios.some(w => w.negative)) invalid('Weights must be nonnegative');
  const precision = ratios.reduce((max, w) => Math.max(max, w.scale), 0);
  const integers = ratios.map(w => atScale(w, precision));
  const denominator = integers.reduce((s, w) => combine(s, w, 1), '0');
  if (denominator === '0') invalid('At least one weight must be positive');
  if (magnitude.length * denominator.length * weights.length > 2_000_000) {
    throw new MizarError('RESOURCE_EXHAUSTED', 'Allocation too large', { operation: 'decimal.allocate' });
  }
  let rest = magnitude;
  const parts = integers.map((w, index) => {
    const { quotient, remainder } = divmod(product(magnitude, w), denominator);
    rest = combine(rest, quotient, -1);
    return { index, quotient, remainder };
  });
  const order = parts.slice().sort((a, b) => cmp(b.remainder, a.remainder) || a.index - b.index);
  // 剩余单位严格小于份数；此处转换为安全下标，不是将金额转为浮点数。
  for (let i = 0; i < Number(rest); i++) order[i].quotient = combine(order[i].quotient, '1', 1);
  return parts.map(p => shift((negative && p.quotient !== '0' ? '-' : '') + p.quotient, scale, true));
}

function sum(input: readonly DecimalInput[]): string {
  if (!Array.isArray(input)) invalid('Expected a list of decimal values');
  let result = ZERO;
  for (const n of input) result = plus(result, read(n));
  return write(result);
}

export function createDecimal(batch?: (input: string) => Promise<string | undefined>) {
  const normalize = (n: DecimalInput) => write(read(n));
  const toUnits = (n: DecimalInput, scale = 2, mode: DecimalRounding = 'half-up') => units(read(n), scale, mode);
  return Object.freeze({
    normalize,
    add(a: DecimalInput, b: DecimalInput) { return write(plus(read(a), read(b))); },
    subtract(a: DecimalInput, b: DecimalInput) {
      const x = read(a), y = read(b);
      return write(plus(x, { ...y, negative: !y.negative }));
    },
    multiply(a: DecimalInput, b: DecimalInput) {
      const x = read(a), y = read(b);
      return write(value(x.negative !== y.negative, product(x.digits, y.digits), x.scale + y.scale));
    },
    divide,
    compare(a: DecimalInput, b: DecimalInput): -1 | 0 | 1 {
      const x = read(a), y = read(b);
      if (x.negative !== y.negative) return x.negative ? -1 : 1;
      const scale = Math.max(x.scale, y.scale);
      const left = atScale(x, scale), right = atScale(y, scale);
      return x.negative ? cmp(right, left) : cmp(left, right);
    },
    round(n: DecimalInput, scale = 2, mode: DecimalRounding = 'half-up') {
      return shift(toUnits(n, scale, mode), scale, false);
    },
    toFixed(n: DecimalInput, scale = 2, mode: DecimalRounding = 'half-up') {
      return shift(toUnits(n, scale, mode), scale, true);
    },
    toUnits,
    fromUnits(n: DecimalInput, scale = 2) {
      const v = read(n);
      if (v.scale) invalid('Minor units must be integers');
      return shift(write(v), places(scale), false);
    },
    percent(n: DecimalInput, rate: DecimalInput) {
      const a = read(n), b = read(rate);
      return write(value(a.negative !== b.negative, product(a.digits, b.digits), a.scale + b.scale + 2));
    },
    allocate,
    sum,
    async sumAsync(input: readonly DecimalInput[], options?: CalculationOptions): Promise<string> {
      if (!batch || !Array.isArray(input) || input.length < 64 || input.length > 4096) {
        return calculationResult(options, 'js', sum(input));
      }
      // 进入原生任务前锁定输入，避免等待过程中调用方更改数组导致回退结果不同。
      const snapshot = Array.from(input);
      const payload = snapshot.map(n => typeof n === 'string' && n.length <= LIMIT &&
        /^(?:0|-?[1-9]\d*|-?(?:0|[1-9]\d*)\.\d*[1-9])$/.test(n) ? n : normalize(n)).join(',');
      if (payload.length <= 131072) {
        try {
          const result = await batch(payload);
          if (typeof result === 'string' && result === normalize(result)) return calculationResult(options, 'native', result);
        } catch {
          // 旧基座、整数溢出或原生不可用时保持精度，不再尝试第二次跨桥。
        }
      }
      return calculationResult(options, 'js', sum(snapshot));
    },
  });
}

export type DecimalSDK = ReturnType<typeof createDecimal>;
