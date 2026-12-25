use super::*;

// Generated with encodeSvgaMovie: v2, 2x2, 30 fps, one empty vector frame.
const SAMPLE: &[u8] = b"CgMyLjASDg0AAABAFQAAAEAYHiABIgwKCGEudmVjdG9yEgA=";

#[test]
fn block_boundaries_and_invalid_lanes() {
    let mut output = [0u8; 195];
    for count in [15, 16, 17, 31, 32, 33, 64, 65] {
        let mut src = b"QUJD".repeat(count);
        assert_eq!(decode(&src, &mut output), Some(count * 3));
        assert_eq!(&output[..count * 3], b"ABC".repeat(count));
        for i in 0..src.len() - 4 {
            let old = src[i];
            for bad in [0, b'=', b'?', b'@', b'[', b'~', 127, 128, 255] {
                src[i] = bad;
                assert_eq!(decode(&src, &mut output), None);
            }
            src[i] = old;
        }
    }
}
#[test]
fn exact_capacity_and_truncated_scenes() {
    let mut dst = [0; 35];
    let read = |out: &mut [u8]| unsafe {
        mizar_svga_decode(SAMPLE.as_ptr(), SAMPLE.len(), out.as_mut_ptr(), out.len())
    };
    assert_eq!(read(&mut dst[1..]), 0);
    assert_eq!(read(&mut dst), 35);
    for end in 0..dst.len() {
        assert!(movie::check(&dst[..end]).is_none());
    }
    let mut invalid = dst.to_vec();
    invalid.extend([42, 0]);
    assert!(movie::check(&invalid).is_none()); // audio must already be stripped
    for i in 0..dst.len() {
        let mut mutated = dst;
        mutated[i] = 255;
        let _ = movie::check(&mutated);
    }
}

#[test]
fn canonical_padding_and_lengths() {
    let mut dst = [0; 16];
    for text in [b"A===", b"AA=A", b"QR==", b"QUJ=", b"!!AA", b"\xffAAA"] {
        assert_eq!(decode(text, &mut dst), None);
    }
    for (text, value) in [(b"QQ==", "A"), (b"QUI=", "AB"), (b"QUJD", "ABC")] {
        let n = decode(text, &mut dst).unwrap();
        assert_eq!(&dst[..n], value.as_bytes());
    }
    assert_eq!(
        unsafe { mizar_svga_decode(dst.as_ptr(), 4, dst.as_mut_ptr(), 4) },
        0
    );
    assert_eq!(
        unsafe { mizar_svga_decode(SAMPLE.as_ptr(), ENCODED + 4, dst.as_mut_ptr(), 4) },
        0
    );
}
