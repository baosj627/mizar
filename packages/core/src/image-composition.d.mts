import type { ComposeImageOptions, RenderSignatureOptions } from './types.ts';
import type { ExtendedImageCompositionLayer } from './image-composition-features.ts';
export type NormalizedComposition = Omit<ComposeImageOptions, 'layers'> & { layers: ExtendedImageCompositionLayer[]; background: string; format: 'png' | 'jpeg'; quality: number; timeout: number };
export function snapshotComposition(input: unknown): NormalizedComposition;
export function snapshotSignature(input: RenderSignatureOptions | unknown): NormalizedComposition;
export function compositionInputIds(options: { layers: readonly ExtendedImageCompositionLayer[] }): string[];
