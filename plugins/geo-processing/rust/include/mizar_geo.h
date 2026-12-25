#pragma once
#include <stdint.h>
#include <stddef.h>
#ifdef __cplusplus
extern "C" {
#endif
// CSV: nonnegative tolerance, then quantized x,y pairs. Returns retained indices as CSV.
// Disjoint buffers; no NUL terminator. Returns bytes written or a negative fallback signal.
// Maximum: 4096 items, 131072 input bytes, 32768 output bytes.
int32_t mizar_geo_batch(const uint8_t *input, size_t len, uint8_t *output, size_t cap);
#ifdef __cplusplus
}
#endif
