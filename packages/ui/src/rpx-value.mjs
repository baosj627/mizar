/** One value lexer for compiled CSS and runtime styles. Numeric JS styles remain px. */
const dimension = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?rpx/iy;
const identifierCharacter = /[\w\u0080-\uffff\\.-]/;
function quotedEnd(value, index) {
  const quote = value[index++];
  while (index < value.length) {
    if (value[index] === '\\') { index += 2; continue; }
    if (value[index++] === quote) return index;
  }
  return index;
}
function commentEnd(value, index) {
  const end = value.indexOf('*/', index + 2);
  return end < 0 ? value.length : end + 2;
}
function escapedIdentifierEnd(value, index) {
  while (index < value.length) {
    if (value[index] !== '\\') {
      if (!identifierCharacter.test(value[index])) return index;
      index++; continue;
    }
    index++;
    const hex = value.slice(index).match(/^[\da-f]{1,6}/i)?.[0];
    if (hex) { index += hex.length; if (/\s/.test(value[index] ?? '')) index++; }
    else if (index < value.length) index++;
  }
  return index;
}
function functionEnd(value, index) {
  let depth = 1;
  while (++index < value.length) {
    const character = value[index];
    if (character === '"' || character === "'") { index = quotedEnd(value, index) - 1; continue; }
    if (character === '/' && value[index + 1] === '*') { index = commentEnd(value, index) - 1; continue; }
    if (character === '\\') { index++; continue; }
    if (character === '(') depth++;
    if (character === ')' && --depth === 0) return index + 1;
  }
  return index;
}

/** Skip CSS strings, escaped identifiers, comments and URL payloads, including data URLs. */
export function rpxIncludeWidth(value = typeof __MIZAR_RPX_INCLUDE_WIDTH__ === 'undefined' ? 750 : __MIZAR_RPX_INCLUDE_WIDTH__) {
  if (!Number.isFinite(value) || value < 0) throw new TypeError('rpx include width must be a finite non-negative number');
  return value;
}
export function convertRpxValue(value, options) {
  if (typeof value !== 'string' || !/rpx/i.test(value)) return value;
  const includeWidth = rpxIncludeWidth(options?.includeWidth);
  const numericUnit = options?.unit;
  if (numericUnit !== undefined && (!Number.isFinite(numericUnit) || numericUnit <= 0 || !Number.isFinite(options?.fullUnit ?? numericUnit) || (options?.fullUnit ?? numericUnit) <= 0)) throw new TypeError('rpx runtime units must be positive finite logical-pixel values');
  let result = '', copied = 0, calcDepth = 0;
  const parentheses = [];
  for (let index = 0; index < value.length;) {
    const character = value[index];
    if (character === '"' || character === "'") { index = quotedEnd(value, index); continue; }
    if (character === '/' && value[index + 1] === '*') { index = commentEnd(value, index); continue; }
    if (character === '\\') { index = escapedIdentifierEnd(value, index); continue; }
    if ((index === 0 || !identifierCharacter.test(value[index - 1])) && /^url\s*\(/i.test(value.slice(index))) {
      index = functionEnd(value, value.indexOf('(', index)); continue;
    }
    if (character === '(') { const calc = /\bcalc\s*$/i.test(value.slice(0, index)); parentheses.push(calc); if (calc) calcDepth++; index++; continue; }
    if (character === ')') { if (parentheses.pop()) calcDepth--; index++; continue; }
    dimension.lastIndex = index;
    const match = (index === 0 || !identifierCharacter.test(value[index - 1]) && value[index - 1] !== '#') ? dimension.exec(value) : null;
    if (!match || identifierCharacter.test(value[dimension.lastIndex] ?? '') || value[dimension.lastIndex] === '%') { index++; continue; }
    const number = Number(match[0].slice(0, -3));
    if (!Number.isFinite(number)) { index = dimension.lastIndex; continue; }
    // Private short aliases reduce repeated WXSS bytes; page/pane/portal
    // owners also expose the descriptive internal names for geometry helpers.
    const unit = includeWidth > 0 && Math.abs(number) === includeWidth ? '--mz-rf' : '--mz-r';
    const amount = numericUnit === undefined ? null : number * (unit === '--mz-rf' ? options?.fullUnit ?? numericUnit : numericUnit);
    const expression = amount === null ? `${calcDepth ? '' : 'calc'}(var(${unit}, 0.5px) * ${number})` : `${Math.round(amount * 1000000) / 1000000}px`;
    result += value.slice(copied, index) + expression;
    index = copied = dimension.lastIndex;
  }
  return copied ? result + value.slice(copied) : value;
}

/** Old native inline parsers accept calc but do not resolve a var nested in it. */
export function resolveRpxInlineValue(value, options) {
  value = convertRpxValue(value, options);
  if (typeof value !== 'string') return value;
  const variable = /^var\(\s*(--mz-rpx-full-unit|--mz-rpx-unit|--mz-rf|--mz-r)\s*(?:,\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)px)?\s*\)/i;
  let result = '', copied = 0, calcDepth = 0;
  const parentheses = [];
  for (let index = 0; index < value.length;) {
    const character = value[index];
    if (character === '"' || character === "'") { index = quotedEnd(value, index); continue; }
    if (character === '/' && value[index + 1] === '*') { index = commentEnd(value, index); continue; }
    if (character === '\\') { index = escapedIdentifierEnd(value, index); continue; }
    if ((index === 0 || !identifierCharacter.test(value[index - 1])) && /^url\s*\(/i.test(value.slice(index))) { index = functionEnd(value, value.indexOf('(', index)); continue; }
    const match = variable.exec(value.slice(index));
    if (match && options?.unit !== undefined) {
      const unit = /(?:full-unit|rf)$/.test(match[1]) ? options.fullUnit ?? options.unit : options.unit;
      result += value.slice(copied, index) + unit + 'px';
      index = copied = index + match[0].length; continue;
    }
    const calc = /^calc\s*\(/i.exec(value.slice(index));
    if (calc && (index === 0 || !identifierCharacter.test(value[index - 1]))) {
      if (calcDepth) { result += value.slice(copied, index) + '('; copied = index + calc[0].length; }
      parentheses.push(true); calcDepth++; index += calc[0].length; continue;
    }
    if (character === '(') parentheses.push(false);
    if (character === ')' && parentheses.pop()) calcDepth--;
    index++;
  }
  return copied ? result + value.slice(copied) : value;
}

/** Preserve arrays, numeric values and key names, useful for JS keyframe payloads. */
export function convertRpxValues(input, options) {
  if (typeof input === 'string') return convertRpxValue(input, options);
  if (Array.isArray(input)) return input.map(value => convertRpxValues(value, options));
  if (!input || typeof input !== 'object') return input;
  const output = {};
  for (const [key, value] of Object.entries(input)) Object.defineProperty(output, key, { value: convertRpxValues(value, options), enumerable: true, configurable: true, writable: true });
  return output;
}

/** Vue style strings may contain semicolons/colons in quotes, functions and URLs. */
export function parseStyleDeclarations(value) {
  const declarations = [];
  let start = 0, colon = -1, depth = 0;
  for (let index = 0; index <= value.length; index++) {
    const character = value[index];
    if (character === '"' || character === "'") { index = quotedEnd(value, index) - 1; continue; }
    if (character === '/' && value[index + 1] === '*') { index = commentEnd(value, index) - 1; continue; }
    if (character === '\\') { index++; continue; }
    if (character === '(' || character === '[') depth++;
    if (character === ')' || character === ']') depth = Math.max(0, depth - 1);
    if (!depth && character === ':' && colon < start) colon = index;
    if (index === value.length || !depth && character === ';') {
      if (colon >= start) {
        const name = value.slice(start, colon).replace(/\/\*[\s\S]*?\*\//g, '').trim();
        if (name) declarations.push([name, value.slice(colon + 1, index).trim()]);
      }
      start = index + 1; colon = -1;
    }
  }
  return declarations;
}
