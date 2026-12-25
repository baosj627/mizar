use super::*;

const BASE: Blit = Blit {
    x: 0.,
    y: 0.,
    width: 3.,
    height: 2.,
    opacity: 1.,
    a: 1.,
    b: 0.,
    c: 0.,
    d: 1.,
    tx: 0.,
    ty: 0.,
    crop: 0,
    opaque: 0,
};
const SRC: [u8; 26] = [
    1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255, 77, 77, 4, 0, 0, 255, 5, 0, 0, 255, 6, 0, 0, 255,
];

fn run(o: Blit, w: u32, h: u32, out: &mut [u8]) -> i32 {
    unsafe {
        mizar_image_blit_rgba8(
            SRC.as_ptr(),
            SRC.len(),
            3,
            2,
            14,
            out.as_mut_ptr(),
            out.len(),
            w,
            h,
            w as usize * 4,
            o,
        )
    }
}

#[test]
fn crop_and_quarter_turns() {
    let mut dst = [42; 24];
    assert_eq!(
        run(
            Blit {
                x: 1.,
                width: 2.,
                crop: 1,
                ..BASE
            },
            2,
            2,
            &mut dst
        ),
        0
    );
    assert_eq!([dst[0], dst[4], dst[8], dst[12], dst[16]], [2, 3, 5, 6, 42]);
    for (o, w, h, expected) in [
        (BASE, 3, 2, [1, 2, 3, 4, 5, 6]),
        (
            Blit {
                a: 0.,
                b: 1.,
                c: -1.,
                d: 0.,
                tx: 2.,
                ..BASE
            },
            2,
            3,
            [4, 1, 5, 2, 6, 3],
        ),
        (
            Blit {
                a: -1.,
                d: -1.,
                tx: 3.,
                ty: 2.,
                ..BASE
            },
            3,
            2,
            [6, 5, 4, 3, 2, 1],
        ),
        (
            Blit {
                a: 0.,
                b: -1.,
                c: 1.,
                d: 0.,
                ty: 3.,
                ..BASE
            },
            2,
            3,
            [3, 6, 2, 5, 1, 4],
        ),
    ] {
        assert_eq!(run(o, w, h, &mut dst), 0);
        for (pixel, red) in dst.chunks_exact(4).zip(expected) {
            assert_eq!(pixel, [red, 0, 0, 255]);
        }
    }
}

#[test]
fn premultiplied_watermark_and_layer_order() {
    let mut dst = [0, 0, 255, 255, 0, 0, 255, 255, 9, 9, 9, 9];
    for _ in 0..2 {
        let p = [128u8, 0, 0, 128];
        let spec = Blit {
            x: 1.,
            width: 1.,
            height: 1.,
            opacity: 0.5,
            ..BASE
        };
        assert_eq!(
            unsafe {
                mizar_image_blit_rgba8(
                    p.as_ptr(),
                    4,
                    1,
                    1,
                    4,
                    dst.as_mut_ptr(),
                    dst.len(),
                    2,
                    1,
                    12,
                    spec,
                )
            },
            0
        );
    }
    assert_eq!(dst, [0, 0, 255, 255, 112, 0, 143, 255, 9, 9, 9, 9]);
    for i in 0..=255u16 {
        for a in 0..=255u16 {
            assert_eq!(scale(i as u8, a as u8) as u16, (i * a + 127) / 255);
        }
    }
}

#[test]
fn vector_blend_matches_scalar_on_padded_rows_and_tails() {
    let mut src = [0u8; 3 * 139];
    for (i, v) in src.iter_mut().enumerate() {
        *v = (i * 51 + 13) as u8;
    }
    for a in [0u8, 1, 64, 128, 153, 254, 255] {
        let mut out = [123u8; 3 * 141];
        let mut expected = out;
        for y in 0..3 {
            for x in 0..34 {
                let i = y * 139 + x * 4;
                let j = y * 141 + x * 4;
                let alpha = src[i + 3];
                for c in 0..3 {
                    src[i + c] = src[i + c].min(alpha);
                }
                for c in 0..4 {
                    expected[j + c] = scale(src[i + c], a) + scale(123, 255 - scale(alpha, a));
                }
            }
        }
        let spec = Blit {
            width: 34.,
            height: 3.,
            opacity: a as f64 / 255.,
            ..BASE
        };
        assert_eq!(
            unsafe {
                mizar_image_blit_rgba8(
                    src.as_ptr(),
                    src.len(),
                    34,
                    3,
                    139,
                    out.as_mut_ptr(),
                    out.len(),
                    34,
                    3,
                    141,
                    spec,
                )
            },
            0
        );
        assert_eq!(out, expected);
    }
}

#[test]
fn invalid_blit_never_modifies_canvas() {
    let mut out = [77u8; 24];
    for o in [
        Blit { x: 0.5, ..BASE },
        Blit { a: 0.01, ..BASE },
        Blit {
            tx: f64::NAN,
            ..BASE
        },
        Blit {
            y: 1.,
            crop: 1,
            ..BASE
        },
        Blit { x: 1., ..BASE },
        Blit {
            opacity: 1.01,
            ..BASE
        },
    ] {
        assert_ne!(run(o, 3, 2, &mut out), 0);
    }
    assert_ne!(run(BASE, 3, 2, &mut out[..23]), 0);
    assert_ne!(
        unsafe {
            mizar_image_blit_rgba8(
                out.as_ptr(),
                24,
                3,
                2,
                12,
                out.as_mut_ptr(),
                24,
                3,
                2,
                12,
                BASE,
            )
        },
        0
    );
    assert_eq!(out, [77; 24]);
}
