#![cfg_attr(not(test), no_std)]
use core::{cmp::Ordering, slice};
use mizar_kernel::region;
mod network;
mod storage;
mizar_kernel::native_boundary!();

#[no_mangle]
pub extern "C" fn mizar_policy_network(flags: i32, timeout_ms: i32) -> i32 {
    network::plan(flags, timeout_ms)
}

fn version(value: &[u8]) -> Option<[&[u8]; 4]> {
    let mut fields = [&b""[..]; 4];
    for (i, part) in value.split(|&v| v == b'.').enumerate() {
        if part.is_empty() || !part.iter().all(u8::is_ascii_digit) {
            return None;
        }
        let start = part.iter().position(|&c| c != b'0').unwrap_or(part.len());
        *fields.get_mut(i)? = &part[start..];
    }
    Some(fields)
}

fn compare(left: &[u8], right: &[u8]) -> Option<Ordering> {
    for (x, y) in version(left)?.into_iter().zip(version(right)?) {
        let order = x.len().cmp(&y.len()).then_with(|| x.cmp(y));
        if order != Ordering::Equal {
            return Some(order);
        }
    }
    Some(Ordering::Equal)
}

/// # Safety
/// Both inputs are borrowed byte strings valid for the duration of this call.
#[no_mangle]
pub unsafe extern "C" fn mizar_policy_compare(
    a: *const u8,
    n: usize,
    b: *const u8,
    m: usize,
) -> i32 {
    if !region(a, n, 64) || !region(b, m, 64) {
        return -2;
    }
    compare(slice::from_raw_parts(a, n), slice::from_raw_parts(b, m)).map_or(-2, |o| o as i32)
}

/// # Safety
/// Input is a borrowed, aligned array of offset/length pairs.
#[no_mangle]
pub unsafe extern "C" fn mizar_policy_segments(p: *const i32, words: usize, limit: i32) -> i32 {
    if words == 0
        || words > 256
        || words % 2 != 0
        || !p.is_aligned()
        || !region(p.cast(), words * 4, 1024)
        || limit <= 0
    {
        return -1;
    }
    let (mut end, mut total) = (0, 0);
    for pair in slice::from_raw_parts(p, words).chunks_exact(2) {
        let (offset, size) = (pair[0], pair[1]);
        if offset < end || size < 16384 || offset > limit - size {
            return -1;
        }
        end = offset + size;
        total += size;
    }
    total
}

/// # Safety
/// The caller owns an exclusive array of (elapsed ms, LRU rank) pairs.
/// Never accepts paths, never touches storage. Expire first and select only
/// the excess, avoiding an O(n log n) sort on every insertion into a full pool.
#[no_mangle]
pub unsafe extern "C" fn mizar_policy_cache(
    p: *mut f64,
    words: usize,
    ttl: f64,
    skew: f64,
    maximum: i32,
) -> i32 {
    if words == 0
        || words > 2002
        || words % 2 != 0
        || !p.is_aligned()
        || !region(p.cast(), words * 8, 16016)
        || !ttl.is_finite()
        || ttl <= 0.0
        || !skew.is_finite()
        || skew < 0.0
        || maximum < 0
    {
        return -1;
    }
    let v = slice::from_raw_parts_mut(p, words);
    if !v.iter().all(|n| n.is_finite()) {
        return -1;
    }
    let mut keys = [0u16; 1001];
    let mut live = 0;
    for (index, pair) in v.chunks_exact_mut(2).enumerate() {
        if pair[0] < -skew || pair[0] >= ttl {
            pair[0] = 1.0;
        } else {
            pair[0] = 0.0;
            keys[live] = index as u16;
            live += 1;
        }
    }
    let excess = live.saturating_sub(maximum as usize);
    if excess > 0 {
        let rank = |i: u16| v[2 * i as usize + 1];
        keys[..live].select_nth_unstable_by(excess - 1, |&a, &b| {
            rank(a).total_cmp(&rank(b)).then(a.cmp(&b))
        });
        for &i in &keys[..excess] {
            v[i as usize * 2] = 1.0;
        }
    }
    (words / 2 - live + excess) as i32
}

#[cfg(test)]
mod test {
    use super::*;
    #[test]
    fn versions_are_decimal_not_floats() {
        assert_eq!(compare(b"001.0000.0002", b"1.0.2.0"), Some(Ordering::Equal));
        assert_eq!(
            compare(b"1.1000000000000000000000", b"1.9"),
            Some(Ordering::Greater)
        );
        for bad in ["1..2", "1x", "9.9.9.9.9", "1."] {
            assert_eq!(compare(b"3", bad.as_bytes()), None);
        }
    }
    #[test]
    fn rejects_overlap_truncation_and_overflow() {
        let run = |v: &[i32]| unsafe { mizar_policy_segments(v.as_ptr(), v.len(), 40000) };
        assert_eq!(run(&[0, 16384, 20000, 18000]), 34384);
        for bad in [
            &[0, 16384, 16383, 16384],
            &[0, 1, 2, 3],
            &[1, 20000, i32::MAX, 16384],
        ] {
            assert_eq!(run(bad), -1);
        }
        assert_eq!(run(&[0]), -1);
    }
    #[test]
    fn expire_then_evict_with_stable_ties_and_clock_skew() {
        let mut v = [10., 1., 2., 2., -1., 3., 1., 2., 0., 5.];
        assert_eq!(
            unsafe { mizar_policy_cache(v.as_mut_ptr(), v.len(), 10., 1., 3) },
            2
        );
        assert_eq!(v, [1., 1., 1., 2., 0., 3., 0., 2., 0., 5.]);
        assert_eq!(
            unsafe { mizar_policy_cache(v.as_mut_ptr(), v.len(), 10., 0., 0) },
            5
        );
    }
}
