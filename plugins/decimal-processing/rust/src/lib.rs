#![cfg_attr(not(test), no_std)]
//! 精确十进制求和。超出定长内核范围就交回同一 JS 实现，不截断、不舍入。
use core::{ptr, slice};
use mizar_kernel::{disjoint, region, INVALID, LIMIT};
mizar_kernel::native_boundary!();

fn number(token: &[u8]) -> Option<(i128, u32)> {
    let negative = token.first() == Some(&b'-');
    let digits = &token[negative as usize..];
    if !digits.first()?.is_ascii_digit() || !digits.last()?.is_ascii_digit() {
        return None;
    }
    let mut value = 0_i128;
    let mut fractional = false;
    let mut scale = 0;
    for &c in digits {
        match c {
            b'.' if !fractional => fractional = true,
            b'0'..=b'9' => {
                let digit = (c - b'0') as i128;
                value =
                    value
                        .checked_mul(10)?
                        .checked_add(if negative { -digit } else { digit })?;
                if fractional {
                    scale += 1;
                    if scale > 38 {
                        return None;
                    }
                }
            }
            _ => return None,
        }
    }
    Some((value, scale))
}

fn sum(input: &[u8]) -> Option<(i128, u32)> {
    let (mut total, mut scale) = (0_i128, 0_u32);
    for (i, token) in input.split(|&c| c == b',').enumerate() {
        if i >= 4096 {
            return None;
        }
        let (mut value, places) = number(token)?;
        if places > scale {
            total = total.checked_mul(10_i128.pow(places - scale))?;
            scale = places;
        } else if places < scale {
            value = value.checked_mul(10_i128.pow(scale - places))?;
        }
        total = total.checked_add(value)?;
    }
    Some((total, scale))
}

// At most 39 digits, sign and separator. An extra leading zero is needed
// only for magnitudes with <39 digits. No heap, formatting or floating point.
fn encode(buf: &mut [u8; 41], value: i128, mut places: u32) -> &[u8] {
    let mut magnitude = value.unsigned_abs();
    while places != 0 && magnitude % 10 == 0 {
        magnitude /= 10;
        places -= 1;
    }
    let mut pos = buf.len();
    loop {
        pos -= 1;
        buf[pos] = b'0' + (magnitude % 10) as u8;
        magnitude /= 10;
        if places != 0 {
            places -= 1;
            if places == 0 {
                pos -= 1;
                buf[pos] = b'.';
            }
        } else if magnitude == 0 {
            break;
        }
    }
    if value < 0 {
        pos -= 1;
        buf[pos] = b'-';
    }
    &buf[pos..]
}

/// # Safety
/// The caller lends readable input and exclusive writable output storage
/// for this call. Only the returned positive byte count is initialized.
#[no_mangle]
pub unsafe extern "C" fn mizar_decimal_batch(
    input: *const u8,
    len: usize,
    output: *mut u8,
    cap: usize,
) -> i32 {
    if !region(input, len, 131072)
        || !region(output, cap, 32768)
        || !disjoint(input, len, output, cap)
    {
        return INVALID;
    }
    let Some((value, scale)) = sum(slice::from_raw_parts(input, len)) else {
        return INVALID;
    };
    let mut buf = [0_u8; 41];
    let result = encode(&mut buf, value, scale);
    if cap < result.len() {
        return LIMIT;
    }
    ptr::copy_nonoverlapping(result.as_ptr(), output, result.len());
    result.len() as i32
}

#[cfg(test)]
mod tests {
    use super::*;

    fn check(src: &str, expected: &str) {
        let mut buf = [0xff; 42];
        let n =
            unsafe { mizar_decimal_batch(src.as_ptr(), src.len(), buf.as_mut_ptr(), buf.len()) };
        assert_eq!(n, expected.len() as i32);
        assert_eq!(&buf[..n as usize], expected.as_bytes());
        assert_eq!(buf[n as usize], 0xff);
    }

    #[test]
    fn exact_and_normalized() {
        check("0.1,0.2", "0.3");
        check("0.00030,0.090,-0.0904", "-0.0001");
        check("0,-0.000,2.00,-2", "0");
        check(
            "100000000000000000.101,-0.001,0.100",
            "100000000000000000.2",
        );
        check(
            "-1.70141183460469231731687303715884105728",
            "-1.70141183460469231731687303715884105728",
        );
        check(&i128::MIN.to_string(), &i128::MIN.to_string());
        check(&("1,".repeat(4095) + "1"), "4096");
    }

    #[test]
    fn rejects_overflow_instead_of_rounding() {
        for bad in [
            "",
            ",1",
            "1,",
            "-",
            "1e3",
            "2..3",
            "0.3.4",
            "NaN",
            ".2",
            "1.",
            "- 12",
            "170141183460469231731687303715884105727,1",
            "-170141183460469231731687303715884105728,-1",
            "12,0.00000000000000000000000000000000000001",
            "0.000000000000000000000000000000000000001",
        ] {
            assert!(sum(bad.as_bytes()).is_none(), "{bad}");
        }
        assert!(sum(("1,".repeat(4096) + "1").as_bytes()).is_none());
    }

    #[test]
    fn bounded_output() {
        let mut b = *b"19,1";
        unsafe {
            assert!(mizar_decimal_batch(b.as_ptr(), 4, b.as_mut_ptr(), 4) < 0);
            assert!(mizar_decimal_batch(b"12".as_ptr(), 2, b.as_mut_ptr(), 1) < 0);
            assert!(mizar_decimal_batch(ptr::null(), 2, b.as_mut_ptr(), 4) < 0);
        }
        assert_eq!(&b, b"19,1");
    }
}
