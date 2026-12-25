//! Second, allocation-free envelope check on the *visual* MovieEntity.
//! Never processes ZIP paths, does not replace JS shape/matte validation,
//! and intentionally does not deserialize textures or allocate per frame.
struct Reader<'a>(&'a [u8]);
impl<'a> Reader<'a> {
    fn varint(&mut self) -> Option<u32> {
        let mut value = 0;
        for shift in (0..=28).step_by(7) {
            let (&byte, tail) = self.0.split_first()?;
            self.0 = tail;
            if shift == 28 && byte > 7 {
                return None;
            }
            value |= ((byte & 127) as u32) << shift;
            if byte < 128 {
                return Some(value);
            }
        }
        None
    }
    fn part(&mut self) -> Option<&'a [u8]> {
        let len = self.varint()? as usize;
        let (part, tail) = self.0.split_at_checked(len)?;
        self.0 = tail;
        Some(part)
    }
    fn expect(&mut self, tag: u32) -> Option<()> {
        (self.varint()? == tag).then_some(())
    }
    fn edge(&mut self) -> Option<()> {
        let (bytes, tail) = self.0.split_first_chunk::<4>()?;
        self.0 = tail;
        (1.0..=2048.0)
            .contains(&f32::from_le_bytes(*bytes))
            .then_some(())
    }
    fn key(&mut self) -> Option<()> {
        let bytes = self.part()?;
        (!bytes.is_empty() && bytes.len() <= 16384 && bytes.iter().all(|b| (32..=126).contains(b)))
            .then_some(())
    }
    fn params(&mut self) -> Option<u32> {
        self.expect(13)?;
        self.edge()?;
        self.expect(21)?;
        self.edge()?;
        self.expect(24)?;
        if !(1..=60).contains(&self.varint()?) {
            return None;
        }
        self.expect(32)?;
        let frames = self.varint()?;
        (self.0.is_empty() && (1..=1200).contains(&frames)).then_some(frames)
    }
    fn asset(&mut self) -> Option<()> {
        self.expect(10)?;
        self.key()?;
        self.expect(18)?;
        let texture = self.part()?;
        (self.0.is_empty()
            && (texture.starts_with(b"\x89PNG\r\n\x1a\n") || texture.starts_with(b"\xff\xd8\xff")))
        .then_some(())
    }
    fn sprite(&mut self, frames: u32) -> Option<()> {
        self.expect(10)?;
        self.key()?;
        for _ in 0..frames {
            self.expect(18)?;
            self.part()?;
        }
        if !self.0.is_empty() {
            self.expect(26)?;
            self.key()?;
        }
        self.0.is_empty().then_some(())
    }
}

// Order matches encodeSvgaMovie; an unrecognized layout stays on the legacy route.
pub fn check(bytes: &[u8]) -> Option<()> {
    let mut r = Reader(bytes);
    r.expect(10)?;
    let version = r.part()?;
    if version != b"2" && !version.starts_with(b"2.") {
        return None;
    }
    r.expect(18)?;
    let frames = Reader(r.part()?).params()?;
    let (mut images, mut sprites) = (0, 0);
    while !r.0.is_empty() {
        match r.varint()? {
            26 if images < 512 => {
                images += 1;
                Reader(r.part()?).asset()?;
            }
            34 if sprites < 640 => {
                sprites += 1;
                if sprites * frames > 100000 {
                    return None;
                }
                Reader(r.part()?).sprite(frames)?;
            }
            _ => return None,
        }
    }
    (sprites != 0).then_some(())
}
