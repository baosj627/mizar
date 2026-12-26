//! Positive-only fast path for large JSON documents. Unknown layouts (including
//! unusual numbers or escapes) always go through the original platform parser.
use core::slice;
use mizar_kernel::region;

struct Cursor<'a>(&'a [u16]);
impl Cursor<'_> {
    fn next(&self) -> u16 {
        self.0.first().copied().unwrap_or(0)
    }

    fn take(&mut self, ch: u8) -> bool {
        if self.next() != ch as u16 {
            return false;
        }
        self.0 = &self.0[1..];
        true
    }

    fn ws(&mut self) {
        while matches!(self.next(), 9 | 10 | 13 | 32) {
            self.0 = &self.0[1..];
        }
    }

    fn string(&mut self) -> bool {
        if !self.take(b'"') {
            return false;
        }
        loop {
            let n = self
                .0
                .iter()
                .position(|&c| c < 32 || c == 34 || c == 92 || (0xd800..=0xdfff).contains(&c));
            let Some(n) = n else {
                return false;
            };
            self.0 = &self.0[n..];
            if self.take(b'"') {
                return true;
            }
            if self.take(b'\\') {
                if !matches!(self.next(), 34 | 47 | 92 | 98 | 102 | 110 | 114 | 116) {
                    return false;
                }
                self.0 = &self.0[1..];
            } else if matches!(self.0, [0xd800..=0xdbff, 0xdc00..=0xdfff, ..]) {
                self.0 = &self.0[2..];
            } else {
                return false;
            }
        }
    }

    fn number(&mut self) -> bool {
        self.take(b'-');
        let start = self.0.len();
        if !self.take(b'0') {
            while matches!(self.next(), 48..=57) {
                self.0 = &self.0[1..];
            }
            if start == self.0.len() {
                return false;
            }
        }
        if self.take(b'.') {
            if !matches!(self.next(), 48..=57) {
                return false;
            }
            while matches!(self.next(), 48..=57) {
                self.0 = &self.0[1..];
            }
        }
        start - self.0.len() <= 16
    }

    fn value(&mut self, depth: usize) -> bool {
        if depth > 48 {
            return false;
        }
        self.ws();
        let object = self.take(b'{');
        if object || self.take(b'[') {
            let end = if object { b'}' } else { b']' };
            self.ws();
            if self.take(end) {
                return true;
            }
            loop {
                if object {
                    self.ws();
                    if !self.string() {
                        return false;
                    }
                    self.ws();
                    if !self.take(b':') {
                        return false;
                    }
                }
                if !self.value(depth + 1) {
                    return false;
                }
                self.ws();
                if self.take(end) {
                    return true;
                }
                if !self.take(b',') {
                    return false;
                }
            }
        }
        let keyword: &[u8] = match self.next() {
            34 => return self.string(),
            116 => b"true",
            102 => b"false",
            110 => b"null",
            _ => return self.number(),
        };
        keyword.iter().all(|&c| self.take(c))
    }
}

/// # Safety
/// The caller owns a contiguous UTF-16 slice for the duration of this call.
/// 1: known-valid JSON; 0: defer to the original parser (NOT a rejection).
#[no_mangle]
pub unsafe extern "C" fn mizar_policy_storage_json(ptr: *const u16, len: usize) -> i32 {
    if len == 0
        || len > 1024 * 1024
        || !ptr.is_aligned()
        || !region(ptr.cast(), len * 2, 2 * 1024 * 1024)
    {
        return 0;
    }
    let mut cursor = Cursor(slice::from_raw_parts(ptr, len));
    if !cursor.value(0) {
        return 0;
    }
    cursor.ws();
    cursor.0.is_empty() as i32
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fast(text: &str) -> bool {
        let units: Vec<u16> = text.encode_utf16().collect();
        unsafe { mizar_policy_storage_json(units.as_ptr(), units.len()) == 1 }
    }
    #[test]
    fn supported_json_and_fallback() {
        for text in [
            r#"{"id":1234567890123, "rows":[-0.2,{},false,true,null,["中文😀\n","\"\\"]]}"#,
            " []\r\n",
            "true",
            "0",
        ] {
            assert!(fast(text), "{text}");
        }
        for text in [
            "",
            "00",
            "1.",
            "+1",
            "-.2",
            "[c]",
            "1 false",
            r#"{"a":}"#,
            "[true,]",
            r#"{"a":0,}"#,
            "[[]",
            r#""\x""#,
            "\"\0\"",
            "\"\n\"",
            "1e999",
            r#""\ud800""#,
        ] {
            assert!(!fast(text), "{text}");
        }
        assert!(!fast(&format!("{}0{}", "[".repeat(80), "]".repeat(80))));
        assert_eq!(
            unsafe { mizar_policy_storage_json(core::ptr::null(), 1) },
            0
        );
        assert_eq!(
            unsafe { mizar_policy_storage_json([34, 0xd800, 34].as_ptr(), 3) },
            0
        );
    }
}
