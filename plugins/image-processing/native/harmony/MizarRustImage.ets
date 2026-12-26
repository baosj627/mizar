import { image } from '@kit.ImageKit';
import { colorSpaceManager } from '@kit.ArkGraphics2D';
import * as nativeImage from 'libmizar_image.so';

export async function drawQr(canvas: image.PixelMap, cells: string, modules: number,
  x: number, y: number, size: number): Promise<boolean | null> {
  return await nativeImage.qr(canvas, cells, modules, x, y, size);
}

// Only private, non-shared buffers cross this boundary. The owning pixel job
// retains both until the worker resolves, including late cancellation.
export async function filterPixels(input: ArrayBuffer, output: ArrayBuffer, width: number, height: number,
  stride: number, orientation: number, alpha: number, filter: string, amount: number): Promise<void> {
  const kind = ['grayscale', 'invert', 'sepia', 'brightness', 'contrast'].indexOf(filter) + 1;
  if (!await nativeImage.filter(input, output, width, height, stride, orientation, alpha, kind, amount)) {
    throw new Error('Native pixel filter failed.');
  }
}

export async function blitLayer(input: image.PixelMap, canvas: image.PixelMap, x: number, y: number,
  width: number, height: number, opacity: number, matrix: number[] | undefined): Promise<boolean | null> {
  try {
    if (input.getColorSpace().getColorSpaceName() !== colorSpaceManager.ColorSpace.SRGB ||
      canvas.getColorSpace().getColorSpaceName() !== colorSpaceManager.ColorSpace.SRGB) return false;
    const affine: number[] = matrix ?? [1, 0, 0, 1, 0, 0];
    if (affine[0] !== 0 && Math.abs(affine[0]) !== 1) return false;
    const result = await nativeImage.blit(input, canvas, [x, y, width, height, opacity].concat(affine));
    if (result === true || result === false) return result;
    return null;
  } catch (_) { return false; }
}

export async function cropPixels(source: image.ImageSource, width: number, height: number,
  x: number, y: number, dw: number, dh: number, check: () => void,
  release: (map: image.PixelMap) => Promise<boolean>, unsafeCleanup: () => void): Promise<image.PixelMap | undefined> {
  // Keep region decoding for small selections or very large source images.
  if (width * height > 8388608 || dw * dh * 2 < width * height) return undefined;
  let input: image.PixelMap | undefined = undefined;
  let output: image.PixelMap | undefined = undefined;
  let cleanupUnknown = false;
  try {
    input = await source.createPixelMapUsingAllocator({
      editable: true, desiredPixelFormat: image.PixelMapFormat.RGBA_8888,
      desiredDynamicRange: image.DecodingDynamicRange.SDR, desiredSize: { width: width, height: height },
      desiredColorSpace: colorSpaceManager.create(colorSpaceManager.ColorSpace.SRGB)
    }, image.AllocatorType.SHARE_MEMORY);
    check();
    const info = await input.getImageInfo();
    check();
    if (info.size.width === width && info.size.height === height &&
        input.getColorSpace().getColorSpaceName() === colorSpaceManager.ColorSpace.SRGB) {
      const result = await nativeImage.blit(input, undefined, [x, y, dw, dh, 1, 1, 0, 0, 1, 0, 0]);
      if (result === null) cleanupUnknown = true;
      else if (typeof result !== 'boolean') output = result;
    }
  } catch (_) {
    // Unsupported allocator, color space or native call: clean up first.
  } finally {
    if (input && !await release(input)) cleanupUnknown = true;
    if (cleanupUnknown && output) await release(output);
  }
  if (cleanupUnknown) { unsafeCleanup(); return undefined; }
  return output;
}

// The resize entry is projected only for ordinary, unrotated JPEG → JPEG compression.
// No public bridge or untrusted JS ever handles a PixelMap or an address.
export async function resizeJpeg(source: image.ImageSource, width: number, height: number,
  outWidth: number, outHeight: number, check: () => void,
  release: (map: image.PixelMap) => Promise<boolean>, unsafeCleanup: () => void): Promise<image.PixelMap | undefined> {
  let input: image.PixelMap | undefined = undefined;
  let output: image.PixelMap | undefined = undefined;
  let cleanupUnknown = false;
  try {
    // Limit temporary storage: let the JPEG decoder subsample powers of two
    // before applying the final fractional resize, up to 1/8 native sampling.
    let sample = 1;
    while (sample < 8 && width >= outWidth * sample * 2 && height >= outHeight * sample * 2) sample *= 2;
    const sw = Math.ceil(width / sample), sh = Math.ceil(height / sample);
    input = await source.createPixelMapUsingAllocator({
      editable: true, desiredPixelFormat: image.PixelMapFormat.RGBA_8888,
      desiredDynamicRange: image.DecodingDynamicRange.SDR, desiredSize: { width: sw, height: sh },
      desiredColorSpace: colorSpaceManager.create(colorSpaceManager.ColorSpace.SRGB)
    }, image.AllocatorType.SHARE_MEMORY);
    check();
    const decoded = await input.getImageInfo();
    check();
    if (decoded.size.width === sw && decoded.size.height === sh &&
      decoded.pixelFormat === image.PixelMapFormat.RGBA_8888) {
      if (sw === outWidth && sh === outHeight) {
        // Opaque JPEG decoded at the exact requested size: transfer ownership
        // instead of allocating, enqueuing and copying an identical bitmap.
        output = input;
        input = undefined;
      } else {
        const resized = await nativeImage.resize(input, outWidth, outHeight);
        if (resized === null) cleanupUnknown = true;
        else output = resized;
      }
    }
  } catch (_) {
    // Unsupported allocator, color space or native call: clean up first.
  } finally {
    if (input && !await release(input)) cleanupUnknown = true;
    if (cleanupUnknown && output) await release(output);
  }
  if (cleanupUnknown) { unsafeCleanup(); return undefined; }
  // On success the caller owns the returned map, including a late cancellation.
  return output;
}
