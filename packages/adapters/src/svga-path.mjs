// Portable SVG path lowering for the retained SVGA renderers. SVG endpoint-arc
// conversion follows the W3C implementation notes; output uses absolute M/L/C/Q/Z.
const fail = message => { throw Object.assign(new Error(message), { code: 'MEDIA_ERROR' }); };
const counts = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const number = value => { if (!Number.isFinite(value) || Math.abs(value) > 8192) fail('SVG path geometry exceeds its budget'); return Number(value.toFixed(6)); };
function arc(x, y, rx, ry, rotation, large, sweep, endX, endY) {
  if (![0, 1].includes(large) || ![0, 1].includes(sweep)) fail('Invalid SVG arc flag');
  rx = Math.abs(rx); ry = Math.abs(ry); if (x === endX && y === endY) return []; if (!rx || !ry) return [['L', endX, endY]];
  const phi = rotation % 360 * Math.PI / 180, cos = Math.cos(phi), sin = Math.sin(phi), dx = (x - endX) / 2, dy = (y - endY) / 2;
  const xp = cos * dx + sin * dy, yp = -sin * dx + cos * dy, ratio = xp * xp / (rx * rx) + yp * yp / (ry * ry);
  if (ratio > 1) { const factor = Math.sqrt(ratio); rx *= factor; ry *= factor; }
  const denominator = rx * rx * yp * yp + ry * ry * xp * xp;
  const factor = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - denominator) / denominator));
  const cxp = factor * rx * yp / ry, cyp = -factor * ry * xp / rx;
  const cx = cos * cxp - sin * cyp + (x + endX) / 2, cy = sin * cxp + cos * cyp + (y + endY) / 2;
  const ux = (xp - cxp) / rx, uy = (yp - cyp) / ry, vx = (-xp - cxp) / rx, vy = (-yp - cyp) / ry;
  let angle = Math.atan2(uy, ux), delta = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  if (!sweep && delta > 0) delta -= Math.PI * 2; if (sweep && delta < 0) delta += Math.PI * 2;
  const segments = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2))), step = delta / segments, output = [];
  const point = t => [cx + rx * cos * Math.cos(t) - ry * sin * Math.sin(t), cy + rx * sin * Math.cos(t) + ry * cos * Math.sin(t)];
  const tangent = t => [-rx * cos * Math.sin(t) - ry * sin * Math.cos(t), -rx * sin * Math.sin(t) + ry * cos * Math.cos(t)];
  for (let index = 0; index < segments; index++) {
    const end = angle + step, k = 4 / 3 * Math.tan(step / 4), startPoint = point(angle), endPoint = index === segments - 1 ? [endX, endY] : point(end), from = tangent(angle), to = tangent(end);
    output.push(['C', startPoint[0] + k * from[0], startPoint[1] + k * from[1], endPoint[0] - k * to[0], endPoint[1] - k * to[1], ...endPoint]); angle = end;
  }
  return output;
}
/** Handles repeated coordinates, relative commands, exponent notation and real A/T semantics. */
export function normalizeSvgaPath(input, maximum = 65536) {
  if (typeof input !== 'string' || input.length > maximum || !/^[MmLlHhVvCcSsQqTtAaZz0-9+.,eE\s-]*$/.test(input)) fail('Invalid bounded SVG path');
  const pattern = /[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g;
  const tokens = input.match(pattern) ?? []; if (tokens.length > 2048 || input.replace(pattern, '').replace(/[\s,]/g, '')) fail('Malformed or oversized SVG path');
  const output = []; let index = 0, command, x = 0, y = 0, originX = 0, originY = 0, previous = '', controlX = 0, controlY = 0;
  const append = values => { output.push(values.map((value, n) => n ? number(value) : value).join(' ')); if (output.length > 2048) fail('SVG path expansion exceeds its command budget'); };
  while (index < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[index])) command = tokens[index++];
    if (!command) fail('SVG path starts without a command'); const upper = command.toUpperCase(), count = counts[upper], relative = command !== upper;
    if (upper === 'Z') { append(['Z']); x = originX; y = originY; previous = 'Z'; command = undefined; continue; }
    // SVG permits adjacent single-bit arc flags ("01") and a coordinate
    // immediately after them. Flags are not general numeric tokens.
    if (upper === 'A') for (const position of [3,4]) { const token = tokens[index + position]; if (token?.length > 1 && /^[01]/.test(token)) { tokens.splice(index + position,1,token[0],token.slice(1)); } }
    if (index + count > tokens.length || tokens.slice(index, index + count).some(token => /^[A-Za-z]$/.test(token))) fail('SVG path has incomplete arguments');
    if (upper === 'A' && ![tokens[index + 3],tokens[index + 4]].every(value => value === '0' || value === '1')) fail('Invalid SVG arc flag');
    const args = tokens.slice(index, index += count).map(value => number(Number(value))), px = relative ? x : 0, py = relative ? y : 0;
    if (!output.length && upper !== 'M') fail('SVG path must start with moveto');
    if (upper === 'M' || upper === 'L') { x = px + args[0]; y = py + args[1]; append([upper, x, y]); if (upper === 'M') { originX = x; originY = y; command = relative ? 'l' : 'L'; } }
    else if (upper === 'H') { x = px + args[0]; append(['L', x, y]); }
    else if (upper === 'V') { y = py + args[0]; append(['L', x, y]); }
    else if (upper === 'C') { controlX = px + args[2]; controlY = py + args[3]; x = px + args[4]; y = py + args[5]; append(['C', px + args[0], py + args[1], controlX, controlY, x, y]); }
    else if (upper === 'S') { const reflectX = ['C', 'S'].includes(previous) ? x * 2 - controlX : x, reflectY = ['C', 'S'].includes(previous) ? y * 2 - controlY : y; controlX = px + args[0]; controlY = py + args[1]; x = px + args[2]; y = py + args[3]; append(['C', reflectX, reflectY, controlX, controlY, x, y]); }
    else if (upper === 'Q') { controlX = px + args[0]; controlY = py + args[1]; x = px + args[2]; y = py + args[3]; append(['Q', controlX, controlY, x, y]); }
    else if (upper === 'T') { const cx = ['Q', 'T'].includes(previous) ? x * 2 - controlX : x, cy = ['Q', 'T'].includes(previous) ? y * 2 - controlY : y; x = px + args[0]; y = py + args[1]; controlX = cx; controlY = cy; append(['Q', cx, cy, x, y]); }
    else if (upper === 'A') { const ex = px + args[5], ey = py + args[6]; for (const segment of arc(x, y, args[0], args[1], args[2], args[3], args[4], ex, ey)) append(segment); x = ex; y = ey; }
    previous = upper;
  }
  const result = output.join(' '); if (result.length > maximum) fail('SVG path expansion exceeds its character budget'); return result;
}
