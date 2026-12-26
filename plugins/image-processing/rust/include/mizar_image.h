#ifndef MIZAR_IMAGE_H
#define MIZAR_IMAGE_H
#include <stddef.h>
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/* Downscale four interleaved 8-bit channels without changing channel order.
 * Buffers must remain valid, non-overlapping and locked for this synchronous
 * call. Strides and lengths are bytes. 0 = success; nonzero = use system path. */
int32_t mizar_image_resize_rgba8(const uint8_t *src, size_t src_len,
    uint32_t src_w, uint32_t src_h, size_t src_stride,
    uint8_t *dst, size_t dst_len, uint32_t dst_w, uint32_t dst_h, size_t dst_stride);

/* In-place straight sRGB RGBA8, <=2 MiB. 1 gray, 2 invert, 3 sepia (amount=0),
 * 4 brightness, 5 contrast (amount in [-1,1]). Returns 0 on success. */
int32_t mizar_image_filter_rgba8(uint8_t *pixels, size_t len, uint32_t kind, double amount);

/* Opaque, square QR matrix, including caller-supplied quiet zone, in an
 * exclusively locked RGBA8 canvas. ASCII '0' white, '1' black in row order.
 * Nonzero status never modifies the destination. */
int32_t mizar_image_qr_rgba8(const uint8_t *cells, size_t len, uint32_t modules,
    uint8_t *dst, size_t dst_len, uint32_t dst_w, uint32_t dst_h, size_t dst_stride,
    uint32_t x, uint32_t y, uint32_t size);

/* Private, locked, non-overlapping sRGB RGBA8 buffers. crop=1 copies the
 * indicated source rectangle into the whole destination. Otherwise the
 * rectangle places an unscaled image under the supplied canvas affine.
 * Alpha is premultiplied (opaque=0), ignored RGBX (1), or known 255 (2).
 * 0 = done. Any other result leaves the canvas untouched for fallback. */
typedef struct {
    double x, y, width, height, opacity, a, b, c, d, tx, ty;
    uint32_t crop, opaque;
} MizarImageBlit;
int32_t mizar_image_blit_rgba8(const uint8_t *src, size_t src_len,
    uint32_t src_w, uint32_t src_h, size_t src_stride,
    uint8_t *dst, size_t dst_len, uint32_t dst_w, uint32_t dst_h, size_t dst_stride,
    MizarImageBlit spec);

#ifdef __cplusplus
}
#endif
#endif
