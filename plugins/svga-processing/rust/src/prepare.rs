//! Fast admission of in-memory SVGA2 scenes. A miss never reaches a renderer:
//! the portable parser handles legacy archives and exceptional normalization.
use super::{decode, media, ENCODED, LIMIT};
use core::{ptr, slice};
#[repr(C)]
pub struct Bytes {
    data: *mut u8,
    size: usize,
}
unsafe extern "C" {
    fn realloc(p: *mut core::ffi::c_void, n: usize) -> *mut core::ffi::c_void;
    fn free(p: *mut core::ffi::c_void);
}
impl Drop for Bytes {
    fn drop(&mut self) {
        unsafe { free(self.data.cast()) }
    }
}
impl Bytes {
    fn new() -> Self {
        Self {
            data: ptr::null_mut(),
            size: 0,
        }
    }
    fn as_bytes(&self) -> &[u8] {
        if self.size == 0 {
            &[]
        } else {
            unsafe { slice::from_raw_parts(self.data, self.size) }
        }
    }
}
type Inflate = unsafe extern "C" fn(*const u8, usize, i32, *mut Bytes) -> i32;
struct Out {
    b: Bytes,
    cap: usize,
    limit: usize,
}
impl Out {
    fn new(limit: usize) -> Self {
        Self {
            b: Bytes::new(),
            cap: 0,
            limit,
        }
    }
    fn reserve(&mut self, n: usize) -> Option<()> {
        let end = self.b.size.checked_add(n)?;
        if end > self.limit {
            return None;
        }
        if end > self.cap {
            let cap = end.max(self.cap * 2).max(512).min(self.limit);
            let mem = unsafe { realloc(self.b.data.cast(), cap) }.cast::<u8>();
            if mem.is_null() {
                return None;
            }
            self.b.data = mem;
            self.cap = cap;
        }
        Some(())
    }
    fn put(&mut self, d: &[u8]) -> Option<()> {
        if !d.is_empty() {
            self.reserve(d.len())?;
            unsafe {
                ptr::copy_nonoverlapping(d.as_ptr(), self.b.data.add(self.b.size), d.len());
            }
            self.b.size += d.len();
        }
        Some(())
    }
    fn b64(&mut self, d: &[u8]) -> Option<()> {
        let len = d.len().div_ceil(3) * 4;
        self.reserve(len)?;
        let alphabet = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = unsafe { self.b.data.add(self.b.size) };
        for part in d.chunks(3) {
            let v = (part[0] as usize) << 16
                | (*part.get(1).unwrap_or(&0) as usize) << 8
                | *part.get(2).unwrap_or(&0) as usize;
            let t = [
                alphabet[v >> 18],
                alphabet[v >> 12 & 63],
                if part.len() > 1 {
                    alphabet[v >> 6 & 63]
                } else {
                    61
                },
                if part.len() > 2 { alphabet[v & 63] } else { 61 },
            ];
            unsafe {
                ptr::copy_nonoverlapping(t.as_ptr(), out, 4);
                out = out.add(4)
            }
        }
        self.b.size += len;
        Some(())
    }
    fn number(&mut self, n: usize) -> Option<()> {
        let mut v = n;
        let mut digits = [0; 20];
        let mut i = 20;
        loop {
            i -= 1;
            digits[i] = 48 + (v % 10) as u8;
            v /= 10;
            if v == 0 {
                break;
            }
        }
        self.put(&digits[i..])
    }
    fn byte(&mut self, b: u8) -> Option<()> {
        self.put(&[b])
    }
    fn begin(&mut self, id: u8) -> Option<usize> {
        self.byte(id * 8 + 2)?;
        self.byte(0)?;
        Some(self.b.size - 1)
    }
    fn end(&mut self, start: usize) -> Option<()> {
        let mut size = self.b.size - start - 1;
        let extra = if size < 128 {
            0
        } else if size < 16384 {
            1
        } else if size < 2097152 {
            2
        } else {
            3
        };
        self.reserve(extra)?;
        unsafe {
            let p = self.b.data.add(start);
            if extra > 0 {
                ptr::copy(p.add(1), p.add(1 + extra), size);
            }
            for i in 0..=extra {
                p.add(i)
                    .write((size as u8 & 127) | if i < extra { 128 } else { 0 });
                size >>= 7;
            }
        }
        self.b.size += extra;
        Some(())
    }
    fn floats(&mut self, id: u8, values: &[f32]) -> Option<()> {
        self.put(&[8 * id + 2, values.len() as u8 * 5])?;
        for (i, v) in values.iter().enumerate() {
            self.byte(i as u8 * 8 + 13)?;
            self.put(&v.to_le_bytes())?
        }
        Some(())
    }
}
fn unzip<'a>(d: &'a [u8], buf: &'a mut Bytes, expand: Inflate) -> Option<&'a [u8]> {
    let mut input = d;
    let mut zip = None;
    if d.starts_with(b"PK") {
        // One movie.binary entry, no extra fields, comments or data descriptor.
        let tail = d.get(d.len().checked_sub(22)?..)?;
        let central = media::le(&tail[16..])?;
        let dir = d.get(central..d.len() - 22)?;
        if tail[..16] != [80, 75, 5, 6, 0, 0, 0, 0, 1, 0, 1, 0, 58, 0, 0, 0]
            || tail[20..] != [0, 0]
            || dir.len() != 58
            || dir[..4] != [80, 75, 1, 2]
            || dir[28..38] != [12, 0, 0, 0, 0, 0, 0, 0, 0, 0]
            || !matches!(dir[41] >> 4, 0 | 8)
            || dir[42..46] != [0; 4]
            || &dir[46..] != b"movie.binary"
            || d.get(..4)? != b"PK\x03\x04"
            || d.get(4..30)? != &dir[6..32]
            || d.get(30..42)? != b"movie.binary"
            || !matches!(&dir[8..10], [0, 0] | [0, 8])
            || !matches!(&dir[10..12], [0, 0] | [8, 0])
        {
            return None;
        }
        input = d.get(42..central)?;
        let expected = media::le(&dir[24..])?;
        if input.len() != media::le(&dir[20..])? || expected > LIMIT {
            return None;
        }
        zip = Some((dir[10], media::le(&dir[16..])?, expected));
    } else if d.len() < 6 || d[0] & 15 != 8 || d[1] & 32 != 0 {
        return None;
    }
    let raw = if matches!(zip, Some((0, ..))) {
        input
    } else {
        if unsafe { expand(input.as_ptr(), input.len(), zip.is_some() as i32, buf) } != 1
            || buf.size > LIMIT
        {
            return None;
        }
        buf.as_bytes()
    };
    if let Some((_, expected, n)) = zip {
        if raw.len() != n {
            return None;
        }
        let mut crc = 0xffffffffu32;
        for &b in raw {
            crc ^= b as u32;
            for _ in 0..8 {
                crc = crc >> 1 ^ ((crc & 1).wrapping_neg() & 0xedb88320);
            }
        }
        if (!crc) as usize != expected {
            return None;
        }
    }
    Some(raw)
}
struct R<'a>(&'a [u8]);
impl<'a> R<'a> {
    fn int(&mut self) -> Option<usize> {
        let mut n = 0;
        for shift in (0..=28).step_by(7) {
            let (&b, left) = self.0.split_first()?;
            self.0 = left;
            if shift == 28 && b > 7 {
                return None;
            }
            n |= ((b & 127) as usize) << shift;
            if b < 128 {
                return Some(n);
            }
        }
        None
    }
    fn tag(&mut self, t: u8) -> Option<()> {
        if self.0.first() != Some(&t) {
            return None;
        }
        self.0 = &self.0[1..];
        Some(())
    }
    fn part(&mut self) -> Option<&'a [u8]> {
        let n = self.int()?;
        let (part, left) = self.0.split_at_checked(n)?;
        self.0 = left;
        Some(part)
    }
    fn key(&mut self) -> Option<&'a [u8]> {
        let v = self.part()?;
        if v.is_empty()
            || v.len() > 128
            || matches!(v, b"." | b"constructor" | b"prototype" | b"__proto__")
            || v.windows(2).any(|x| x == b"..")
            || !v
                .iter()
                .all(|b| b.is_ascii_alphanumeric() || b"_.-".contains(b))
        {
            return None;
        }
        Some(v)
    }
    fn float(&mut self) -> Option<f32> {
        let (b, left) = self.0.split_first_chunk::<4>()?;
        self.0 = left;
        let v = f32::from_le_bytes(*b);
        (v.abs() <= 8192.).then_some(v)
    }
    fn numbers(&mut self, values: &mut [f32]) -> Option<()> {
        let mut r = R(self.part()?);
        for (i, v) in values.iter_mut().enumerate() {
            if r.0.first() == Some(&(13 + i as u8 * 8)) {
                r.0 = &r.0[1..];
                *v = r.float()?
            }
        }
        r.0.is_empty().then_some(())
    }
}
#[derive(Default)]
struct Budget {
    messages: usize,
    shapes: usize,
}
impl Budget {
    fn count(&mut self) -> Option<()> {
        self.messages += 1;
        (self.messages <= 50000).then_some(())
    }
    fn shape(&mut self, d: &[u8], out: &mut Out) -> Option<()> {
        self.count()?;
        self.shapes += 1;
        if self.shapes > 4096 {
            return None;
        }
        let mut r = R(d);
        r.tag(8)?;
        let t = r.int()?;
        if !matches!(t, 1..=3) {
            return None;
        }
        let prefix = out.begin(5)?;
        out.put(&[8, t as u8])?;
        if t != 3 {
            self.count()?;
            r.tag(if t == 1 { 26 } else { 34 })?;
            let mut args = [0.; 5];
            let part = &mut args[..if t == 1 { 5 } else { 4 }];
            r.numbers(part)?;
            out.floats(t as u8 + 2, part)?;
        }
        if r.0.first() == Some(&82) {
            self.count()?;
            r.tag(82)?;
            let mut style = R(r.part()?);
            let base = out.begin(10)?;
            for id in 1..=2 {
                if style.0.first() == Some(&(id * 8 + 2)) {
                    self.count()?;
                    style.tag(id * 8 + 2)?;
                    let mut color = [0.; 4];
                    style.numbers(&mut color)?;
                    if color.iter().any(|v| !(0.0..=1.).contains(v)) {
                        return None;
                    }
                    out.floats(id, &color)?;
                }
            }
            for id in 3..=9 {
                let int = id == 4 || id == 5;
                let tag = id * 8 + if int { 0 } else { 5 };
                if style.0.first() == Some(&tag) {
                    style.tag(tag)?;
                    out.byte(tag)?;
                    if int {
                        let v = style.int()?;
                        if v > 2 {
                            return None;
                        }
                        out.byte(v as u8)?;
                    } else {
                        let v = style.float()?;
                        if !(0.0..=256.).contains(&v) {
                            return None;
                        }
                        out.put(&v.to_le_bytes())?;
                    }
                }
            }
            if !style.0.is_empty() {
                return None;
            }
            out.end(base)?;
        }
        if r.0.first() == Some(&90) {
            self.count()?;
            r.tag(90)?;
            let mut tr = [1., 0., 0., 1., 0., 0.];
            r.numbers(&mut tr)?;
            out.floats(11, &tr)?;
        }
        if !r.0.is_empty() {
            return None;
        }
        out.end(prefix)
    }
    fn frame(&mut self, d: &[u8], out: &mut Out) -> Option<()> {
        if d.is_empty() {
            return out.put(&[18, 0]);
        }
        self.count()?;
        let prefix = out.begin(2)?;
        let mut r = R(d);
        let mut layout = [0.; 4];
        let mut tr = [1., 0., 0., 1., 0., 0.];
        let alpha = if r.0.first() == Some(&13) {
            r.tag(13)?;
            r.float()?
        } else {
            0.
        };
        if !(0.0..=1.).contains(&alpha) {
            return None;
        }
        if r.0.first() == Some(&18) {
            self.count()?;
            r.tag(18)?;
            r.numbers(&mut layout)?
        }
        if r.0.first() == Some(&26) {
            self.count()?;
            r.tag(26)?;
            r.numbers(&mut tr)?
        }
        out.byte(13)?;
        out.put(&alpha.to_le_bytes())?;
        out.floats(2, &layout)?;
        out.floats(3, &tr)?;
        if r.0.first() == Some(&34) {
            r.tag(34)?;
            if !r.part()?.is_empty() {
                return None;
            }
        }
        let mut shapes = 0;
        while !r.0.is_empty() {
            r.tag(42)?;
            shapes += 1;
            if shapes > 64 {
                return None;
            }
            self.shape(r.part()?, out)?
        }
        out.end(prefix)
    }
}
fn packet(raw: &[u8]) -> Option<Bytes> {
    let mut r = R(raw);
    r.tag(10)?;
    let version = r.part()?;
    if version != b"2" && !version.starts_with(b"2.")
        || version.len() > 16384
        || !version.iter().all(|v| (32..=126).contains(v))
    {
        return None;
    }
    r.tag(18)?;
    let mut p = R(r.part()?);
    p.tag(13)?;
    let w = p.float()?;
    p.tag(21)?;
    let h = p.float()?;
    p.tag(24)?;
    let fps = p.int()?;
    p.tag(32)?;
    let frames = p.int()?;
    if !p.0.is_empty()
        || ![w, h]
            .iter()
            .all(|v| (1.0..=2048.0).contains(v) && (*v as usize) as f32 == *v)
        || !(1..=60).contains(&fps)
        || !(1..=1200).contains(&frames)
    {
        return None;
    }
    let rest = r.0;
    let mut assets = [(&[][..], &[][..]); 516];
    let mut cues = [(&[][..], 0, 0, 0); 64];
    let (mut count, mut nc, mut sprites) = (0, 0, 0);
    while let Some((&tag, tail)) = r.0.split_first() {
        r.0 = tail;
        let mut b = R(r.part()?);
        match tag {
            26 if count < 516 => {
                b.tag(10)?;
                let k = b.key()?;
                b.tag(18)?;
                let data = b.part()?;
                if data.is_empty()
                    || !b.0.is_empty()
                    || assets[..count].iter().any(|&(key, _)| k == key)
                {
                    return None;
                }
                assets[count] = (k, data);
                count += 1;
            }
            34 if sprites < 640 => {
                sprites += 1;
            }
            42 if nc < 64 => {
                b.tag(10)?;
                let k = b.key()?;
                let mut val = [0; 3];
                for (i, v) in val.iter_mut().enumerate() {
                    let tag = 16 + 8 * i as u8;
                    if b.0.first() == Some(&tag) {
                        b.tag(tag)?;
                        *v = b.int()?
                    }
                }
                let [s, e, t] = val;
                if !b.0.is_empty()
                    || s >= e
                    || e > frames
                    || cues[..nc]
                        .iter()
                        .any(|&(key, a, z, _)| key == k && a < e && s < z)
                {
                    return None;
                }
                cues[nc] = (k, s, e, t);
                nc += 1;
            }
            _ => return None,
        }
    }
    if sprites == 0 || sprites * frames > 100000 {
        return None;
    }
    let assets = &assets[..count];
    let cues = &cues[..nc];
    let is_audio = |name: &[u8]| cues.iter().any(|&(key, ..)| key == name);
    let mut out = Out::new(2 * 1024 * 1024);
    out.put(&[0; 4])?;
    out.put(br#"{"audio":{"assets":["#)?;
    let (mut pixels, mut audio_size, mut sounds) = (0, 0, 0);
    for &(k, d) in assets {
        if is_audio(k) {
            audio_size += d.len();
            if sounds >= 4 || audio_size > 1024 * 1024 {
                return None;
            }
            let (mime, duration) = media::sound(d)?;
            if cues
                .iter()
                .any(|&(key, _, _, t)| k == key && t as f64 >= duration)
            {
                return None;
            }
            if sounds > 0 {
                out.byte(44)?
            }
            sounds += 1;
            out.put(br#"{"key":""#)?;
            out.put(k)?;
            out.put(br#"","mimeType":""#)?;
            out.put(mime.as_bytes())?;
            out.put(br#"","durationMs":"#)?;
            out.number(duration as usize + ((duration as usize as f64) < duration) as usize)?;
            out.put(br#","base64":""#)?;
            out.b64(d)?;
            out.put(br#""}"#)?;
        } else {
            pixels += media::image(d)?;
            if pixels > 24 * 1024 * 1024 {
                return None;
            }
        }
    }
    if count - sounds > 512 {
        return None;
    }
    out.put(br#"],"cues":["#)?;
    for (i, &(k, s, e, t)) in cues.iter().enumerate() {
        if !assets.iter().any(|&(key, _)| key == k) {
            return None;
        }
        if i > 0 {
            out.byte(44)?
        }
        out.put(br#"{"key":""#)?;
        out.put(k)?;
        out.put(br#"","startFrame":"#)?;
        out.number(s)?;
        out.put(br#","endFrame":"#)?;
        out.number(e)?;
        out.put(br#","startTimeMs":"#)?;
        out.number(t)?;
        out.byte(125)?;
    }
    out.put(br#"]},"info":{"width":"#)?;
    out.number(w as usize)?;
    out.put(br#","height":"#)?;
    out.number(h as usize)?;
    out.put(br#","fps":"#)?;
    out.number(fps)?;
    out.put(br#","frames":"#)?;
    out.number(frames)?;
    out.put(br#","sprites":"#)?;
    out.number(sprites)?;
    out.put(br#","images":"#)?;
    out.number(count - sounds)?;
    if sounds > 0 {
        out.put(br#","audios":"#)?;
        out.number(sounds)?
    }
    out.put(b"}}")?;
    let start = out.b.size;
    unsafe { ptr::copy_nonoverlapping(((start - 4) as u32).to_le_bytes().as_ptr(), out.b.data, 4) }
    out.limit = start + LIMIT;
    out.put(&raw[..raw.len() - rest.len()])?;
    let mut budget = Budget {
        messages: 2 + count + nc + sprites,
        shapes: 0,
    };
    let mut r = R(rest);
    while !r.0.is_empty() {
        let whole = r.0;
        let tag = whole[0];
        r.0 = &whole[1..];
        let mut b = R(r.part()?);
        if tag == 42 {
            continue;
        }
        b.tag(10)?;
        let k = b.key()?;
        if tag == 26 {
            if !is_audio(k) {
                out.put(&whole[..whole.len() - r.0.len()])?
            }
            continue;
        }
        if k.ends_with(b".matte")
            || is_audio(k)
            || (!k.ends_with(b".vector") && !assets.iter().any(|&(key, _)| key == k))
        {
            return None;
        }
        let pos = out.begin(4)?;
        out.put(&[10])?;
        out.byte(k.len() as u8)?;
        if k.len() == 128 {
            out.byte(1)?
        }
        out.put(k)?;
        for _ in 0..frames {
            b.tag(18)?;
            budget.frame(b.part()?, &mut out)?
        }
        if !b.0.is_empty() {
            return None;
        }
        out.end(pos)?;
    }
    super::movie::check(&out.b.as_bytes()[start..])?;
    Some(out.b)
}
fn prepare(input: &[u8], expand: Inflate) -> Option<Bytes> {
    let len = input.len() / 4 * 3;
    let mut compressed = Bytes::new();
    unsafe {
        compressed.data = realloc(ptr::null_mut(), len).cast();
        if compressed.data.is_null() {
            return None;
        }
        ptr::write_bytes(compressed.data, 0, len);
        compressed.size = decode(input, slice::from_raw_parts_mut(compressed.data, len))?;
    }
    let mut inflated = Bytes::new();
    packet(unzip(compressed.as_bytes(), &mut inflated, expand)?)
}
/// # Safety
/// src is readable, dst is writable. expand must return a malloc-owned
/// buffer with the exact initialized length and enforce an 8 MiB output cap.
#[no_mangle]
pub unsafe extern "C" fn mizar_svga_preflight(
    src: *const u8,
    n: usize,
    expand: Option<Inflate>,
    dst: *mut Bytes,
) -> i32 {
    if dst.is_null() || n < 8 || n % 4 != 0 || !mizar_kernel::region(src, n, ENCODED) {
        return 0;
    }
    if let Some(packet) = expand.and_then(|f| prepare(slice::from_raw_parts(src, n), f)) {
        dst.write(packet);
        1
    } else {
        0
    }
}
