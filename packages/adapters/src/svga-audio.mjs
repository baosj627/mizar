const fail = message => { throw Object.assign(new Error(message), { code: 'MEDIA_ERROR' }); };
/** Header/frame admission before any platform decoder; output-only PCM/WAV and MPEG Layer III. */
export function inspectSvgaAudio(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12 || bytes.length > 1024 * 1024) fail('SVGA audio is empty or exceeds 1 MiB');
  const ascii = (offset, size) => String.fromCharCode(...bytes.subarray(offset, offset + size));
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WAVE') {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); if (view.getUint32(4, true) + 8 !== bytes.length) fail('Invalid SVGA WAV size');
    let offset = 12, format, data;
    while (offset < bytes.length) { if (offset + 8 > bytes.length) fail('Truncated SVGA WAV chunk'); const key = ascii(offset, 4), size = view.getUint32(offset + 4, true), start = offset + 8; if (start + size + (size & 1) > bytes.length) fail('Truncated SVGA WAV payload');
      if (key === 'fmt ') { if (format || size !== 16 || view.getUint16(start, true) !== 1) fail('Only canonical PCM WAV is supported'); format = { channels: view.getUint16(start + 2, true), rate: view.getUint32(start + 4, true), byteRate: view.getUint32(start + 8, true), block: view.getUint16(start + 12, true), bits: view.getUint16(start + 14, true) }; }
      else if (key === 'data') { if (data !== undefined) fail('Duplicate WAV data chunk'); data = size; } else if (!['JUNK','LIST'].includes(key)) fail('Unsupported WAV chunk'); offset = start + size + (size & 1);
    }
    if (!format || !data || ![1,2].includes(format.channels) || format.bits !== 16 || format.rate < 8000 || format.rate > 48000 || format.block !== format.channels * 2 || format.byteRate !== format.rate * format.block || data % format.block || data / format.byteRate > 120) fail('Invalid bounded PCM WAV parameters');
    return { mimeType: 'audio/wav', durationMs: data / format.byteRate * 1000 };
  }
  let offset = 0, duration = 0, frames = 0;
  if (ascii(0, 3) === 'ID3') { if (![2,3,4].includes(bytes[3]) || bytes[4] === 255 || bytes.slice(6,10).some(value => value & 128) || bytes[5] & 15) fail('Invalid MP3 ID3 header'); offset = 10 + bytes.slice(6,10).reduce((value, next) => value * 128 + next, 0) + (bytes[3] === 4 && bytes[5] & 16 ? 10 : 0); if (offset > bytes.length) fail('Truncated MP3 ID3 tag'); }
  const rates = [44100,48000,32000], high = [0,32,40,48,56,64,80,96,112,128,160,192,224,256,320], low = [0,8,16,24,32,40,48,56,64,80,96,112,128,144,160];
  while (offset < bytes.length) {
    if (bytes.length - offset === 128 && ascii(offset, 3) === 'TAG') { offset += 128; break; }
    if (offset + 4 > bytes.length || bytes[offset] !== 255 || (bytes[offset + 1] & 0xe0) !== 0xe0) fail('Invalid MPEG audio frame');
    const version = bytes[offset + 1] >> 3 & 3, layer = bytes[offset + 1] >> 1 & 3, bitrate = bytes[offset + 2] >> 4, frequency = bytes[offset + 2] >> 2 & 3;
    if (version === 1 || layer !== 1 || !bitrate || bitrate === 15 || frequency === 3) fail('Only bounded MPEG Layer III frames are supported');
    const rate = rates[frequency] / (version === 3 ? 1 : version === 2 ? 2 : 4), kbps = (version === 3 ? high : low)[bitrate], size = Math.floor((version === 3 ? 144000 : 72000) * kbps / rate) + (bytes[offset + 2] >> 1 & 1);
    if (size < 4 || offset + size > bytes.length) fail('Truncated MP3 frame'); offset += size; duration += (version === 3 ? 1152 : 576) / rate; if (++frames > 20000 || duration > 120) fail('SVGA MP3 duration exceeds its budget');
  }
  if (!frames || offset !== bytes.length) fail('SVGA audio must contain complete MP3 frames'); return { mimeType: 'audio/mpeg', durationMs: duration * 1000 };
}
