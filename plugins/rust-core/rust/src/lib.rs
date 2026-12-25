#![no_std]
//! Small, statically linked kernels. No heap, threads, paths or global state.
//! Hosts own the worker, cancellation, file leases and lifetimes. A byte slice
//! is borrowed only for the duration of a synchronous FFI call.

pub const MIB: usize = 1024 * 1024;
pub const INVALID: i32 = -1;
pub const LIMIT: i32 = -2;

#[macro_export]
macro_rules! native_boundary {
    () => {
        #[cfg(not(test))]
        #[panic_handler]
        fn panic(_: &core::panic::PanicInfo) -> ! {
            extern "C" {
                fn abort() -> !;
            }
            unsafe { abort() }
        }
    };
}

/// Reject null, pointer wrap, and lengths outside the operation's budget.
/// This does not prove ownership: callers must still supply a live allocation.
pub fn region(p: *const u8, n: usize, cap: usize) -> bool {
    !p.is_null() && n <= cap && n <= isize::MAX as usize && (p as usize).checked_add(n).is_some()
}

pub fn disjoint(a: *const u8, n: usize, b: *const u8, m: usize) -> bool {
    let (x, y) = (a as usize, b as usize);
    x.checked_add(n).is_some_and(|end| end <= y) || y.checked_add(m).is_some_and(|end| end <= x)
}

/// Last occupied byte + 1; do not require padding after the last row.
pub fn rgba_extent(width: u32, height: u32, stride: usize) -> Option<usize> {
    if width == 0 || height == 0 || width > 65535 || height > 65535 {
        return None;
    }
    let row = width as usize * 4;
    if stride < row {
        return None;
    }
    let end = stride.checked_mul(height as usize - 1)?.checked_add(row)?;
    (end <= isize::MAX as usize).then_some(end)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn limits_and_aliases() {
        assert_eq!(rgba_extent(2, 2, 12), Some(20));
        assert_eq!(rgba_extent(2, 2, usize::MAX), None);
        let a = [0; 8];
        assert!(!region(core::ptr::null(), 0, 0));
        assert!(!region(a.as_ptr(), 9, 8));
        assert!(!disjoint(a.as_ptr(), 5, a[4..].as_ptr(), 4));
        assert!(disjoint(a.as_ptr(), 4, a[4..].as_ptr(), 4));
    }
}
