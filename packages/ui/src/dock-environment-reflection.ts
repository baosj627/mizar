import { studioLightHead, studioLightTail, studioLightWeights } from './dock-light-template.ts';

// The camera, route subtree, images and scroll position are deliberately not inputs.
// PNG headers and a 256-entry PLTE are multiples of 3 bytes, so their Base64 strings concatenate
// without decoding or copying the invariant compressed pixels. No canvas/native engine/Node API.
const images = new Map<string, string>();
const rgb = (raw: string | undefined, fallback: string) => {
  const hex = typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw) ? raw.slice(1)
    : typeof raw === 'string' && /^#[0-9a-f]{3}$/i.test(raw) ? raw.slice(1).replace(/./g, c => c+c) : fallback;
  const n = parseInt(hex,16); return [n >>> 16, (n >>> 8) & 255, n & 255];
};
const mix = (a: number,b: number,t: number) => a+(b-a)*t;
const pearl = [255,249,234], smoky = [70,91,117];
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function paletteChunk(header: number[], body: number[], accent: number[]) {
  const bytes = new Uint8Array(780);
  bytes.set([0,0,3,0,80,76,84,69]); // 768-byte PLTE
  studioLightWeights.forEach((v,i)=>{
    const tint=(v>>>8)/255, light=(v&255)/255;
    for(let k=0;k<3;k++) {
      const field=mix(body[k],header[k],tint);
      const shade=mix(accent[k],smoky[k],.38);
      const color=light<.52 ? mix(field,shade,(.52-light)/.52) : mix(field,pearl[k],(light-.52)/.48);
      bytes[8+3*i+k]=Math.round(color);
    }
  });
  let crc=-1;
  for(let i=4;i<776;i++) { crc^=bytes[i]; for(let j=0;j<8;j++) crc=(crc>>>1)^((crc&1)?0xedb88320:0); }
  crc=(crc^-1)>>>0;
  bytes.set([crc>>>24,crc>>>16,crc>>>8,crc],776);
  let result='';
  for(let i=0;i<bytes.length;i+=3) {
    const n=(bytes[i]<<16)|(bytes[i+1]<<8)|bytes[i+2];
    result+=alphabet[(n>>>18)&63]+alphabet[(n>>>12)&63]+alphabet[(n>>>6)&63]+alphabet[n&63];
  }
  return result;
}
export function dockEnvironmentReflection(headerColor?: string, bodyColor?: string, accentColor?: string): string {
  const header=rgb(headerColor,'c6cfd8'), body=rgb(bodyColor,'e7e5df'), accent=rgb(accentColor,'99abba');
  const key=header.join(',')+':'+body.join(',')+':'+accent.join(',');
  const cached=images.get(key); if(cached) return cached;
  const src='data:image/png;base64,'+studioLightHead+paletteChunk(header,body,accent)+studioLightTail;
  if(images.size>=8) images.delete(images.keys().next().value!);
  images.set(key,src); return src;
}
