import qrcode from 'qrcode-generator';
import { MizarError } from '@mizar/core';

export type MzQRCodeErrorCorrectionLevel = 'L' | 'M' | 'Q' | 'H';

// Byte-mode capacities at version 40. Keep the public input bounded even
// where the QR specification permits more data, so native view work is finite.
const byteLimits = { L: 2048, M: 2048, Q: 1663, H: 1273 } as const;
const invalid = (message: string) => new MizarError('INVALID_ARGUMENT', message, { operation: 'MzQRCode' });
const exhausted = () => new MizarError('RESOURCE_EXHAUSTED', '二维码内容超过当前纠错级别的容量', { operation: 'MzQRCode' });

/** Valid Unicode → UTF-8 without Buffer, TextEncoder or browser globals. */
function utf8Bytes(value: string, maximum: number): number[] {
  if (value.length > maximum) throw exhausted();
  const bytes: number[] = [];
  for (let index = 0; index < value.length; index++) {
    let point = value.charCodeAt(index);
    if (point >= 0xd800 && point <= 0xdbff) {
      const low = value.charCodeAt(++index);
      if (!(low >= 0xdc00 && low <= 0xdfff)) throw invalid('二维码内容包含无效的 Unicode 字符');
      point = 0x10000 + ((point - 0xd800) << 10) + low - 0xdc00;
    } else if (point >= 0xdc00 && point <= 0xdfff) {
      throw invalid('二维码内容包含无效的 Unicode 字符');
    }
    if (point < 0x80) bytes.push(point);
    else if (point < 0x800) bytes.push(0xc0 | (point >> 6), 0x80 | (point & 0x3f));
    else if (point < 0x10000) bytes.push(0xe0 | (point >> 12), 0x80 | ((point >> 6) & 0x3f), 0x80 | (point & 0x3f));
    else bytes.push(0xf0 | (point >> 18), 0x80 | ((point >> 12) & 0x3f), 0x80 | ((point >> 6) & 0x3f), 0x80 | (point & 0x3f));
    if (bytes.length > maximum) throw exhausted();
  }
  return bytes;
}

/** Encode locally; callers render the same modules on Lynx and Taro. */
export function qrCodeMatrix(value: string, level: MzQRCodeErrorCorrectionLevel = 'M'): { modules: boolean[][]; count: number } {
  if (typeof value !== 'string' || value.length === 0) throw invalid('二维码内容需要是非空字符串');
  if (typeof level !== 'string' || !Object.prototype.hasOwnProperty.call(byteLimits, level)) throw invalid('二维码纠错级别需要是 L、M、Q 或 H');
  const bytes = utf8Bytes(value, byteLimits[level]);
  const qr = qrcode(0, level);
  // The package's ESM entry uses one-byte string encoding by default. addData
  // captures the byte array synchronously; restore the shared factory before
  // make(), so unrelated consumers retain their own encoding configuration.
  const previousEncoder = qrcode.stringToBytes;
  try {
    qrcode.stringToBytes = () => bytes;
    qr.addData(value, 'Byte');
  } finally {
    qrcode.stringToBytes = previousEncoder;
  }
  try {
    qr.make();
  } catch (cause) {
    throw new MizarError('RESOURCE_EXHAUSTED', '二维码内容无法在当前纠错级别生成', { operation: 'MzQRCode', cause });
  }
  const count = qr.getModuleCount();
  const modules = Array.from({ length: count }, (_, row) => Array.from({ length: count }, (_, column) => qr.isDark(row, column)));
  return { modules, count };
}
