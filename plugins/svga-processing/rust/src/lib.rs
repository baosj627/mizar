#![cfg_attr(not(test), no_std)]
use mizar_kernel::{disjoint, region, MIB};
mizar_kernel::native_boundary!();
mod movie;
mod prepare;
mod media;

const LIMIT: usize = 8 * MIB;
const ENCODED: usize = LIMIT.div_ceil(3) * 4;
const VALUES: [u8; 256] = {
    let mut table = [255; 256];
    let alphabet = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut i = 0;
    while i < 64 {
        table[alphabet[i] as usize] = i as u8;
        i += 1;
    }
    table
};

// Four interleaved columns of 16 independent quartets. Out-of-range indices
// become zero in TBL; explicitly reject non-ASCII before accepting the output.
#[cfg(all(target_arch = "aarch64", target_feature = "neon"))]
fn groups(src: &[u8], dst: &mut [u8]) -> Option<usize> {
    use core::arch::aarch64::*;
    let count = src.len() / 64;
    if count == 0 {
        return Some(0);
    }
    let output = dst.get_mut(..count * 48)?;
    // The lookup spans bytes 0..128. Every load and store below is exactly
    // the size of one complete chunk; the padded quartet stays scalar.
    unsafe {
        let lo = vld1q_u8_x4(VALUES.as_ptr());
        let hi = vld1q_u8_x4(VALUES.as_ptr().add(64));
        let mut invalid = vdupq_n_u8(0);
        for (chunk, out) in src.chunks_exact(64).zip(output.chunks_exact_mut(48)) {
            let input = vld4q_u8(chunk.as_ptr());
            let mut map = |x| {
                let first = vqtbl4q_u8(lo, x);
                let value = vqtbx4q_u8(first, hi, vsubq_u8(x, vdupq_n_u8(64)));
                invalid = vorrq_u8(invalid, vorrq_u8(x, value));
                value
            };
            let (a, b, c, d) = (map(input.0), map(input.1), map(input.2), map(input.3));
            vst3q_u8(
                out.as_mut_ptr(),
                uint8x16x3_t(
                    vorrq_u8(vshlq_n_u8::<2>(a), vshrq_n_u8::<4>(b)),
                    vorrq_u8(vshlq_n_u8::<4>(b), vshrq_n_u8::<2>(c)),
                    vorrq_u8(vshlq_n_u8::<6>(c), d),
                ),
            );
        }
        if vmaxvq_u8(invalid) >= 128 {
            return None;
        }
    }
    Some(count)
}

// Decode directly into the host's protobuf buffer. Never allocate a second
// inflated scene or hand ownership of a Rust allocation to a platform SDK.
fn decode(src: &[u8], out: &mut [u8]) -> Option<usize> {
    if src.len() % 4 != 0 {
        return None;
    }
    let (body, last) = src.split_last_chunk::<4>()?;
    let pad = (last[3] == b'=') as usize + (last[2] == b'=') as usize;
    let size = src.len() / 4 * 3 - pad;
    if size > LIMIT || size > out.len() {
        return None;
    }
    let (buf, tail) = out[..size].split_at_mut(body.len() / 4 * 3);
    #[cfg(all(target_arch = "aarch64", target_feature = "neon"))]
    let (body, buf) = {
        let n = groups(body, buf)?;
        (&body[n * 64..], &mut buf[n * 48..])
    };
    let mut bad = 0;
    for (q, dst) in body.chunks_exact(4).zip(buf.chunks_exact_mut(3)) {
        let a = VALUES[q[0] as usize];
        let b = VALUES[q[1] as usize];
        let c = VALUES[q[2] as usize];
        let d = VALUES[q[3] as usize];
        bad |= a | b | c | d;
        dst[0] = (a << 2) | (b >> 4);
        dst[1] = (b << 4) | (c >> 2);
        dst[2] = (c << 6) | d;
    }
    let [a, b, c, d] = last.map(|x| VALUES[x as usize]);
    if bad | a | b > 63 {
        return None;
    }
    tail[0] = a << 2 | b >> 4;
    if pad == 2 {
        return (b & 15 == 0).then_some(size);
    }
    if c > 63 {
        return None;
    }
    tail[1] = b << 4 | c >> 2;
    if pad == 1 {
        return (c & 3 == 0).then_some(size);
    }
    if d > 63 {
        return None;
    }
    tail[2] = c << 6 | d;
    Some(size)
}

/// # Safety
/// src is a readable standard padded Base64 buffer; dst is a separate writable
/// allocation. Hosts must discard dst on failure, keeping the original SDK path.
#[no_mangle]
pub unsafe extern "C" fn mizar_svga_decode(
    src: *const u8,
    len: usize,
    dst: *mut u8,
    cap: usize,
) -> i32 {
    if len == 0
        || len % 4 != 0
        || !region(src, len, ENCODED)
        || !region(dst, cap, LIMIT + 2)
        || !disjoint(src, len, dst, cap)
    {
        return 0;
    }
    let input = core::slice::from_raw_parts(src, len);
    // Native malloc/new output may contain uninitialized bytes. Establish a
    // valid u8 slice before borrowing it; do not assume JNI zero-initialization.
    core::ptr::write_bytes(dst, 0, cap);
    let out = core::slice::from_raw_parts_mut(dst, cap);
    match decode(input, out) {
        Some(n) if movie::check(&out[..n]).is_some() => n as i32,
        _ => 0,
    }
}

#[cfg(test)]
mod tests;
