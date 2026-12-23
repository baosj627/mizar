// Read the actual ELF program/dynamic headers. Never modify/pad/rewrite an ELF.
export function inspectFrescoElf(data) {
  if (!Buffer.isBuffer(data) || data.length < 52 || data.toString('hex', 0, 4) !== '7f454c46' || data[5] !== 1) throw new Error('Expected little-endian ELF');
  const bits = data[4] === 2 ? 64 : data[4] === 1 ? 32 : 0;
  if (!bits || (bits === 64 && data.length < 64)) throw new Error('Unsupported ELF class');
  const u16 = offset => data.readUInt16LE(offset), u32 = offset => data.readUInt32LE(offset);
  const word = offset => bits === 64 ? Number(data.readBigUInt64LE(offset)) : u32(offset);
  const machine = u16(18), phoff = word(bits === 64 ? 32 : 28), entrySize = u16(bits === 64 ? 54 : 42), count = u16(bits === 64 ? 56 : 44);
  if (entrySize < (bits === 64 ? 56 : 32) || count < 1 || phoff + entrySize * count > data.length) throw new Error('Invalid ELF program table');
  const headers = [];
  for (let index = 0; index < count; index++) {
    const p = phoff + index * entrySize;
    const header = bits === 64 ? { type: u32(p), flags: u32(p + 4), offset: word(p + 8), address: word(p + 16), fileSize: word(p + 32), memorySize: word(p + 40), alignment: word(p + 48) } : { type: u32(p), offset: word(p + 4), address: word(p + 8), fileSize: word(p + 16), memorySize: word(p + 20), flags: u32(p + 24), alignment: word(p + 28) };
    if (![header.offset, header.address, header.fileSize, header.memorySize, header.alignment].every(Number.isSafeInteger) || header.offset + header.fileSize > data.length) throw new Error('Invalid ELF segment');
    headers.push(header);
  }
  const powerOfTwo = value => value > 0 && Number.isInteger(Math.log2(value));
  const loads = headers.filter(p => p.type === 1).map(p => ({ ...p, aligned16KiB: p.alignment >= 16384 && powerOfTwo(p.alignment) && (p.address - p.offset) % p.alignment === 0 && p.fileSize <= p.memorySize && (p.flags & 3) !== 3 }));
  const relro = headers.filter(p => p.type === 0x6474e552).map(p => ({ ...p, end: p.address + p.memorySize, endAligned16KiB: (p.address + p.memorySize) % 16384 === 0 }));
  const dynamic = headers.find(p => p.type === 2);
  const entries = [];
  if (dynamic) for (let p = dynamic.offset; p + (bits === 64 ? 16 : 8) <= dynamic.offset + dynamic.fileSize; p += bits === 64 ? 16 : 8) { const tag = word(p), value = word(p + (bits === 64 ? 8 : 4)); if (tag === 0) break; entries.push({ tag, value }); }
  const stringAddress = entries.find(e => e.tag === 5)?.value;
  const stringSize = entries.find(e => e.tag === 10)?.value;
  const stringsLoad = loads.find(p => stringAddress >= p.address && stringAddress < p.address + p.fileSize);
  if (!stringsLoad || !Number.isSafeInteger(stringSize)) throw new Error('ELF dynamic strings missing');
  const base = stringsLoad.offset + stringAddress - stringsLoad.address;
  const stringAt = offset => { if (offset < 0 || offset >= stringSize) throw new Error('Invalid ELF dynamic string offset'); const end = data.indexOf(0, base + offset); if (end < 0 || end >= base + stringSize) throw new Error('Unterminated ELF dynamic string'); return data.toString('utf8', base + offset, end); };
  const soname = entries.find(e => e.tag === 14)?.value;
  const shoff = word(bits === 64 ? 40 : 32), shSize = u16(bits === 64 ? 58 : 46), shCount = u16(bits === 64 ? 60 : 48);
  if (shSize < (bits === 64 ? 64 : 40) || !shCount || shoff + shSize * shCount > data.length) throw new Error('Invalid ELF section table');
  const sections = [];
  for (let index = 0; index < shCount; index++) { const p = shoff + index * shSize; sections.push(bits === 64 ? { type: u32(p + 4), offset: word(p + 24), size: word(p + 32), link: u32(p + 40), entrySize: word(p + 56) } : { type: u32(p + 4), offset: word(p + 16), size: word(p + 20), link: u32(p + 24), entrySize: word(p + 36) }); }
  const symbols = sections.find(section => section.type === 11), names = symbols && sections[symbols.link];
  if (!symbols || !names || symbols.entrySize !== (bits === 64 ? 24 : 16) || symbols.size % symbols.entrySize || symbols.offset + symbols.size > data.length || names.offset + names.size > data.length) throw new Error('ELF dynamic symbol table missing/invalid');
  const dynamicSymbols = [];
  for (let p = symbols.offset; p < symbols.offset + symbols.size; p += symbols.entrySize) {
    const nameOffset = u32(p), info = data[p + (bits === 64 ? 4 : 12)], other = data[p + (bits === 64 ? 5 : 13)], defined = u16(p + (bits === 64 ? 6 : 14)) !== 0;
    if (nameOffset >= names.size) throw new Error('Invalid dynamic symbol name');
    const end = data.indexOf(0, names.offset + nameOffset);
    if (end < 0 || end >= names.offset + names.size) throw new Error('Unterminated dynamic symbol name');
    const name = data.toString('utf8', names.offset + nameOffset, end);
    if (!name) continue;
    dynamicSymbols.push({ name, type: info & 15, binding: info >> 4, visibility: other & 3, defined, size: word(p + (bits === 64 ? 16 : 8)) });
  }
  const exports = dynamicSymbols.filter(symbol => symbol.defined && [1, 2, 10].includes(symbol.binding) && [0, 3].includes(symbol.visibility)).sort((a, b) => a.name.localeCompare(b.name));
  const imports = dynamicSymbols.filter(symbol => !symbol.defined && [1, 2].includes(symbol.binding)).sort((a, b) => a.name.localeCompare(b.name));
  return { bits, machine, loads, relro, soname: soname === undefined ? null : stringAt(soname), needed: entries.filter(e => e.tag === 1).map(e => stringAt(e.value)), bindNow: entries.some(e => e.tag === 24 || e.tag === 30 && (e.value & 8) !== 0 || e.tag === 0x6ffffffb && (e.value & 1) !== 0), loadAligned16KiB: loads.length > 0 && loads.every(p => p.aligned16KiB), relroEndAligned16KiB: relro.length > 0 && relro.every(p => p.endAligned16KiB), executableStack: headers.some(p => p.type === 0x6474e551 && (p.flags & 1) !== 0), exports, imports };
}
