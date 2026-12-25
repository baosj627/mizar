#pragma once
#include <stddef.h>
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
/* Standard padded base64 of a normalized visual MovieEntity, <=8 MiB decoded.
 * Buffers cannot overlap. Returns bytes written, or 0 (discard output). */
int32_t mizar_svga_decode(const uint8_t *encoded, size_t len, uint8_t *out, size_t cap);
#ifdef __cplusplus
}
#endif
