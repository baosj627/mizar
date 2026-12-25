use mizar_kernel::{region, INVALID, MIB};

// Match Math.round even for an exact half-minus-epsilon (v + 0.5 may
// itself round up); a float -> u8 cast is saturating in Rust.
#[inline]
fn byte(v: f64) -> u8 {
    let whole = v as u8;
    whole.saturating_add((v - whole as f64 >= 0.5) as u8)
}

// Handle eight pixels at a time. Integer thousandths are exact except at
// half-byte ties, where the JS double-precision addition order is observable.
// Leave those rare groups to the reference path; do not approximate them.
#[cfg(all(target_arch = "aarch64", target_feature = "neon"))]
fn sepia8(group: &mut [u8; 32]) -> bool {
    use core::arch::aarch64::*;
    // Exactly 32 readable/writable bytes; the interleaved load has no alignment requirement.
    unsafe {
        let rgba = vld4_u8(group.as_ptr());
        let (r, g, b) = (vmovl_u8(rgba.0), vmovl_u8(rgba.1), vmovl_u8(rgba.2));
        let mut ties = vdupq_n_u32(0);
        let mut channel = |cr: u16, cg: u16, cb: u16| {
            let mut half = |r, g, b| {
                let sum = vmlal_n_u16(vmlal_n_u16(vmull_n_u16(r, cr), g, cg), b, cb);
                let biased = vaddq_u32(sum, vdupq_n_u32(500));
                // floor(n / 1000) for 0 <= n <= 345005: divide by 8, then
                // multiply by ceil(2^23 / 125). Error < 1/125, no u32 wrap.
                let q = vshrq_n_u32::<23>(vmulq_n_u32(vshrq_n_u32::<3>(biased), 67109));
                ties = vorrq_u32(ties, vceqq_u32(biased, vmulq_n_u32(q, 1000)));
                vmovn_u32(q)
            };
            let lo = half(vget_low_u16(r), vget_low_u16(g), vget_low_u16(b));
            let hi = half(vget_high_u16(r), vget_high_u16(g), vget_high_u16(b));
            vqmovn_u16(vcombine_u16(lo, hi))
        };
        let red = channel(393, 769, 189);
        let green = channel(349, 686, 168);
        let blue = channel(272, 534, 131);
        if vmaxvq_u32(ties) != 0 {
            return false;
        }
        let mask = vceqz_u8(rgba.3);
        vst4_u8(
            group.as_mut_ptr(),
            uint8x8x4_t(
                vbsl_u8(mask, rgba.0, red),
                vbsl_u8(mask, rgba.1, green),
                vbsl_u8(mask, rgba.2, blue),
                rgba.3,
            ),
        );
        true
    }
}

#[inline]
fn sepia(p: &mut [u8]) {
    if p[3] == 0 {
        return;
    }
    let (r, g, b) = (p[0] as f64, p[1] as f64, p[2] as f64);
    p[0] = byte(0.393 * r + 0.769 * g + 0.189 * b);
    p[1] = byte(0.349 * r + 0.686 * g + 0.168 * b);
    p[2] = byte(0.272 * r + 0.534 * g + 0.131 * b);
}

/// # Safety
/// pixels is an exclusive, initialized straight RGBA8 plane of len bytes.
#[no_mangle]
pub unsafe extern "C" fn mizar_image_filter_rgba8(
    pixels: *mut u8,
    len: usize,
    kind: u32,
    amount: f64,
) -> i32 {
    if !region(pixels, len, 2 * MIB)
        || len == 0
        || len % 4 != 0
        || !(1..=5).contains(&kind)
        || !(-1.0..=1.0).contains(&amount)
        || (kind <= 3 && amount != 0.0)
    {
        return INVALID;
    }
    let bytes = core::slice::from_raw_parts_mut(pixels, len);
    if kind == 3 {
        #[cfg(all(target_arch = "aarch64", target_feature = "neon"))]
        let bytes = {
            let (groups, tail) = bytes.as_chunks_mut::<32>();
            for group in groups {
                if !sepia8(group) {
                    group.chunks_exact_mut(4).for_each(sepia);
                }
            }
            tail
        };
        bytes.chunks_exact_mut(4).for_each(sepia);
    } else if kind >= 4 {
        // One small lookup table instead of floating-point math for every channel.
        let mut table = [0u8; 256];
        for (i, entry) in table.iter_mut().enumerate() {
            *entry = byte(if kind == 4 {
                i as f64 + amount * 255.0
            } else {
                (i as f64 - 127.5) * (1.0 + amount) + 127.5
            });
        }
        for p in bytes.chunks_exact_mut(4) {
            if p[3] != 0 {
                for c in &mut p[..3] {
                    *c = table[*c as usize];
                }
            }
        }
    } else {
        for p in bytes.chunks_exact_mut(4) {
            if p[3] == 0 {
                continue;
            }
            match kind {
                1 => {
                    let v = (54 * p[0] as u32 + 183 * p[1] as u32 + 19 * p[2] as u32 + 128) >> 8;
                    p[..3].fill(v as u8);
                }
                _ => {
                    p[0] ^= 255;
                    p[1] ^= 255;
                    p[2] ^= 255;
                }
            }
        }
    }
    0
}

#[test]
fn sepia_matches_js_rounding_and_alpha_in_all_lanes() {
    let mut input = [0u8; 4 * 259];
    for g in 0..256 {
        for (i, p) in input.chunks_exact_mut(4).enumerate() {
            p.copy_from_slice(&[i as u8, g as u8, (i * 37 + g * 3) as u8, (i + g) as u8]);
        }
        let mut reference = input;
        reference.chunks_exact_mut(4).for_each(sepia);
        assert_eq!(
            unsafe { mizar_image_filter_rgba8(input.as_mut_ptr(), input.len(), 3, 0.0) },
            0
        );
        assert_eq!(input, reference);
    }
}

#[test]
fn colors_and_bounds() {
    for (kind, amount, expected) in [
        (1, 0.0, [54, 54, 54]),
        (2, 0.0, [0, 255, 255]),
        (3, 0.0, [100, 89, 69]),
        (4, -0.5, [128, 0, 0]),
        (5, -1.0, [128, 128, 128]),
    ] {
        let mut p = [255, 0, 0, 128, 42, 23, 3, 0];
        assert_eq!(
            unsafe { mizar_image_filter_rgba8(p.as_mut_ptr(), p.len(), kind, amount) },
            0
        );
        assert_eq!(&p[..3], &expected);
        assert_eq!(&p[3..], &[128, 42, 23, 3, 0]);
    }
    for (len, kind, amount) in [
        (4, 0, 0.0),
        (4, 5, f64::NAN),
        (3, 2, 0.0),
        (4, 3, 1.0),
        (2 * MIB + 4, 1, 0.0),
    ] {
        let mut p = [31; 4];
        assert_eq!(
            unsafe { mizar_image_filter_rgba8(p.as_mut_ptr(), len, kind, amount) },
            INVALID
        );
        assert_eq!(p, [31; 4]);
    }
}
