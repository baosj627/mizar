import { encodeRgbaPng } from './image-fixture.mjs';

// Fixed synthetic QR data, not a general encoder or an application endpoint.
// Version 3 / correction Q matrix. No files, accounts or remote services are read.
export const scanFixtureText = 'mizar:scan-image:fixture-v1';
const rows = [
  '11111110011001000110001111111',
  '10000010111010110110001000001',
  '10111010111111000011001011101',
  '10111010011100111100001011101',
  '10111010001010000001101011101',
  '10000010010111000111001000001',
  '11111110101010101010101111111',
  '00000000011110000001000000000',
  '01110110000001000010100000110',
  '10111101011111111111001111011',
  '11111110010101100100101000010',
  '01011101001101011010100100011',
  '00001111110000011100000100101',
  '01000000011001111101011100001',
  '10111011010110010001101010011',
  '00100101000001110000011011011',
  '10111110100010100100010011001',
  '00010001110001000110100101100',
  '10110011011010000000110011000',
  '00110100011000011110011001111',
  '01001010001010111110111110100',
  '00000000110000001110100010101',
  '11111110010011001011101010000',
  '10000010101001010100100010011',
  '10111010001101111000111110100',
  '10111010110001000101010010010',
  '10111010111111000001000101001',
  '10000010110101110000100111010',
  '11111110010110100010110101010',
];
export function createScanFixturePixels() {
  const scale = 8, quiet = 4, width = (rows.length + quiet * 2) * scale, height = width;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows.length; x++) {
    if (rows[y][x] !== '1') continue;
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
      const offset = (((y + quiet) * scale + dy) * width + (x + quiet) * scale + dx) * 4;
      data[offset] = 0; data[offset + 1] = 0; data[offset + 2] = 0;
    }
  }
  return { width, height, data };
}
export function createScanFixture() {
  const { width, height, data } = createScanFixturePixels();
  return encodeRgbaPng(width, height, data);
}
