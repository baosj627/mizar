import type { ManagedFile, ManagedImage, ImageInfo, ComposeImageOptions, ImageInfoOptions, CompressImageOptions, CropImageOptions, ScanImageOptions, ScanCodeResult, SaveImageToPhotosAlbumOptions, SaveImageToPhotosAlbumResult } from '../../core/src/types.ts';
import type { ImageCompositionCapabilities } from '../../core/src/image-composition-features.ts';
import type { createImageTaskRuntime } from './image-task.mjs';
export interface WebImageResources {
  acquire(id: string): { file: Blob; release(): void };
  reserve(bytes: number): object;
  unreserve(token: object): void;
  register(file: Blob, token: object): ManagedFile;
  release(id: string): void;
}
export function createWebImageRuntime(browser: Window | undefined, resources: WebImageResources): ReturnType<typeof createImageTaskRuntime> & {
  supported: Record<string, boolean>;
  getImageCompositionCapabilities(): Promise<ImageCompositionCapabilities>;
  composeImage(input: ComposeImageOptions): Promise<ManagedImage>;
  getImageInfo(input: ImageInfoOptions): Promise<ImageInfo>;
  compressImage(input: CompressImageOptions): Promise<ManagedImage>;
  cropImage(input: CropImageOptions): Promise<ManagedImage>;
  scanImage(input: ScanImageOptions): Promise<ScanCodeResult>;
  saveImageToPhotosAlbum(input: SaveImageToPhotosAlbumOptions): Promise<SaveImageToPhotosAlbumResult>;
};
