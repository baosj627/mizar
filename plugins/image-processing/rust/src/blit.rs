use mizar_kernel::{disjoint, region, rgba_extent, MIB};

#[cfg(test)]
#[path = "blit_tests.rs"]
mod tests;

#[repr(C)]
#[derive(Clone, Copy)]
pub struct Blit {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    opacity: f64,
    a: f64,
    b: f64,
    c: f64,
    d: f64,
    tx: f64,
    ty: f64,
    crop: u32,
    opaque: u32,
}

fn integer(x: f64) -> bool {
    x == (x as u32) as f64 && x <= 8192.
}

// The canvas transform maps pixel EDGES; the first sample is one pixel
// inside the rotated bounds. Reject partial clipping/subpixels before writing.
fn placement(o: Blit, sw: u32, sh: u32, dw: u32, dh: u32) -> Option<(u32, u32, u8)> {
    if !integer(o.x) || !integer(o.y) || o.opaque > 2 || !(0.0..=1.0).contains(&o.opacity) {
        return None;
    }
    if o.crop == 1 {
        return (o.width == dw as f64
            && o.height == dh as f64
            && o.opacity == 1.0
            && o.x as u32 + dw <= sw
            && o.y as u32 + dh <= sh
            && [o.a, o.b, o.c, o.d, o.tx, o.ty] == [1., 0., 0., 1., 0., 0.])
        .then_some((o.x as u32, o.y as u32, 0));
    }
    if o.crop != 0 || o.width != sw as f64 || o.height != sh as f64 {
        return None;
    }
    let (x, y, w, h, q) = match [o.a, o.b, o.c, o.d] {
        [1., 0., 0., 1.] => (o.x, o.y, sw, sh, 0),
        [0., 1., -1., 0.] => (-o.y - o.height, o.x, sh, sw, 1),
        [-1., 0., 0., -1.] => (-o.x - o.width, -o.y - o.height, sw, sh, 2),
        [0., -1., 1., 0.] => (o.y, -o.x - o.width, sh, sw, 3),
        _ => return None,
    };
    let (x, y) = (x + o.tx, y + o.ty);
    (integer(x) && integer(y) && x as u32 + w <= dw && y as u32 + h <= dh)
        .then_some((x as u32, y as u32, q))
}

#[inline(always)]
fn scale(v: u8, alpha: u8) -> u8 {
    let n = v as u16 * alpha as u16 + 128;
    ((n + (n >> 8)) >> 8) as u8
}

#[inline(always)]
unsafe fn over(mut p: [u8; 4], out: *mut [u8; 4], opacity: u8) {
    if opacity != 255 {
        p = p.map(|v| scale(v, opacity));
    }
    let inv = 255 - p[3];
    if inv == 255 {
        return;
    }
    if inv != 0 {
        let base = out.read();
        for c in 0..4 {
            p[c] = p[c].saturating_add(scale(base[c], inv));
        }
    }
    out.write(p);
}

// Process sixteen premultiplied pixels per iteration. With n = color * alpha,
// round(n/255) == round((n + round(n/256))/256) for n <= 65025.
#[cfg(all(target_arch = "aarch64", target_feature = "neon"))]
#[inline]
unsafe fn over_row(src: *const u8, dst: *mut u8, w: usize, opacity: u8) -> usize {
    use core::arch::aarch64::*;
    let mul = |a: uint8x16_t, b: uint8x16_t| {
        let lo = vmull_u8(vget_low_u8(a), vget_low_u8(b));
        let hi = vmull_high_u8(a, b);
        let low = vraddhn_u16(lo, vrshrq_n_u16::<8>(lo));
        vraddhn_high_u16(low, hi, vrshrq_n_u16::<8>(hi))
    };
    let weight = vdupq_n_u8(opacity);
    let apply = |p| if opacity == 255 { p } else { mul(p, weight) };
    let mut x = 0;
    while x + 16 <= w {
        let p = vld4q_u8(src.add(x * 4));
        let a = apply(p.3);
        let inv = vmvnq_u8(a);
        let base = vld4q_u8(dst.add(x * 4));
        let blend = |s, d| vqaddq_u8(s, mul(d, inv));
        let result = uint8x16x4_t(
            blend(apply(p.0), base.0),
            blend(apply(p.1), base.1),
            blend(apply(p.2), base.2),
            blend(a, base.3),
        );
        vst4q_u8(dst.add(x * 4), result);
        x += 16;
    }
    x
}

/// # Safety
/// Both buffers must be exclusively held for this call. The source and any
/// existing canvas used for source-over contain initialized RGBA8 pixels.
#[no_mangle]
pub unsafe extern "C" fn mizar_image_blit_rgba8(
    src: *const u8,
    sl: usize,
    sw: u32,
    sh: u32,
    ss: usize,
    dst: *mut u8,
    dl: usize,
    dw: u32,
    dh: u32,
    ds: usize,
    o: Blit,
) -> i32 {
    let (Some(s), Some(d)) = (rgba_extent(sw, sh, ss), rgba_extent(dw, dh, ds)) else {
        return 1;
    };
    if [sw, sh, dw, dh].iter().any(|&n| n > 8192)
        || sw * sh > 24_000_000
        || dw * dh > 24_000_000
        || !region(src, s, sl.min(256 * MIB))
        || !region(dst, d, dl.min(256 * MIB))
        || !disjoint(src, s, dst, d)
    {
        return 1;
    }
    let Some((x, y, q)) = placement(o, sw, sh, dw, dh) else {
        return 1;
    };
    let opacity = (o.opacity * 255. + 0.5) as u8;
    let (from, to, w, h) = if o.crop == 1 {
        (
            src.add(y as usize * ss + x as usize * 4),
            dst,
            dw as usize,
            dh as usize,
        )
    } else {
        (
            src,
            dst.add(y as usize * ds + x as usize * 4),
            sw as usize,
            sh as usize,
        )
    };
    if q == 0 && (o.crop == 1 || (o.opaque == 2 && opacity == 255)) && o.opaque != 1 {
        for row in 0..h {
            core::ptr::copy_nonoverlapping(from.add(row * ss), to.add(row * ds), w * 4);
        }
        return 0;
    }
    #[cfg(all(target_arch = "aarch64", target_feature = "neon"))]
    if q == 0 && o.opaque == 0 {
        for row in 0..h {
            let input = from.add(row * ss);
            let output = to.add(row * ds);
            for x in over_row(input, output, w, opacity)..w {
                over(
                    input.add(x * 4).cast::<[u8; 4]>().read(),
                    output.add(x * 4).cast(),
                    opacity,
                );
            }
        }
        return 0;
    }
    // Limit the working set of a transpose to 32 adjacent source rows;
    // no temporary canvas, unpremultiplication or per-pixel trig.
    let (cols, rows) = if q % 2 == 1 { (h, w) } else { (w, h) };
    let tile = if q % 2 == 1 { 32 } else { cols };
    for start in (0..cols).step_by(tile) {
        for v in 0..rows {
            for u in start..(start + tile).min(cols) {
                let (sx, sy) = match q {
                    1 => (v, h - 1 - u),
                    2 => (w - 1 - u, h - 1 - v),
                    3 => (w - 1 - v, u),
                    _ => (u, v),
                };
                let mut p = from.add(sy * ss + sx * 4).cast::<[u8; 4]>().read();
                if o.opaque == 1 {
                    p[3] = 255;
                }
                let out = to.add(v * ds + u * 4).cast::<[u8; 4]>();
                if o.crop == 1 || (o.opaque != 0 && opacity == 255) {
                    out.write(p);
                } else {
                    over(p, out, opacity);
                }
            }
        }
    }
    0
}
