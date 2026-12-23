// Public names and the one shared canonical contract remain stable.
export * from './image-pixel-contract.ts';
import { createImagePixelsProvider } from './image-pixels-provider.ts';
import type { ImagePixelsAPI, ImagePixelsPort, ImagePixelsRunner } from './image-pixel-contract.ts';
export function createImagePixelsAPI(port: ImagePixelsPort | undefined, run: ImagePixelsRunner, assertActive: () => void): ImagePixelsAPI {
  return createImagePixelsProvider(port, run, assertActive);
}
