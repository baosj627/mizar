import { imageFailure } from './image-codec.mjs';
export const imageBarcodeFormats = ['code_128', 'code_39', 'code_93', 'codabar', 'ean_13', 'ean_8', 'itf', 'upc_a', 'upc_e'];
export function imageScanTypes(input = {}) {
  const types = input.scanType === undefined ? ['qrCode', 'barCode'] : input.scanType;
  if (!Array.isArray(types) || !types.length || types.some(type => type !== 'qrCode' && type !== 'barCode')) throw imageFailure('INVALID_ARGUMENT', 'scanType must contain qrCode or barCode');
  return [...new Set(types)];
}
export function imageScanCandidate(text, format, types) {
  if (typeof text !== 'string' || !text.length || text.length > 65536) return null;
  const scanType = format === 'qr_code' ? 'qrCode' : imageBarcodeFormats.includes(format) ? 'barCode' : null;
  return scanType && types.includes(scanType) ? { result: text, scanType, format } : null;
}
export function readCanvasQRCode(canvas, decode) {
  const context = canvas.getContext('2d');
  if (typeof context?.getImageData !== 'function' || typeof decode !== 'function') throw imageFailure('UNSUPPORTED', 'RGBA image decoding is unavailable');
  const width = canvas.width, height = canvas.height;
  const { data } = context.getImageData(0, 0, width, height);
  if (!(data instanceof Uint8ClampedArray) || data.length !== width * height * 4) throw imageFailure('MEDIA_ERROR', 'Canvas returned invalid RGBA pixels');
  const value = decode(data, width, height, { inversionAttempts: 'attemptBoth' });
  return imageScanCandidate(value?.data, 'qr_code', ['qrCode']);
}
