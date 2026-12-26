import { image } from '@kit.ImageKit';

export const qr: (canvas: image.PixelMap, cells: string, modules: number, x: number, y: number,
  size: number) => Promise<boolean | null>;

/** New crop map or true for a composited layer; false means untouched. Null means uncertain cleanup. */
export const blit: (input: image.PixelMap, canvas: image.PixelMap | undefined,
  spec: number[]) => Promise<image.PixelMap | boolean | null>;

export const filter: (input: ArrayBuffer, output: ArrayBuffer, width: number, height: number, stride: number,
  orientation: number, alpha: number, kind: number, amount: number) => Promise<boolean>;

/** PixelMap: resized; undefined: use system path; null: native teardown unconfirmed. */
export const resize: (input: image.PixelMap, width: number, height: number) => Promise<image.PixelMap | undefined | null>;
