/** Numeric sizes retain their logical-px contract. Author responsive sizes as rpx strings. */
export type MzLength = number | `${number}rpx` | `${number}px`;
const round = (value: number) => Math.round(value * 1000) / 1000;
export const designLength = (pixels: number): string => `${round(pixels * 2)}rpx`;
export function cssLength(value: MzLength | undefined, defaultDesignPixels: number, min = 0, max = 4096): string {
  if (value === undefined) return designLength(defaultDesignPixels);
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < min || value > max) throw new TypeError('Length must be a finite logical-pixel value in range');
    return `${round(value)}px`;
  }
  const match = /^([+]?(?:\d+(?:\.\d*)?|\.\d+))(rpx|px)$/.exec(value);
  if (!match) throw new TypeError('Length must use px or rpx');
  const amount = Number(match[1]);
  const designPixels = match[2] === 'rpx' ? amount / 2 : amount;
  if (!Number.isFinite(amount) || designPixels < min || designPixels > max) throw new TypeError('Length is outside the supported design range');
  return `${round(amount)}${match[2]}`;
}
