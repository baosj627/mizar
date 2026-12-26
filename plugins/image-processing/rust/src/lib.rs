#![cfg_attr(not(test), no_std)]

use mizar_kernel::rgba_extent as extent;
mizar_kernel::native_boundary!();
mod blit;
mod filter;
mod qr;

// Pixel centres, 32 fractional bits. Downscaling guarantees nonnegative origins.
#[inline]
fn axis(input: u32, output: u32) -> (u64, u64) {
    // Two 16-bit steps keep division native on 32-bit ARM (no 64-bit division runtime).
    let numerator = input << 16;
    let high = numerator / output;
    let low = ((numerator % output) << 16) / output;
    let step = ((high as u64) << 16) | low as u64;
    ((step - 4294967296) / 2, step)
}

#[inline]
#[cfg(any(not(target_pointer_width = "64"), test))]
fn mix(a: u32, b: u32, w: u32) -> u32 {
    // Two independent 16-bit lanes. Maximum per lane: 255*256+128 < 65536.
    const MASK: u32 = 0x00ff00ff;
    let pair =
        |x: u32, y: u32| (((x & MASK) * (256 - w) + (y & MASK) * w + 0x00800080) >> 8) & MASK;
    pair(a, b) | (pair(a >> 8, b >> 8) << 8)
}

// Widen the even and odd bytes into four independent lanes once and
// keep them wide across both interpolation passes. The largest lane
// sum is 255 * 256 + 128, so neither multiplication nor addition carries.
#[cfg(target_pointer_width = "64")]
#[inline(always)]
fn filter(a: u32, b: u32, c: u32, d: u32, x: u32, y: u32) -> u32 {
    const MASK: u64 = 0x00ff00ff00ff00ff;
    let widen = |p: u32| (p as u64 | ((p as u64) << 24)) & MASK;
    let blend = |l: u64, r: u64, w: u32| {
        ((l * (256 - w as u64) + r * w as u64 + 0x0080008000800080) >> 8) & MASK
    };
    let v = blend(
        blend(widen(a), widen(b), x),
        blend(widen(c), widen(d), x),
        y,
    );
    (v & 0x00ff00ff | (v >> 24) & 0xff00ff00) as u32
}

#[cfg(not(target_pointer_width = "64"))]
#[inline(always)]
fn filter(a: u32, b: u32, c: u32, d: u32, x: u32, y: u32) -> u32 {
    mix(mix(a, b, x), mix(c, d, x), y)
}

// 3:2 maps each group of 3 pixels to two samples at 1/4 and 3/4.
// 2:1 uses the half-way sample. Keep the scalar path for any tail.
#[cfg(all(target_arch = "aarch64", target_feature = "neon"))]
#[inline]
unsafe fn regular_row<const THREE: bool>(
    top: *const u8,
    bottom: *const u8,
    out: *mut u8,
    count: usize,
    wy: u32,
) -> usize {
    use core::arch::aarch64::*;
    // ceil((a + floor((a+b)/2))/2) == floor((3a+b+2)/4).
    let quarter = |a, b| vrhaddq_u8(a, vhaddq_u8(a, b));
    let vertical = |a, b| match wy {
        64 => quarter(a, b),
        192 => quarter(b, a),
        _ => vrhaddq_u8(a, b),
    };
    let mut x = 0;
    if THREE {
        while x + 8 <= count {
            let load = |row: *const u8| {
                let p = vld3q_u32(row.add(x * 6).cast());
                let mid = vreinterpretq_u8_u32(p.1);
                (
                    quarter(vreinterpretq_u8_u32(p.0), mid),
                    quarter(vreinterpretq_u8_u32(p.2), mid),
                )
            };
            let (a, b) = load(top);
            let (c, d) = load(bottom);
            vst2q_u32(
                out.add(x * 4).cast(),
                uint32x4x2_t(
                    vreinterpretq_u32_u8(vertical(a, c)),
                    vreinterpretq_u32_u8(vertical(b, d)),
                ),
            );
            x += 8;
        }
    } else {
        while x + 4 <= count {
            let load = |row: *const u8| {
                let p = vld2q_u32(row.add(x * 8).cast());
                vrhaddq_u8(vreinterpretq_u8_u32(p.0), vreinterpretq_u8_u32(p.1))
            };
            vst1q_u8(out.add(x * 4), vertical(load(top), load(bottom)));
            x += 4;
        }
    }
    x
}

// Fixed-point 4:3 phases are 42, 127, 213 (not 128 in the middle:
// axis() rounds the 32-bit fractional step down). Use identical Q8 rounding.
#[cfg(all(target_arch = "aarch64", target_feature = "neon"))]
#[inline]
unsafe fn four_to_three_row(
    top: *const u8,
    bottom: *const u8,
    out: *mut u8,
    count: usize,
    wy: u32,
) -> usize {
    use core::arch::aarch64::*;
    let blend = |a: uint8x16_t, b: uint8x16_t, w: u8| {
        let l = vdupq_n_u8(0u8.wrapping_sub(w));
        let r = vdupq_n_u8(w);
        let lo = vmlal_u8(
            vmull_u8(vget_low_u8(a), vget_low_u8(l)),
            vget_low_u8(b),
            vget_low_u8(r),
        );
        let hi = vmlal_high_u8(vmull_high_u8(a, l), b, r);
        vrshrn_high_n_u16::<8>(vrshrn_n_u16::<8>(lo), hi)
    };
    let mut x = 0;
    while x + 12 <= count {
        let load = |row: *const u8| {
            let p = vld4q_u32(row.add(x / 3 * 16).cast());
            let a = vreinterpretq_u8_u32(p.0);
            let b = vreinterpretq_u8_u32(p.1);
            let c = vreinterpretq_u8_u32(p.2);
            let d = vreinterpretq_u8_u32(p.3);
            (blend(a, b, 42), blend(b, c, 127), blend(c, d, 213))
        };
        let (a, b, c) = load(top);
        let (d, e, f) = load(bottom);
        let vertical = |l, r| vreinterpretq_u32_u8(blend(l, r, wy as u8));
        vst3q_u32(
            out.add(x * 4).cast(),
            uint32x4x3_t(vertical(a, d), vertical(b, e), vertical(c, f)),
        );
        x += 12;
    }
    x
}

/// Resize interleaved byte pixels, preserving row padding and channel order.
///
/// # Safety
/// Caller owns and locks both buffers with the supplied byte capacities until
/// return. Source must be readable, destination exclusively writable.
#[no_mangle]
pub unsafe extern "C" fn mizar_image_resize_rgba8(
    src: *const u8,
    src_len: usize,
    sw: u32,
    sh: u32,
    ss: usize,
    dst: *mut u8,
    dst_len: usize,
    dw: u32,
    dh: u32,
    ds: usize,
) -> i32 {
    if src.is_null() || dst.is_null() || dw > sw || dh > sh {
        return 1;
    }
    let (Some(s), Some(d)) = (extent(sw, sh, ss), extent(dw, dh, ds)) else {
        return 1;
    };
    let (Some(se), Some(de)) = ((src as usize).checked_add(s), (dst as usize).checked_add(d))
    else {
        return 1;
    };
    if s > src_len || d > dst_len || ((src as usize) < de && (dst as usize) < se) {
        return 1;
    }

    let (x0, dx) = axis(sw, dw);
    let (mut cy, dy) = axis(sh, dh);
    for y in 0..dh as usize {
        let sy = (cy >> 32) as usize;
        let wy = ((cy >> 24) & 255) as u32;
        let top = src.add(sy * ss);
        let bottom = src.add((sy + 1).min(sh as usize - 1) * ss);
        let out = dst.add(y * ds);
        let start = 0;
        #[cfg(all(target_arch = "aarch64", target_feature = "neon"))]
        let start = if sw * 2 == dw * 3 && sh * 2 == dh * 3 {
            regular_row::<true>(top, bottom, out, dw as usize, wy)
        } else if sw == 2 * dw && sh == 2 * dh {
            regular_row::<false>(top, bottom, out, dw as usize, wy)
        } else if sw * 3 == dw * 4 && sh * 3 == dh * 4 {
            four_to_three_row(top, bottom, out, dw as usize, wy)
        } else {
            start
        };
        let mut cx = x0 + dx * start as u64;
        for x in start..dw as usize {
            let sx = (cx >> 32) as usize;
            let right = (sx + 1).min(sw as usize - 1);
            let wx = ((cx >> 24) & 255) as u32;
            let row = |p: *const u8| {
                let read = |col: usize| p.add(col * 4).cast::<u32>().read_unaligned();
                (read(sx), read(right))
            };
            let (a, b) = row(top);
            let (c, d) = row(bottom);
            out.add(x * 4)
                .cast::<u32>()
                .write_unaligned(filter(a, b, c, d, wx, wy));
            cx += dx;
        }
        cy += dy;
    }
    0
}

#[cfg(test)]
mod tests;
