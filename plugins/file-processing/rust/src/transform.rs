//! Bounded, synchronous file pump. Only the host owns paths, descriptors,
//! cancellation and zlib state. No user-provided archive names are extracted.
use core::ffi::c_void;
use mizar_kernel::{region, INVALID, LIMIT, MIB};

type Read = unsafe extern "C" fn(*mut c_void, usize, *mut u8, usize) -> i32;
type Write = unsafe extern "C" fn(*mut c_void, *const u8, usize) -> i32;
type Step = unsafe extern "C" fn(*mut c_void, *const u8, *mut u32, *mut u8, *mut u32, i32) -> i32;

const CHUNK: usize = 32768;
const MERGE: i32 = 0;
const GZIP: i32 = 1;
const GUNZIP: i32 = 2;

/// # Safety
/// The host provides count readable sizes, a private job and synchronous
/// callbacks. No callback may retain or alias a borrowed Rust buffer.
/// Returns exact output length or a negative status. Discard on any error.
#[no_mangle]
pub unsafe extern "C" fn mizar_file_stream(
    op: i32,
    sizes: *const u32,
    count: usize,
    limit: usize,
    job: *mut c_void,
    read: Option<Read>,
    write: Option<Write>,
    step: Option<Step>,
) -> i32 {
    let (Some(read), Some(write), Some(step)) = (read, write, step) else {
        return INVALID;
    };
    if job.is_null()
        || !(1..=32).contains(&count)
        || !region(sizes.cast(), count * 4, 128)
        || !(1..=128 * MIB).contains(&limit)
        || !matches!(op, MERGE | GZIP | GUNZIP)
        || (op != MERGE && count != 1)
    {
        return INVALID;
    }
    let mut lengths = [0usize; 32];
    let mut total = 0;
    for (index, size) in lengths[..count].iter_mut().enumerate() {
        *size = sizes.add(index).read_unaligned() as usize;
        if *size > super::CAP - total {
            return LIMIT;
        }
        total += *size;
    }
    if op == MERGE && total > limit {
        return LIMIT;
    }
    let mut input = [0u8; CHUNK];
    let mut output = [0u8; CHUNK];
    let mut written = 0;
    for (index, &len) in lengths[..count].iter().enumerate() {
        let mut left = len;
        while left != 0 || op != MERGE {
            let n = if left == 0 {
                0
            } else {
                let n = read(job, index, input.as_mut_ptr(), left.min(CHUNK));
                if n <= 0 || n as usize > left.min(CHUNK) {
                    return INVALID;
                }
                n as usize
            };
            left -= n;
            if op == MERGE {
                let status = write(job, input.as_ptr(), n);
                if status != 0 {
                    return INVALID;
                }
                written += n;
                continue;
            }
            let mut cursor = 0;
            loop {
                let mut used = (n - cursor) as u32;
                let mut produced = CHUNK as u32;
                let status = step(
                    job,
                    input[cursor..].as_ptr(),
                    &mut used,
                    output.as_mut_ptr(),
                    &mut produced,
                    i32::from(n == 0),
                );
                if !(0..=1).contains(&status)
                    || used as usize > n - cursor
                    || produced as usize > CHUNK
                    || (used == 0 && produced == 0 && status == 0)
                {
                    return INVALID;
                }
                cursor += used as usize;
                if produced as usize > limit - written {
                    return LIMIT;
                }
                if produced > 0 && write(job, output.as_ptr(), produced as usize) != 0 {
                    return INVALID;
                }
                written += produced as usize;
                if status == 1 {
                    // Strictly one gzip member. Never accept garbage after its trailer.
                    return if left == 0 && cursor == n {
                        written as i32
                    } else {
                        INVALID
                    };
                }
                if n != 0 && cursor == n {
                    break;
                }
            }
        }
    }
    written as i32
}
