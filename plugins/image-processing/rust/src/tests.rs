use super::*;

#[test]
fn fast_paths_match_original_two_pass_rounding_and_do_not_touch_padding() {
    for (sw, sh, dw, dh) in [
        (12, 3, 8, 2),
        (15, 12, 10, 8),
        (27, 15, 18, 10),
        (32, 24, 16, 12),
        (22, 12, 11, 6),
        (20, 32, 15, 24),
        (1280, 16, 960, 12),
        (52, 36, 39, 27),
        (257, 129, 131, 67),
        (64, 64, 64, 64),
        (256, 1, 1, 1),
    ] {
        for pad in [0usize, 3, 8] {
            let ss = sw as usize * 4 + pad;
            let ds = dw as usize * 4 + pad;
            let src: Vec<u8> = (0..sh as usize * ss)
                .map(|i| (i * 77 ^ i.wrapping_mul(76543) >> 5) as u8)
                .collect();
            let mut dst = vec![101; ds * dh as usize];
            let mut expected = dst.clone();
            let (x0, dx) = axis(sw, dw);
            let (y0, dy) = axis(sh, dh);
            for y in 0..dh as usize {
                let cy = y0 + dy * y as u64;
                let sy = (cy >> 32) as usize;
                for x in 0..dw as usize {
                    let cx = x0 + dx * x as u64;
                    let sx = (cx >> 32) as usize;
                    let row = |r: usize| {
                        let read = |col: usize| {
                            let p = r * ss + col * 4;
                            u32::from_ne_bytes(src[p..p + 4].try_into().unwrap())
                        };
                        mix(
                            read(sx),
                            read((sx + 1).min(sw as usize - 1)),
                            (cx >> 24) as u32 & 255,
                        )
                    };
                    let v = mix(
                        row(sy),
                        row((sy + 1).min(sh as usize - 1)),
                        (cy >> 24) as u32 & 255,
                    );
                    let p = y * ds + x * 4;
                    expected[p..p + 4].copy_from_slice(&v.to_ne_bytes());
                }
            }
            assert_eq!(
                unsafe {
                    mizar_image_resize_rgba8(
                        src.as_ptr(),
                        src.len(),
                        sw,
                        sh,
                        ss,
                        dst.as_mut_ptr(),
                        dst.len(),
                        dw,
                        dh,
                        ds,
                    )
                },
                0
            );
            assert_eq!(dst, expected, "{sw}x{sh} -> {dw}x{dh} pad={pad}");
        }
    }
}

#[test]
fn rejects_bad_buffers_before_writing() {
    let source = [7u8; 16];
    let mut dst = [99u8; 16];
    unsafe {
        let p = source.as_ptr();
        let q = dst.as_mut_ptr();
        for (src, len, w, h, stride, out, capacity, dw, dh, ds) in [
            (core::ptr::null(), 16, 2, 2, 8, q, 16, 2, 2, 8),
            (p, 16, 2, 2, 8, core::ptr::null_mut(), 16, 2, 2, 8),
            (p, 15, 2, 2, 8, q, 16, 2, 2, 8),
            (p, 16, 2, 2, 8, q, 15, 2, 2, 8),
            (p, 16, 2, 2, 7, q, 16, 1, 1, 4),
            (p, 16, 2, 2, 8, q, 16, 2, 2, 7),
            (p, 16, 2, 2, 8, q, 16, 3, 1, 12),
            (p, 16, 2, 2, 8, q, 16, 0, 1, 4),
            (p, 16, 2, 2, 8, q, 16, 1, 0, 4),
            (p, 16, 2, 2, usize::MAX, q, 16, 1, 1, 4),
            (p, 16, u32::MAX, 1, 8, q, 16, 1, 1, 4),
            (q.cast_const(), 16, 2, 2, 8, q.add(4), 12, 1, 1, 4),
        ] {
            assert_ne!(
                mizar_image_resize_rgba8(src, len, w, h, stride, out, capacity, dw, dh, ds),
                0
            );
        }
    }
    assert_eq!(dst, [99; 16]);
}

#[test]
fn honours_strides_and_matches_bilinear_reference() {
    for (sw, sh, dw, dh) in [
        (1, 1, 1, 1),
        (2, 2, 1, 1),
        (1, 5, 1, 3),
        (3, 1, 2, 1),
        (7, 9, 7, 9),
        (11, 13, 3, 7),
        (327, 183, 120, 59),
        (65535, 1, 32769, 1),
    ] {
        let ss = sw * 4 + 3;
        let ds = dw * 4 + 1;
        let src: Vec<_> = (0..sh * ss).map(|i| (i * 117 + (i >> 3)) as u8).collect();
        let mut dst = vec![47u8; dh * ds];
        unsafe {
            assert_eq!(
                mizar_image_resize_rgba8(
                    src.as_ptr(),
                    src.len(),
                    sw as u32,
                    sh as u32,
                    ss,
                    dst.as_mut_ptr(),
                    dst.len(),
                    dw as u32,
                    dh as u32,
                    ds
                ),
                0
            );
        }
        let center = |i, n, m| (i as f64 + 0.5) * n as f64 / m as f64 - 0.5;
        for y in 0..dh {
            assert_eq!(dst[(y + 1) * ds - 1], 47);
            let cy = center(y, sh, dh);
            for x in 0..dw {
                let cx = center(x, sw, dw);
                for c in 0..4 {
                    let get =
                        |a: usize, b: usize| src[b.min(sh - 1) * ss + a.min(sw - 1) * 4 + c] as f64;
                    let row = |b| {
                        get(cx as usize, b) * (1. - cx.fract())
                            + get(cx as usize + 1, b) * cx.fract()
                    };
                    let value =
                        row(cy as usize) * (1. - cy.fract()) + row(cy as usize + 1) * cy.fract();
                    let actual = dst[y * ds + x * 4 + c] as f64;
                    assert!((actual - value).abs() <= 3.0);
                    if sw == dw && sh == dh {
                        assert_eq!(actual, value);
                    }
                }
            }
        }
    }
}

#[test]
fn fixed_point_steps_keep_full_precision_on_arm32() {
    for input in [1, 17, 4032, 8192, 65535] {
        for output in 1..=input {
            let (origin, step) = axis(input, output);
            assert_eq!(step, ((input as u64) << 32) / output as u64);
            assert!((origin + (output - 1) as u64 * step) >> 32 < input as u64);
        }
    }
}
