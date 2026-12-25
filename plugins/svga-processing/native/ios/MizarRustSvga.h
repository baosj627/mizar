#pragma once
#import <Foundation/Foundation.h>
#include <stdlib.h>
#include "../../rust/include/mizar_svga.h"

// 只处理有界的视觉层，音轨和最终 protobuf/图片预算仍由播放器独立验证。
static inline NSData *MizarRustSvgaScene(NSString *encoded, NSUInteger limit) {
  NSUInteger length = encoded.length;
  if (!length || length % 4 || length > 4 * ((limit + 2) / 3)) return nil;
  // ASCII 字符串直接借用原有存储。UTF-16 字符串只分配一次定长缓冲，
  // 不创建需要 autorelease 的大 NSData，也不把非法字符替换为合法输入。
  CFStringRef string = (__bridge CFStringRef)encoded;
  const uint8_t *ascii = (const uint8_t *)CFStringGetCStringPtr(string, kCFStringEncodingUTF8);
  uint8_t *owned = NULL;
  if (!ascii) {
    owned = malloc(length);
    if (!owned) return nil;
    CFIndex used = 0;
    CFIndex converted = CFStringGetBytes(string, CFRangeMake(0, length), kCFStringEncodingASCII, 0, false,
                                         owned, length, &used);
    if (converted != (CFIndex)length || used != converted) { free(owned); return nil; }
    ascii = owned;
  }
  NSUInteger capacity = MIN(length / 4 * 3, limit);
  uint8_t *buffer = malloc(capacity);
  if (!buffer) { free(owned); return nil; }
  int32_t used = mizar_svga_decode(ascii, length, buffer, capacity);
  free(owned);
  if (used <= 0 || (NSUInteger)used > capacity) { free(buffer); return nil; }
  return [[NSData alloc] initWithBytesNoCopy:buffer length:(NSUInteger)used freeWhenDone:YES];
}
