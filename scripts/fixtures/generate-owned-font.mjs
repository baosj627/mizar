import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
// Original polygon-only proof glyphs. No external font bytes, parser libraries,
// third-party fonts, hinting programs, user documents, or downloadable assets.
// SFNT layout follows the Microsoft OpenType specification, not font artwork:
// https://learn.microsoft.com/en-us/typography/opentype/spec/otff
// https://learn.microsoft.com/en-us/typography/opentype/spec/glyf
export function createOwnedFontBytes() {
const U16 = values => { const out=Buffer.alloc(values.length*2);values.forEach((v,i)=>out.writeUInt16BE(v&65535,i*2));return out; };
const U32 = values => { const out=Buffer.alloc(values.length*4);values.forEach((v,i)=>out.writeUInt32BE(v>>>0,i*4));return out; };
const pad = bytes => Buffer.concat([bytes,Buffer.alloc((4-bytes.length%4)%4)]);
function sum(bytes) {let n=0;const p=pad(bytes);for(let i=0;i<p.length;i+=4)n=(n+p.readUInt32BE(i))>>>0;return n;}
function glyph(points) {
  if(!points.length)return Buffer.alloc(12);
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  const delta = n => points.map((p,i)=>p[n]-(i?points[i-1][n]:0));
  return pad(Buffer.concat([U16([1,Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys),points.length-1,0]),Buffer.alloc(points.length,1),U16(delta(0)),U16(delta(1))]));
}
const shapes = [
  [[50,0],[50,700],[750,700],[750,0]],
  [],
  [[50,0],[50,700],[190,700],[400,360],[610,700],[750,700],[750,0],[600,0],[600,420],[400,110],[200,420],[200,0]],
  [[400,760],[460,460],[760,400],[460,340],[400,40],[340,340],[40,400],[340,460]]
];
const glyphs=shapes.map(glyph),offsets=[0];for(const g of glyphs)offsets.push(offsets.at(-1)+g.length);
const tables = new Map(); tables.set('glyf',Buffer.concat(glyphs));tables.set('loca',U32(offsets));
const head=Buffer.alloc(54);head.writeUInt32BE(0x10000,0);head.writeUInt32BE(0x10000,4);head.writeUInt32BE(0x5f0f3cf5,12);head.writeUInt16BE(1,16);head.writeUInt16BE(1000,18);head.writeInt16BE(0,36);head.writeInt16BE(0,38);head.writeInt16BE(760,40);head.writeInt16BE(760,42);head.writeUInt16BE(8,46);head.writeInt16BE(2,48);head.writeInt16BE(1,50);tables.set('head',head);
const hhea=Buffer.alloc(36);hhea.writeUInt32BE(0x10000,0);hhea.writeInt16BE(800,4);hhea.writeInt16BE(-200,6);hhea.writeUInt16BE(900,10);hhea.writeInt16BE(40,12);hhea.writeInt16BE(140,14);hhea.writeInt16BE(760,16);hhea.writeInt16BE(1,18);hhea.writeUInt16BE(4,34);tables.set('hhea',hhea);
tables.set('hmtx',U16([900,50,450,0,900,50,900,40]));
tables.set('maxp',Buffer.concat([U32([0x10000]),U16([4,12,1,0,0,2,0,0,0,0,0,0,0,0])]));
const mapping=[[32,1],[48,3],[77,2],[0xe000,2],[0xe001,3],[0xffff,0]],n=mapping.length;
const sub=Buffer.concat([U16([4,16+8*n,0,2*n,8,2,4]),U16(mapping.map(m=>m[0])),U16([0]),U16(mapping.map(m=>m[0])),U16(mapping.map(m=>m[1]-m[0])),U16(Array(n).fill(0))]);
assert.equal(sub.length,16+8*n);tables.set('cmap',Buffer.concat([U16([0,1,3,1]),U32([12]),sub]));
const strings=[[0,'Original polygon proof glyphs generated for Mizar; no external font source.'],[1,'MizarOwnedProof'],[2,'Regular'],[3,'MizarOwnedProof-20261009-v1'],[4,'MizarOwnedProof Regular'],[5,'Version 1.000'],[6,'MizarOwnedProof-Regular']];
let stringOffset=0;const nameRecords=[],nameData=[];
for(const [id,label] of strings){const b=Buffer.from(label,'utf16le');b.swap16();nameRecords.push(U16([3,1,0x409,id,b.length,stringOffset]));nameData.push(b);stringOffset+=b.length;}
tables.set('name',Buffer.concat([U16([0,strings.length,6+12*strings.length]),...nameRecords,...nameData]));
const os2=Buffer.alloc(78);os2.writeUInt16BE(0,0);os2.writeInt16BE(900,2);os2.writeUInt16BE(400,4);os2.writeUInt16BE(5,6);os2.writeInt16BE(650,10);os2.writeInt16BE(650,12);os2.writeInt16BE(140,16);os2.writeInt16BE(650,18);os2.writeInt16BE(650,20);os2.writeInt16BE(480,24);os2.writeInt16BE(50,26);os2.writeInt16BE(250,28);os2.writeUInt32BE(1,42);os2.write('MZAR',58,'ascii');os2.writeUInt16BE(64,62);os2.writeUInt16BE(32,64);os2.writeUInt16BE(0xe001,66);os2.writeInt16BE(800,68);os2.writeInt16BE(-200,70);os2.writeUInt16BE(800,74);os2.writeUInt16BE(200,76);tables.set('OS/2',os2);
const post=Buffer.alloc(32);post.writeUInt32BE(0x30000,0);post.writeInt16BE(-80,8);post.writeInt16BE(50,10);tables.set('post',post);
const entries=[...tables.entries()].sort(([a],[b])=>a<b?-1:1),count=entries.length,power=2**Math.floor(Math.log2(count));
let tableOffset=12+16*count,headOffset=0;const directory=[],bodies=[];
for(const [tag,bytes] of entries){const record=Buffer.alloc(16);record.write(tag,0,4,'ascii');record.writeUInt32BE(sum(bytes),4);record.writeUInt32BE(tableOffset,8);record.writeUInt32BE(bytes.length,12);directory.push(record);bodies.push(pad(bytes));if(tag==='head')headOffset=tableOffset;tableOffset+=pad(bytes).length;}
const result=Buffer.concat([U32([0x10000]),U16([count,power*16,Math.log2(power),count*16-power*16]),...directory,...bodies]);
result.writeUInt32BE((0xb1b0afba-sum(result))>>>0,headOffset+8);assert.equal(sum(result),0xb1b0afba);
return result;
}
if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const target = process.argv[2]; if (!target) throw new Error('Pass an explicit new output .ttf path');
  const bytes = createOwnedFontBytes(); assert.ok(!fs.existsSync(target), 'Never overwrite an existing font');
  fs.writeFileSync(target, bytes); console.log(JSON.stringify({file:target,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),ownership:'Original Mizar polygon-only proof glyphs; MIT; no external font source'}));
}
