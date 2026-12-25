#![cfg_attr(not(test), no_std)]
//! 平面整数轨迹 RDP。投影和单位换算留给同一 JS API，不将经纬度误作米。
use core::{ptr, slice};
use mizar_kernel::{disjoint, region, INVALID, LIMIT};
mizar_kernel::native_boundary!();

const MAX: usize = 4096;
type Point = (i32, i32);

fn parse(raw: &[u8]) -> Option<i32> {
    let negative = raw.first() == Some(&b'-');
    let digits = &raw[negative as usize..];
    if digits.is_empty() || digits.len() > 10 {
        return None;
    }
    let mut value = 0;
    for &digit in digits {
        if !digit.is_ascii_digit() || value > 100_000_000 {
            return None;
        }
        value = value * 10 + (digit - b'0') as i32;
    }
    if value > 1_000_000_000 {
        return None;
    }
    Some(if negative { -value } else { value })
}

fn decode(input: &[u8], points: &mut [Point; MAX]) -> Option<(f64, usize)> {
    let mut nums = input.split(|&c| c == b',');
    let tolerance = parse(nums.next()?)?;
    if tolerance < 0 {
        return None;
    }
    let mut n = 0;
    while let Some(x) = nums.next() {
        *points.get_mut(n)? = (parse(x)?, parse(nums.next()?)?);
        n += 1;
    }
    if n < 2 {
        return None;
    }
    Some((tolerance as f64, n))
}

// Keep JS operation order and ties. In particular don't fuse multiplications
// with additions, approximate the reciprocal or compare with infinite lines.
fn split(points: &[Point], threshold: f64) -> Option<usize> {
    let ((ax, ay), (bx, by)) = (points[0], points[points.len() - 1]);
    let (dx, dy) = ((bx - ax) as f64, (by - ay) as f64);
    let length = dx * dx + dy * dy;
    let mut best = threshold;
    let mut pivot = None;
    for (i, &(x, y)) in points.iter().enumerate().take(points.len() - 1).skip(1) {
        let t = if length == 0.0 {
            0.0
        } else {
            (((x - ax) as f64 * dx + (y - ay) as f64 * dy) / length).clamp(0.0, 1.0)
        };
        let ex = x as f64 - (ax as f64 + dx * t);
        let ey = y as f64 - (ay as f64 + dy * t);
        let d = ex * ex + ey * ey;
        if d > best {
            best = d;
            pivot = Some(i);
        }
    }
    pivot
}

// The pending stack only stores right endpoints. Finish the left interval
// first, so output is already ordered and no recursion or point bitmap is needed.
fn simplify(points: &[Point], tolerance: f64, indices: &mut [u16; MAX]) -> usize {
    let mut pending = [0u16; MAX];
    let mut depth = 1;
    pending[0] = (points.len() - 1) as u16;
    indices[0] = 0;
    let mut count = 1;
    let mut start = 0;
    while depth > 0 {
        let end = pending[depth - 1] as usize;
        if let Some(offset) = split(&points[start..=end], tolerance * tolerance) {
            pending[depth] = (start + offset) as u16;
            depth += 1;
        } else {
            indices[count] = end as u16;
            count += 1;
            start = end;
            depth -= 1;
        }
    }
    count
}

fn digits(n: u16) -> usize {
    match n {
        0..=9 => 1,
        10..=99 => 2,
        100..=999 => 3,
        _ => 4,
    }
}

/// # Safety
/// The caller lends readable input and exclusive writable output storage
/// for this call. Only the returned positive byte count is initialized.
#[no_mangle]
pub unsafe extern "C" fn mizar_geo_batch(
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
    let mut points = [(0, 0); MAX];
    let Some((tolerance, n)) = decode(slice::from_raw_parts(input, len), &mut points) else {
        return INVALID;
    };
    let mut saved = [0u16; MAX];
    let count = simplify(&points[..n], tolerance, &mut saved);
    let needed = saved[..count].iter().map(|&v| digits(v) + 1).sum::<usize>() - 1;
    if needed > cap {
        return LIMIT;
    }
    let mut pos = 0;
    for &index in &saved[..count] {
        if pos != 0 {
            ptr::write(output.add(pos), b',');
            pos += 1;
        }
        let mut value = index;
        let end = pos + digits(index);
        for i in (pos..end).rev() {
            ptr::write(output.add(i), b'0' + (value % 10) as u8);
            value /= 10;
        }
        pos = end;
    }
    pos as i32
}

#[cfg(test)]
mod tests {
    use super::*;

    fn check(src: &str, expected: &str) {
        let mut buf = [0xff; 32768];
        let n = unsafe { mizar_geo_batch(src.as_ptr(), src.len(), buf.as_mut_ptr(), buf.len()) };
        assert_eq!(n, expected.len() as i32);
        assert_eq!(&buf[..n as usize], expected.as_bytes());
        assert_eq!(buf[n as usize], 0xff);
    }

    #[test]
    fn segment_not_line_threshold_and_ties() {
        check("0,0,0,1,0,2,0", "0,2");
        check("0,0,0,1,0,0,0", "0,1,2");
        check("1,0,0,2,0,1,0", "0,2");
        check("0,0,0,2,0,1,0", "0,1,2");
        check("1,0,0,1,2,2,2,3,0", "0,1,3");
        check("5,0,0,3,4,0,0", "0,2");
        check("0,-1000000000,-1000000000,0,0,1000000000,1000000000", "0,2");
    }

    #[test]
    fn bounded_and_nonrecursive() {
        check(&("0".to_owned() + &",0,0".repeat(MAX)), "0,4095");
        let input = "0".to_owned() + &",0,0".repeat(MAX + 1);
        let mut buff = [0xff; 12];
        for bad in [
            input.as_str(),
            "",
            "1",
            "1,0,1",
            "1,0,0,1",
            "-1,1,2,3,4",
            "0,0,0,1,2,",
            "1,0,0,1,1000000001",
            "1,0,0,1,9999999999",
            "0,1,2,3.0,4",
        ] {
            assert!(
                unsafe { mizar_geo_batch(bad.as_ptr(), bad.len(), buff.as_mut_ptr(), buff.len()) }
                    < 0
            );
        }
        unsafe {
            assert!(mizar_geo_batch(buff.as_ptr(), 12, buff.as_mut_ptr(), 12) < 0);
            assert!(mizar_geo_batch(b"0,0,0,1,1".as_ptr(), 9, buff.as_mut_ptr(), 2) < 0);
            assert!(mizar_geo_batch(ptr::null(), 10, buff.as_mut_ptr(), 12) < 0);
        }
        assert_eq!(buff, [0xff; 12]);
    }
}
