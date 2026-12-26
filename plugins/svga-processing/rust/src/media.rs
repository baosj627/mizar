//! Metadata checks before any decoder runs. More complex cases (EXIF,
//! oversized indexed textures) are left to the portable normalizer.
fn u32be(d: &[u8]) -> Option<usize> {
    Some(u32::from_be_bytes(*d.first_chunk()?) as usize)
}
pub(super) fn le(d: &[u8]) -> Option<usize> {
    Some(u32::from_le_bytes(*d.first_chunk()?) as usize)
}
fn short(d: &[u8]) -> Option<usize> {
    Some(u16::from_le_bytes(*d.first_chunk()?) as usize)
}
pub(super) fn image(d: &[u8]) -> Option<usize> {
    let (mut w, mut h) = (0, 0);
    if let Some(mut d) = d.strip_prefix(b"\x89PNG\r\n\x1a\n") {
        loop {
            let n = u32be(d)?;
            let kind = d.get(4..8)?;
            let row = d.get(8..)?.get(..n)?;
            if w == 0 && kind != b"IHDR" {
                return None;
            }
            match kind {
                b"IHDR" if w == 0 && n == 13 => {
                    w = u32be(row)?;
                    h = u32be(&row[4..])?;
                    if w == 0 {
                        return None;
                    }
                }
                b"IHDR" | b"acTL" | b"eXIf" => return None,
                b"IEND" if n == 0 && d.len() == 12 => break,
                b"IEND" => return None,
                _ => (),
            }
            d = d.get(12 + n..)?;
        }
    } else {
        let mut d = d.strip_prefix(b"\xff\xd8")?;
        loop {
            d = d.strip_prefix(&[255])?;
            while d.first() == Some(&255) {
                d = &d[1..];
            }
            let (&m, tail) = d.split_first()?;
            if m == 218 {
                break;
            }
            let len = u16::from_be_bytes(*tail.first_chunk()?) as usize;
            if len < 2 {
                return None;
            }
            let row = tail.get(..len)?;
            match m {
                192..=194 if w == 0 && len >= 8 => {
                    h = u16::from_be_bytes([row[3], row[4]]) as usize;
                    w = u16::from_be_bytes([row[5], row[6]]) as usize;
                    if w == 0 {
                        return None;
                    }
                }
                196 | 200 | 204 => (),
                192..=207 | 217 | 225 | 226 => return None,
                _ => (),
            }
            d = &tail[len..];
        }
    }
    ((1..=2048).contains(&w) && (1..=2048).contains(&h)).then(|| w * h)
}
pub(super) fn sound(d: &[u8]) -> Option<(&'static str, f64)> {
    if d.len() < 12 || d.len() > 1 << 20 {
        return None;
    }
    if d.starts_with(b"RIFF") {
        if le(&d[4..])? != d.len() - 8 || d.get(8..12)? != b"WAVE" {
            return None;
        }
        let mut tail = &d[12..];
        let (mut block, mut rate, mut size) = (0, 0, None);
        while !tail.is_empty() {
            let name = tail.get(..4)?;
            let n = le(&tail[4..])?;
            let part = tail.get(8..)?.get(..n)?;
            match name {
                b"fmt "
                    if block == 0 && n == 16 && short(part)? == 1 && short(&part[14..])? == 16 =>
                {
                    let channels = short(&part[2..])?;
                    rate = le(&part[4..])?;
                    block = channels * 2;
                    if !(1..=2).contains(&channels)
                        || !(8000..=48000).contains(&rate)
                        || le(&part[8..])? != rate * block
                        || short(&part[12..])? != block
                    {
                        return None;
                    }
                }
                b"data" if size.is_none() => size = Some(n),
                b"JUNK" | b"LIST" => (),
                _ => return None,
            }
            tail = tail.get(8 + n + (n & 1)..)?;
        }
        let n = size?;
        if block == 0 || n == 0 || n % block != 0 || n > 120 * block * rate {
            return None;
        }
        return Some(("audio/wav", n as f64 / (block * rate) as f64 * 1000.0));
    }
    let mut tail = d;
    if d.starts_with(b"ID3") {
        if !(2..=4).contains(&d[3]) || d[4] == 255 || d[5] & 15 != 0 {
            return None;
        }
        let mut n = 0;
        for &b in &d[6..10] {
            if b >= 128 {
                return None;
            }
            n = n * 128 + b as usize;
        }
        tail = d.get(n + 10 + if d[3] == 4 && d[5] & 16 != 0 { 10 } else { 0 }..)?;
    }
    let mut duration = 0.0;
    for _ in 0..20000 {
        if tail.is_empty() || tail.len() == 128 && tail.starts_with(b"TAG") {
            break;
        }
        let &[a, b, c, _] = tail.first_chunk()?;
        let v = (b >> 3) & 3;
        if a != 255 || b & 0xe6 != 0xe2 || v == 1 {
            return None;
        }
        let freq = *[44100, 48000, 32000].get(((c >> 2) & 3) as usize)? / (1 << (3 - v).min(2));
        let rates = if v == 3 {
            [
                0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320,
            ]
        } else {
            [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
        };
        let rate = *rates.get((c >> 4) as usize)?;
        if rate == 0 {
            return None;
        }
        let samples = if v == 3 { 1152 } else { 576 };
        let n = samples * 125 * rate / freq + ((c >> 1) & 1) as usize;
        tail = tail.get(n..)?;
        duration += samples as f64 / freq as f64;
        if duration > 120.0 {
            return None;
        }
    }
    (duration > 0.0 && (tail.is_empty() || tail.len() == 128 && tail.starts_with(b"TAG")))
        .then_some(("audio/mpeg", duration * 1000.0))
}
