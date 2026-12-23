#import <Foundation/Foundation.h>
#include <math.h>
#include <stdint.h>

// 0 / 省略表示不限制；只接收 JavaScript 能精确表达的非负整数字节数。
static inline BOOL MizarOptionalByteLimit(id value, uint64_t *result) {
  if (!value) { *result = 0; return YES; }
  if (![value isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)value) == CFBooleanGetTypeID()) return NO;
  double number = [value doubleValue];
  if (!isfinite(number) || number < 0 || floor(number) != number || number > 9007199254740991.0) return NO;
  *result = [value unsignedLongLongValue]; return YES;
}

static inline BOOL MizarTransferExceeds(uint64_t loaded, uint64_t incoming, uint64_t maximum) {
  return incoming > UINT64_MAX - loaded || (maximum && (loaded > maximum || incoming > maximum - loaded));
}
