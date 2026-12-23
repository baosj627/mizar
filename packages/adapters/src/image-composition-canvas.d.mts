import type { ComposeImageOptions, ImageCompositionLayer, ImageInfo } from '../../core/src/types.ts';
import type { ExtendedImageCompositionLayer, ImageCompositionCapabilities } from '../../core/src/image-composition-features.ts';
export function multiplyCompositionAffine(outer: readonly number[], inner: readonly number[]): number[];
export function compositionCanvasCapabilities(context: any): ImageCompositionCapabilities;
export function prepareCompositionCanvas(canvas: any, options: Omit<ComposeImageOptions, 'layers'> & {layers: readonly ExtendedImageCompositionLayer[]}): any;
export function compositionImageTransform(info: ImageInfo, layer: Extract<ImageCompositionLayer, { type: 'image' }>): number[];
export function drawCompositionLayer(context: any, layer: ExtendedImageCompositionLayer, source?: unknown, info?: ImageInfo): void;
