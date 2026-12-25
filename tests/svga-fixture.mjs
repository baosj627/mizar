import { deflateSync } from 'node:zlib';
function varint(value) { const bytes = []; do { const byte = value & 127; value >>>= 7; bytes.push(byte | (value ? 128 : 0)); } while (value); return Buffer.from(bytes); }
export const field = (id, value) => Buffer.concat([varint(id << 3 | 2), varint(value.length), value]);
export const text = (id, value) => field(id, Buffer.from(value));
export const number = (id, value) => Buffer.concat([varint(id << 3), varint(value)]);
export const float = (id, value) => { const bytes = Buffer.alloc(4); bytes.writeFloatLE(value); return Buffer.concat([varint(id << 3 | 5), bytes]); };
const identity = Buffer.concat([float(1,1),float(4,1)]);
export function fixtureMovie(options = {}) {
  const frames = options.frames ?? 30;
  const color = Buffer.concat([float(1,.85),float(2,.23),float(3,.28),float(4,1)]);
  const rect = Buffer.concat([float(1,24),float(2,24),float(3,80),float(4,80),float(5,20)]);
  const shape = Buffer.concat([number(1,1),field(3,rect),field(10,field(1,color)),field(11,identity)]);
  const layers = Array.from({ length: frames }, (_, index) => Buffer.concat([float(1,1),field(2,Buffer.concat([float(3,128),float(4,128)])),field(3,Buffer.concat([float(1,1),float(4,1),float(5,Math.sin(index / frames * Math.PI * 2) * 12)])),field(5,shape)]));
  const sprite = Buffer.concat([text(1,options.key ?? 'mizar.vector'), ...layers.map(value => field(2,value))]);
  const params = Buffer.concat([float(1,options.width ?? 128),float(2,options.height ?? 128),number(3,options.fps ?? 30),number(4,frames)]);
  return Buffer.concat([text(1,'2.0.0'),field(2,params),field(4,sprite),...(options.extra ? [options.extra] : [])]);
}
export const fixture = options => deflateSync(fixtureMovie(options));
