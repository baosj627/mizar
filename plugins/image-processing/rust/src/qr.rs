use mizar_kernel::{disjoint, region, rgba_extent, MIB};

/// # Safety
/// The host must provide a valid read-only matrix and an exclusively borrowed
/// RGBA8 destination for the entire synchronous call.
#[no_mangle]
pub unsafe extern "C" fn mizar_image_qr_rgba8(
    cells: *const u8, len: usize, modules: u32,
    dst: *mut u8, dst_len: usize, width: u32, height: u32, stride: usize,
    x: u32, y: u32, size: u32,
) -> i32 {
    let Some(extent) = rgba_extent(width, height, stride) else { return 1 };
    if !(1..=185).contains(&modules) || len != (modules * modules) as usize
        || !(16..=1024).contains(&size) || size < modules
        || width < size || height < size || x > width - size || y > height - size
        || !region(cells, len, 185 * 185) || !region(dst, extent, dst_len.min(256 * MIB))
        || !disjoint(cells, len, dst, extent) {
        return 1;
    }
    let cells = core::slice::from_raw_parts(cells, len);
    if !cells.iter().all(|&v| v == b'0' || v == b'1') { return 1; }
    // ceil(i * size / modules) exactly matches floor(pixel * modules / size)
    // of the portable PNG renderer even if a poster's size is not divisible.
    let edge = |i: u32| (i * size).div_ceil(modules) as usize;
    let mut offsets = [0usize; 186];
    for i in 0..=modules { offsets[i as usize] = edge(i) * 4; }
    let start = y as usize * stride + x as usize * 4;
    let bytes = size as usize * 4;
    for (iy, row) in cells.chunks_exact(modules as usize).enumerate() {
        let top = edge(iy as u32);
        let line = dst.add(start + top * stride);
        core::ptr::write_bytes(line, 255, bytes);
        for (ix, &bit) in row.iter().enumerate() {
            if bit == b'1' {
                for off in (offsets[ix]..offsets[ix + 1]).step_by(4) {
                    (line.add(off) as *mut u32).write_unaligned(u32::from_ne_bytes([0, 0, 0, 255]));
                }
            }
        }
        for j in top + 1..edge(iy as u32 + 1) {
            core::ptr::copy_nonoverlapping(line, dst.add(start + j * stride), bytes);
        }
    }
    0
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_edges_stride_and_no_writes_on_rejection() {
        let mut canvas = [7u8; 91 * 21];
        let cells = b"101001010";
        for (matrix, x, len) in [(&b"11111111!"[..], 2, canvas.len()), (cells, 5, canvas.len()),
            (cells, 2, 18 * 91), (cells, u32::MAX, canvas.len())] {
            assert_ne!(unsafe { mizar_image_qr_rgba8(matrix.as_ptr(), matrix.len(), 3, canvas.as_mut_ptr(), len, 21, 21, 91, x, 1, 17) }, 0);
            assert!(canvas.iter().all(|&c| c == 7));
        }
        assert_eq!(unsafe { mizar_image_qr_rgba8(cells.as_ptr(), 9, 3, canvas.as_mut_ptr(), canvas.len(), 21, 21, 91, 2, 1, 17) }, 0);
        for (i, &c) in canvas.iter().enumerate() {
            let (y, x) = (i / 91, i % 91);
            let expected = if !(1..18).contains(&y) || !(8..76).contains(&x) { 7 }
                else if x % 4 == 3 || cells[(y - 1) * 3 / 17 * 3 + (x - 8) / 4 * 3 / 17] == b'0' { 255 } else { 0 };
            assert_eq!(c, expected);
        }
    }
}
