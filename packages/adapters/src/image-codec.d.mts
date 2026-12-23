import type { ImageInfo, CompressImageOptions, CropImageOptions } from '../../core/src/types.ts';
export const IMAGE_BYTES: number;
export function imageFailure(code: string, message: string): Error & { code: string };
export function inspectImage(data: ArrayBuffer | Uint8Array): { info: ImageInfo; stripped(): Uint8Array };
export function imageLayout(info: ImageInfo, options: CompressImageOptions | CropImageOptions): { width: number; height: number; transform: number[] };
export function paintImage(canvas: unknown, source: unknown, layout: ReturnType<typeof imageLayout>, format: string): void;
