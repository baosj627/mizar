#pragma once
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <zlib.h>
#ifdef __cplusplus
extern "C" {
#endif
/* Standard padded base64 of a normalized visual MovieEntity, <=8 MiB decoded.
 * Buffers cannot overlap. Returns bytes written, or 0 (discard output). */
int32_t mizar_svga_decode(const uint8_t *encoded, size_t len, uint8_t *out, size_t cap);

/* Host zlib, bounded output, exact stream consumption (including ZIP raw
 * streams). Never hand compressed data to a platform player. */
typedef struct { uint8_t *data; size_t size; } MizarSvgaBytes;
typedef int (*MizarSvgaInflate)(const uint8_t *, size_t, int, MizarSvgaBytes *);
int32_t mizar_svga_preflight(const uint8_t *, size_t, MizarSvgaInflate, MizarSvgaBytes *);
static inline int mizar_svga_expand(const uint8_t *input, size_t size, int raw, MizarSvgaBytes *result) {
    z_stream stream;
    memset(&stream, 0, sizeof(stream));
    if (size > 8388608 || inflateInit2(&stream, raw ? -15 : 15) != Z_OK) return 0;
    stream.next_in = (Bytef *)input;
    stream.avail_in = (uInt)size;
    uint8_t *bytes = NULL;
    int accepted = 0;
    for (size_t cap = 65536; cap <= 8388608; cap *= 2) {
        uint8_t *grown = (uint8_t *)realloc(bytes, cap);
        if (!grown) break;
        bytes = grown;
        stream.next_out = bytes + stream.total_out;
        stream.avail_out = (uInt)(cap - stream.total_out);
        int status = inflate(&stream, Z_NO_FLUSH);
        if (status == Z_STREAM_END) {
            accepted = !stream.avail_in && stream.total_out > 0;
            break;
        }
        if (status != Z_OK || stream.avail_out) break;
    }
    if (accepted) { result->data = bytes; result->size = stream.total_out; }
    else free(bytes);
    inflateEnd(&stream);
    return accepted;
}
/* Packet: little-endian u32 metadata length, ASCII JSON (info/audio), then
 * normalized visual protobuf. The caller owns the result and must free it. */
static inline MizarSvgaBytes mizar_svga_prepare(const char *src, size_t n) {
    MizarSvgaBytes packet = { NULL, 0 };
    mizar_svga_preflight((const uint8_t *)src, n, mizar_svga_expand, &packet);
    return packet;
}
#ifdef __cplusplus
}
#endif
