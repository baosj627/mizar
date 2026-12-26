#pragma once
#include <stdint.h>
#include <stddef.h>
#ifdef __cplusplus
extern "C" {
#endif
int32_t mizar_policy_network(int32_t flags, int32_t timeout_ms);
// UTF-16 code units. Only 1 proves validity; otherwise use the host parser.
int32_t mizar_policy_storage_json(const uint16_t *units, size_t length);
// -2: use the host comparator. No parsing into fixed-size integers.
int32_t mizar_policy_compare(const char *a, size_t na, const char *b, size_t nb);
// Pairs (offset,size); returns reusable bytes or -1 for invalid layout.
int32_t mizar_policy_segments(const int32_t *pairs, size_t words, int32_t limit);
// In/out pairs (age in ms, LRU order). Replaces age with 1 (remove) or 0 (keep).
int32_t mizar_policy_cache(double *pairs, size_t words, double ttl, double skew, int32_t maximum);
#ifdef __cplusplus
}
#endif
