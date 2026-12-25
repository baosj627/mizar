#![cfg_attr(not(test), no_std)]

use core::ptr;
use mizar_kernel::{disjoint, region, INVALID, LIMIT, MIB};

#[cfg(target_arch = "aarch64")]
mod arm;
mod digest;
mod transform;
mizar_kernel::native_boundary!();

const CAP: usize = 256 * MIB;
const BYTES: usize = 128;
const TAG: u32 = 0x4d5a4601;
const SHA_TAG: u32 = 0x4d5a4602;

// Plain integers and bytes only; even a corrupted context is a valid Rust
// value. Never cast to an aligned reference into a JNI or N-API byte buffer.
#[repr(C)]
struct State {
    tag: u32,
    count: u32,
    crc: u32,
    hash: [u32; 8],
    tail: [u8; 64],
}
const _: () = assert!(core::mem::size_of::<State>() <= BYTES);

impl State {
    fn update(&mut self, mut data: &[u8]) {
        let offset = self.count as usize % 64;
        self.count += data.len() as u32;
        #[cfg(target_arch = "aarch64")]
        let (sha, crc) = arm::available();
        #[cfg(target_arch = "aarch64")]
        if self.tag == TAG && sha && crc && offset == 0 {
            let (blocks, tail) = data.as_chunks::<64>();
            unsafe {
                let v = arm::both(&mut self.hash, blocks, self.crc);
                self.crc = arm::crc32(v, tail);
            }
            self.tail[..tail.len()].copy_from_slice(tail);
            return;
        }
        if self.tag == TAG {
            #[cfg(target_arch = "aarch64")]
            if crc {
                self.crc = unsafe { arm::crc32(self.crc, data) };
            } else {
                self.crc = digest::crc32(self.crc, data);
            }
            #[cfg(not(target_arch = "aarch64"))]
            {
                self.crc = digest::crc32(self.crc, data);
            }
        }
        if offset != 0 {
            let n = (64 - offset).min(data.len());
            self.tail[offset..offset + n].copy_from_slice(&data[..n]);
            if offset + n != 64 {
                return;
            }
            digest::compress(&mut self.hash, &self.tail);
            data = &data[n..];
        }
        let (blocks, tail) = data.as_chunks::<64>();
        #[cfg(target_arch = "aarch64")]
        if sha {
            unsafe {
                arm::blocks(&mut self.hash, blocks);
            }
            self.tail[..tail.len()].copy_from_slice(tail);
            return;
        }
        for block in blocks {
            digest::compress(&mut self.hash, block);
        }
        self.tail[..tail.len()].copy_from_slice(tail);
    }

    fn finish(mut self) -> [u8; 36] {
        let offset = self.count as usize % 64;
        self.tail[offset..].fill(0);
        self.tail[offset] = 128;
        if offset >= 56 {
            digest::compress(&mut self.hash, &self.tail);
            self.tail.fill(0);
        }
        self.tail[56..].copy_from_slice(&(self.count as u64 * 8).to_be_bytes());
        digest::compress(&mut self.hash, &self.tail);
        let mut out = [0; 36];
        for (dst, word) in out.chunks_exact_mut(4).zip(self.hash) {
            dst.copy_from_slice(&word.to_be_bytes());
        }
        out[32..].copy_from_slice(&(!self.crc).to_be_bytes());
        out
    }
}

/// # Safety
/// state must be an exclusive 128-byte allocation until finish returns.
#[no_mangle]
pub unsafe extern "C" fn mizar_file_init(state: *mut u8) -> i32 {
    if !region(state, BYTES, BYTES) {
        return INVALID;
    }
    ptr::write_bytes(state, 0, BYTES);
    state.cast::<State>().write_unaligned(State {
        tag: TAG,
        count: 0,
        crc: !0,
        hash: digest::INITIAL,
        tail: [0; 64],
    });
    0
}

/// # Safety
/// Same contract as mizar_file_init. Finish still requires a 36-byte buffer;
/// only the first 32 bytes are meaningful for download checkpoints.
#[no_mangle]
pub unsafe extern "C" fn mizar_file_sha_init(state: *mut u8) -> i32 {
    let status = mizar_file_init(state);
    if status == 0 {
        state.cast::<u32>().write_unaligned(SHA_TAG);
    }
    status
}

/// # Safety
/// state is initialized; input is a separate live region of len bytes.
#[no_mangle]
pub unsafe extern "C" fn mizar_file_update(state: *mut u8, input: *const u8, len: usize) -> i32 {
    if !region(state, BYTES, BYTES)
        || !region(input, len, CAP)
        || !disjoint(state, BYTES, input, len)
    {
        return INVALID;
    }
    let mut ctx = state.cast::<State>().read_unaligned();
    if !matches!(ctx.tag, TAG | SHA_TAG) {
        return INVALID;
    }
    if ctx.count as usize > CAP - len {
        return LIMIT;
    }
    ctx.update(core::slice::from_raw_parts(input, len));
    state.cast::<State>().write_unaligned(ctx);
    0
}

/// # Safety
/// state is initialized; output is a separate writable 36-byte region.
#[no_mangle]
pub unsafe extern "C" fn mizar_file_finish(state: *mut u8, out: *mut u8) -> i32 {
    if !region(state, BYTES, BYTES) || !region(out, 36, 36) || !disjoint(state, BYTES, out, 36) {
        return INVALID;
    }
    let ctx = state.cast::<State>().read_unaligned();
    if !matches!(ctx.tag, TAG | SHA_TAG) || ctx.count as usize > CAP {
        return INVALID;
    }
    ptr::copy_nonoverlapping(ctx.finish().as_ptr(), out, 36);
    ptr::write_bytes(state, 0, BYTES);
    0
}

#[cfg(test)]
mod tests;
