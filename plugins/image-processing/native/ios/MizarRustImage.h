#pragma once
#import <Foundation/Foundation.h>
#import <CoreGraphics/CoreGraphics.h>
#import <Accelerate/Accelerate.h>
#import <ImageIO/ImageIO.h>
#include <sys/mman.h>
#include <stdbool.h>
#include "../../rust/include/mizar_image.h"

// Limit one short-lived pixel buffer to 32 MiB; allow padded ImageIO rows.
static inline bool MizarCanCopyRustImage(CGImageRef image) {
  size_t height = CGImageGetHeight(image), stride = CGImageGetBytesPerRow(image);
  return height && stride >= 4 * CGImageGetWidth(image) && stride <= (32 * 1024 * 1024) / height;
}

// Crops and image layers use the canvas' premultiplied byte order, including
// transparent PNGs. Convert a single bounded input, never duplicate the canvas.
static inline bool MizarTryRustBlit(CGImageRef image, CGContextRef output, NSDictionary *rect,
                                   bool crop, bool (^cancelled)(void)) {
  const size_t w = CGImageGetWidth(image), h = CGImageGetHeight(image);
  const size_t dw = CGBitmapContextGetWidth(output), dh = CGBitmapContextGetHeight(output);
  const size_t ds = CGBitmapContextGetBytesPerRow(output);
  const double width = [rect[@"width"] doubleValue], height = [rect[@"height"] doubleValue];
  CGColorSpaceRef color = CGBitmapContextGetColorSpace(output);
  if (width != (crop ? dw : w) || height != (crop ? dh : h) ||
      !w || !h || w > 8192 || h > 8192 || w * h > 8 * 1024 * 1024 ||
      CGImageGetBitsPerComponent(image) != 8 || CGImageGetBytesPerRow(image) > (32 * 1024 * 1024) / h ||
      !CGImageGetColorSpace(image) || !color || !CFEqual(CGImageGetColorSpace(image), color) ||
      CGImageGetDecode(image) || !ds || ds * dh > (220 - 8 - 64) * 1024 * 1024 || cancelled()) return false;
  NSArray *m = rect[@"transform"];
  if (m && (m.count != 6 || (fabs([m[0] doubleValue]) != 1 && [m[0] doubleValue] != 0))) return false;
  MizarImageBlit spec = {
    [rect[@"x"] doubleValue], [rect[@"y"] doubleValue], width, height,
    rect[@"opacity"] ? [rect[@"opacity"] doubleValue] : 1,
    m ? [m[0] doubleValue] : 1, [m[1] doubleValue], [m[2] doubleValue],
    m ? [m[3] doubleValue] : 1, [m[4] doubleValue], [m[5] doubleValue], crop, 0
  };
  const size_t bytes = w * h * 4;
  void *data = mmap(NULL, bytes, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANON, -1, 0);
  if (data == MAP_FAILED) return false;
  vImage_Buffer buffer = {data, h, w, w * 4};
  vImage_CGImageFormat format = {8, 32, color, kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big,
                                 0, NULL, kCGRenderingIntentDefault};
  const vImage_Error status = vImageBuffer_InitWithCGImage(&buffer, &format, NULL, image, kvImageNoAllocate);
  CGContextFlush(output);
  bool ok = status == kvImageNoError && !cancelled() && mizar_image_blit_rgba8(
      data, bytes, (uint32_t)w, (uint32_t)h, w * 4, CGBitmapContextGetData(output),
      ds * dh, (uint32_t)dw, (uint32_t)dh, ds, spec) == 0;
  munmap(data, bytes);
  return ok;
}

// Only for upright JPEG downscales. Use a lazy provider so that a full
// decoded image is not pinned alongside the input supplied to Rust.
static inline CGImageRef MizarCreateRustJPEG(CGImageSourceRef source, size_t width, size_t height,
                                            size_t outWidth, size_t outHeight) {
  size_t factor = 1;
  // Large JPEGs only: keep >= 25% linear headroom for Rust's final resize.
  // Require exact divisions to avoid edge rounding and never upscale.
  while (width / factor * (height / factor) > 8 * 1024 * 1024 && factor < 8 &&
         width % (factor * 2) == 0 && height % (factor * 2) == 0 &&
         width / (factor * 2) * 4 >= outWidth * 5 && height / (factor * 2) * 4 >= outHeight * 5) {
    factor *= 2;
  }
  if (width / factor * (height / factor) > 8 * 1024 * 1024) return NULL;
  NSMutableDictionary *options = [@{(id)kCGImageSourceShouldCache:@NO, (id)kCGImageSourceShouldAllowFloat:@NO} mutableCopy];
  if (factor > 1) options[(id)kCGImageSourceSubsampleFactor] = @(factor);
  CGImageRef image = CGImageSourceCreateImageAtIndex(source, 0, (__bridge CFDictionaryRef)options);
  if (!image) return NULL;
  if (CGImageGetWidth(image) == width / factor && CGImageGetHeight(image) == height / factor) return image;
  CGImageRelease(image);
  return NULL;
}

// Only called for validated, upright JPEGs. Keep ImageIO's decoded RGBX
// buffer. Gray, CMYK, P3 and other layouts still need CoreGraphics rendering.
static inline bool MizarTryRustResize(CGImageRef image, CGContextRef output, bool (^cancelled)(void)) {
  const size_t width = CGImageGetWidth(image), height = CGImageGetHeight(image);
  const size_t outWidth = CGBitmapContextGetWidth(output), outHeight = CGBitmapContextGetHeight(output);
  const size_t stride = CGImageGetBytesPerRow(image), outStride = CGBitmapContextGetBytesPerRow(output);
  if (!MizarCanCopyRustImage(image) || outWidth > width || outHeight > height ||
      (outWidth == width && outHeight == height)) return false;
  const CGBitmapInfo order = CGImageGetBitmapInfo(image) & kCGBitmapByteOrderMask;
  if (CGImageGetBitsPerComponent(image) != 8 || CGImageGetBitsPerPixel(image) != 32 ||
      CGImageGetAlphaInfo(image) != kCGImageAlphaNoneSkipLast || CGImageGetDecode(image) ||
      (order != kCGBitmapByteOrderDefault && order != kCGBitmapByteOrder32Big) ||
      !CGImageGetColorSpace(image) || !CFEqual(CGImageGetColorSpace(image), CGBitmapContextGetColorSpace(output))) return false;

  // Ask vImage for a 1:1 transfer into bounded anonymous memory. Unlike
  // CGDataProviderCopyData, the buffer leaves the process on munmap even
  // when many consecutive images would otherwise fill allocator caches.
  const size_t bytes = stride * height;
  if (cancelled() || 2 * bytes + outStride * outHeight > (220 - 8) * 1024 * 1024) return false;
  void *data = mmap(NULL, bytes, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANON, -1, 0);
  if (data == MAP_FAILED) return false;
  vImage_Buffer buffer = {data, height, width, stride};
  vImage_CGImageFormat format = {8, 32, CGImageGetColorSpace(image), CGImageGetBitmapInfo(image), 0, NULL, kCGRenderingIntentDefault};
  vImage_Error status = vImageBuffer_InitWithCGImage(&buffer, &format, NULL, image, kvImageNoAllocate);
  uint8_t *dest = CGBitmapContextGetData(output);
  const bool ok = status == kvImageNoError && !cancelled() && mizar_image_resize_rgba8(
      data, bytes, (uint32_t)width, (uint32_t)height, stride,
      dest, outStride * outHeight, (uint32_t)outWidth, (uint32_t)outHeight, outStride) == 0;
  munmap(data, bytes);
  // RGBX's padding is not an alpha channel; the output is premultiplied RGBA.
  if (ok) for (size_t y = 0; y < outHeight; ++y)
    for (size_t x = 0; x < outWidth; ++x) dest[y * outStride + x * 4 + 3] = 255;
  return ok;
}
