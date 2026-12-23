# Mizar icon font encoding

`mizar-uview-icons.woff` is a lossless WOFF container encoding of the complete
TTF already embedded in `../../_iconfont.scss`. It contains every original
font table and glyph; no subsetting, outline reconstruction, metric changes or
hinting removal was performed. WOFF recomputes the container checksum, so the
four-byte `head.checkSumAdjustment` field is excluded from byte equality; all
other decoded table bytes are checked during the WeChat build.

The font comes from uview-pro 0.6.15 and retains the original MIT license in
`../../LICENSE-ICONS-MIT.txt`. Android, iOS and Harmony continue to use the
original embedded TTF. The WeChat compiler embeds this more compact encoding.
The H5 document registers both supported family names against this single
same-origin WOFF file so legacy and current icons share the same glyphs.

This file was mechanically encoded using FontTools with `flavor='woff'`,
`lazy=True`, and `recalcTimestamp=False`. The build uses only Node's built-in
zlib and SHA-256 functions to verify it; FontTools is not a project dependency.
