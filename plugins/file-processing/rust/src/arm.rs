//! Use hardware only where it is part of the compiler target or explicitly
//! reported by the kernel. A 64-bit ARM ABI alone is not sufficient.
use super::digest::K;
use core::arch::aarch64::*;

#[inline]
pub fn available() -> (bool, bool) {
    #[cfg(any(target_os = "android", target_env = "ohos"))]
    {
        extern "C" {
            fn getauxval(tag: usize) -> usize;
        }
        // AT_HWCAP; AArch64 HWCAP_SHA2 and HWCAP_CRC32.
        let caps = unsafe { getauxval(16) };
        (caps & (1 << 6) != 0, caps & (1 << 7) != 0)
    }
    #[cfg(not(any(target_os = "android", target_env = "ohos")))]
    {
        (cfg!(target_feature = "sha2"), crc_available())
    }
}

#[cfg(not(any(target_os = "android", target_env = "ohos")))]
fn crc_available() -> bool {
    #[cfg(all(target_os = "ios", not(target_feature = "crc")))]
    {
        // The arm64 device target, unlike the simulator, may omit +crc.
        // Query once, never assume every physical CPU has the instruction.
        use core::sync::atomic::{AtomicU8, Ordering::Relaxed};
        static CAP: AtomicU8 = AtomicU8::new(0);
        let cached = CAP.load(Relaxed);
        if cached != 0 {
            return cached == 2;
        }
        extern "C" {
            fn sysctlbyname(
                name: *const i8,
                out: *mut i32,
                len: *mut usize,
                input: *const u8,
                size: usize,
            ) -> i32;
        }
        let mut yes = 0;
        let mut len = core::mem::size_of::<i32>();
        let result = unsafe {
            sysctlbyname(
                c"hw.optional.armv8_crc32".as_ptr().cast(),
                &mut yes,
                &mut len,
                core::ptr::null(),
                0,
            )
        };
        let supported = result == 0 && len == 4 && yes == 1;
        CAP.store(if supported { 2 } else { 1 }, Relaxed);
        supported
    }
    #[cfg(not(all(target_os = "ios", not(target_feature = "crc"))))]
    {
        cfg!(target_feature = "crc")
    }
}

#[target_feature(enable = "sha2")]
pub unsafe fn blocks(hash: &mut [u32; 8], blocks: &[[u8; 64]]) {
    process::<false>(hash, blocks, 0);
}

#[target_feature(enable = "sha2,crc")]
pub unsafe fn both(hash: &mut [u32; 8], blocks: &[[u8; 64]], value: u32) -> u32 {
    process::<true>(hash, blocks, value)
}

// Fixed message-schedule slots keep the four words in registers. Interleave
// the independent CRC instructions instead of walking each 64 KiB buffer twice.
#[inline(always)]
unsafe fn process<const CRC: bool>(
    hash: &mut [u32; 8],
    blocks: &[[u8; 64]],
    mut value: u32,
) -> u32 {
    let mut abcd = vld1q_u32(hash.as_ptr());
    let mut efgh = vld1q_u32(hash.as_ptr().add(4));
    for block in blocks {
        let (start_a, start_e) = (abcd, efgh);
        let load = |i: usize| vreinterpretq_u32_u8(vrev32q_u8(vld1q_u8(block.as_ptr().add(i))));
        let mut w = [load(0), load(16), load(32), load(48)];
        macro_rules! schedule {
            (true, $i:expr) => {{
                let lo = vsha256su0q_u32(w[$i], w[($i + 1) % 4]);
                w[$i] = vsha256su1q_u32(lo, w[($i + 2) % 4], w[($i + 3) % 4]);
            }};
            (false, $i:expr) => {};
        }
        macro_rules! rounds {
            ($schedule:tt; $($step:literal),+) => { $({
                const I: usize = $step % 4;
                let wk = vaddq_u32(w[I], vld1q_u32(K.as_ptr().add($step * 4)));
                schedule!($schedule, I);
                if CRC && $step % 2 == 0 {
                    let word = block.as_ptr().add($step * 4).cast::<u64>().read_unaligned();
                    value = __crc32d(value, u64::from_le(word));
                }
                #[cfg(target_vendor = "apple")]
                {
                    // Preserve the input ABCD before the pair. LLVM otherwise
                    // often inserts a move between H and H2 on Apple arm64.
                    // Same operands as the intrinsics below, no memory access;
                    // early outputs must not overlap either input or wk.
                    core::arch::asm!(
                        "mov {old:v}.16b, {a:v}.16b",
                        "sha256h {a:q}, {e:q}, {w:v}.4s",
                        "sha256h2 {e:q}, {old:q}, {w:v}.4s",
                        old = out(vreg) _,
                        a = inout(vreg) abcd, e = inout(vreg) efgh, w = in(vreg) wk,
                        options(nomem, nostack, preserves_flags, pure),
                    );
                }
                #[cfg(not(target_vendor = "apple"))]
                {
                    let old = abcd;
                    abcd = vsha256hq_u32(abcd, efgh, wk);
                    efgh = vsha256h2q_u32(efgh, old, wk);
                }
            })+ };
        }
        rounds!(true; 0,1,2,3,4,5,6,7,8,9,10,11);
        rounds!(false; 12,13,14,15);
        abcd = vaddq_u32(start_a, abcd);
        efgh = vaddq_u32(start_e, efgh);
    }
    vst1q_u32(hash.as_mut_ptr(), abcd);
    vst1q_u32(hash.as_mut_ptr().add(4), efgh);
    value
}

#[target_feature(enable = "crc")]
pub unsafe fn crc32(mut value: u32, bytes: &[u8]) -> u32 {
    let (words, tail) = bytes.as_chunks::<8>();
    for word in words {
        value = __crc32d(value, u64::from_le_bytes(*word));
    }
    for &b in tail {
        value = __crc32b(value, b);
    }
    value
}

#[test]
fn hardware_matches_portable_for_unaligned_blocks() {
    let (sha, crc) = available();
    let data = (0..131073).map(|i| (i % 233) as u8).collect::<Vec<_>>();
    let (full, _) = data[1..].as_chunks::<64>();
    if sha {
        let mut a = super::digest::INITIAL;
        let mut b = a;
        unsafe {
            blocks(&mut a, full);
        }
        for block in full {
            super::digest::compress(&mut b, block);
        }
        assert_eq!(a, b);
        if crc {
            let mut combined = super::digest::INITIAL;
            let v = unsafe { both(&mut combined, full, 123) };
            assert_eq!(combined, b);
            assert_eq!(v, super::digest::crc32(123, &data[1..]));
        }
    }
    if crc {
        assert_eq!(unsafe { crc32(!0, &data) }, super::digest::crc32(!0, &data));
    }
}
