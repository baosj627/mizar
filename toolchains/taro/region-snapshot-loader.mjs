import JSON5 from 'json5';

// One code unit for each exact two-digit suffix. No frame separator, quote or
// escape character appears in the alphabet; the final ten entries are Latin-1.
const suffixAlphabet = Array.from({ length: 95 }, (_, index) => String.fromCharCode(32 + index))
  .filter(value => ![';', '|', '"', "'", '\\'].includes(value)).join('') + '¡¢£¤¥¦§¨©ª';
const labelWords = Object.freeze([
  '高新技术产业开发区', '经济技术开发区', '高新技术开发区', '自治区', '市辖区',
  '自治县', '自治州', '产业园区', '开发区', '街道', '自治', '新区', '区', '县',
  '市', '旗', '省', '镇', '乡',
]);
const labelTokenPool = '!#$%&()*+,-./:<=>?@[]^_{}~';

function denseArray(value, maximum, message) {
  if (!Array.isArray(value) || value.length > maximum) throw new Error(message);
  for (let index = 0; index < value.length; index++) {
    if (!Object.prototype.hasOwnProperty.call(value, index)) throw new Error(message);
  }
}

/** Compile-time encoding only. The source snapshot, synchronous facade,
 * labels, codes, order and uView attribution are not replaced or trimmed.
 * The dictionary is fixed at compilation, selected only when its exact UTF-8
 * literal cost is smaller. Original labels containing a selected token fail
 * closed, rather than being interpreted as encoded data or silently changed.
 */
export function encodeRegionSnapshot(source, kind = 'area') {
  if(!['area','city'].includes(kind))throw new Error('Unknown literal region depth');
  const prefixLength=kind==='area'?4:2,codeLength=prefixLength+2;
  const match = source.match(/^(\/\*[^]*?\*\/\s*)export default\s+([^]*);\s*$/);
  if (!match) throw new Error('Expected the attributed literal region snapshot');
  const original = JSON5.parse(match[2]);
  denseArray(original, 64, 'Invalid region provinces');
  let entries = 0;
  const labels = [];
  const validateGroup=city=>{
      denseArray(city, 1024, 'Invalid region counties');
      if (!city.length) return;
      const prefix = city[0]?.value?.slice(0, prefixLength);
      if (!new RegExp(`^\\d{${prefixLength}}$`).test(prefix)) throw new Error('Invalid region prefix');
      city.forEach(item => {
        if (!item || Object.keys(item).sort().join(',') !== 'label,value'
          || typeof item.label !== 'string' || !item.label || /[;|\u0000-\u001f]/.test(item.label)
          || typeof item.value !== 'string' || !new RegExp(`^\\d{${codeLength}}$`).test(item.value) || !item.value.startsWith(prefix)) {
          throw new Error('Region encoding must preserve every actual label and code');
        }
        if (++entries > 10000) throw new Error('Region snapshot exceeds the bound');
        labels.push(item.label);
      });
  };
  original.forEach(province => {
    denseArray(province, 1024, 'Invalid region cities');
    if (kind === 'area') province.forEach(validateGroup);
    else validateGroup(province);
  });

  let remainingLabels = labels;
  const words = [], tokens = [];
  for (const word of labelWords) {
    const count = remainingLabels.reduce((sum, label) => sum + label.split(word).length - 1, 0);
    const saving = count * (Buffer.byteLength(word, 'utf8') - 1)
      - Buffer.byteLength(JSON.stringify(word), 'utf8') - 4;
    if (saving <= 0) continue;
    const token = labelTokenPool[words.length];
    if (!token || labels.some(label => label.includes(token))) {
      throw new Error('Region dictionary token collides with an original label');
    }
    words.push(word); tokens.push(token);
    remainingLabels = remainingLabels.map(label => label.split(word).join(token));
  }
  const encodeLabel = label => {
    for (let index = 0; index < words.length; index++) label = label.split(words[index]).join(tokens[index]);
    return label;
  };
  const packGroup = city => !city.length ? '' : city[0].value.slice(0, prefixLength) + '|'
    + city.map(item => suffixAlphabet[Number(item.value.slice(prefixLength))] + encodeLabel(item.label)).join(';');
  const packed = original.map(province => kind === 'area' ? province.map(packGroup) : packGroup(province));
  const tokenText = tokens.join('');
  const pattern = '[' + tokenText.replace(/[\\[\]\^-]/g, '\\$&') + ']';
  const helpers = `var suffixAlphabet=${JSON.stringify(suffixAlphabet)};`
    + (words.length ? `var regionWords=${JSON.stringify(words)},regionTokens=${JSON.stringify(tokenText)},regionPattern=new RegExp(${JSON.stringify(pattern)},'g');function regionLabel(label){return label.replace(regionPattern,function(token){return regionWords[regionTokens.indexOf(token)]});}` : '');
  const labelDecoder = words.length ? 'regionLabel(row.slice(1))' : 'row.slice(1)';
  const groupDecoder=`function(city){if(!city)return [];var prefix=city.slice(0,${prefixLength});return city.slice(${prefixLength+1}).split(';').map(function(row){var n=suffixAlphabet.indexOf(row.charAt(0));if(n<0)throw Error('Invalid fixed region code');return {label:${labelDecoder},value:prefix+(n<10?'0':'')+n};});}`;
  const decoder = `export default ${JSON.stringify(packed)}.map(${kind==='area'?`function(province){return province.map(${groupDecoder});}`:groupDecoder});\n`;
  return { code: match[1] + helpers + decoder, original, entries };
}

export default function regionSnapshotLoader(source) {
  this.cacheable?.();
  return encodeRegionSnapshot(source,this.resourcePath?.endsWith('/city.ts')?'city':'area').code;
}
