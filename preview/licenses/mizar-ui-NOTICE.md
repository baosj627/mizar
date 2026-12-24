# UI implementation provenance

## QR code encoding

`MzQRCode` uses the unmodified `qrcode-generator` NPM package, pinned to 2.0.4,
for local QR matrix encoding. Upstream:
[kazuhikoarase/qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator).
Mizar supplies its own validated UTF-8 byte conversion and portable view
renderer; it does not use the package's DOM, canvas or image helper methods.
The package distribution retains the upstream source notices. Its MIT notice
also follows here for applications that bundle the encoder.

MIT License

Copyright (c) 2009 Kazuhiko Arase

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Vant 4 reference

The Vant-alignment component batch is implemented with Mizar's portable Lynx /
Taro primitives. The component catalogue, documented interactions and demo
scenarios were reviewed against Vant 4, not installed as a browser-only runtime
dependency. Reference source: vant-ui/vant commit
`cb63aed024d2945e5372d5e07c214d13087ebdce` (package version 4.10.2);
the referenced public documentation site displayed 4.9.22 during review.
Mizar keeps its own public names, coral theme, scroll ownership, native geometry
and resource lifetime contracts. This is not a drop-in Vant API compatibility
layer. Preserve the upstream license for any reference-derived implementation.

MIT License

Copyright (c) Youzan
Copyright (c) Chen Jiahan and other contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Original component batch

The first Mizar component batch is implemented against Mizar's own portable
primitives and contracts. It is not a copy of the commerce application or a
drop-in uView API. Native-input initial-value synchronization, composition
handling, scroll ownership and overlay lessons were reviewed against the
read-only `Mizar/vendor/lynx-uview` fork of
[uView Pro 0.6.15](https://github.com/anyup/uView-Pro).

The referenced fork identifies its license as MIT (2025 uviewpro.cn). Preserve
the following notice for that reference/derived input synchronization work.
The continued cropper/Fab relative-delta, pointer-down measurement,
side-index segmentation and edge-sticking work uses the same referenced fork
under this notice. No legacy global system-info fallback is copied.
The continued common-template work now includes the original complete 216-name
icon map and its unchanged native-safe TTF (50,024 bytes). Existing 12 Mizar
semantic glyph names are preserved; `font:<name>` accesses original shapes
even when a name collides. The font is local, not downloaded from a business
CDN; H5 registers it in the main-thread document, App and Taro use the same
font rule. Full region data from this fork is included under core/region-data.
No commerce page, business media asset or credentials are included. The old
lunar.ts is not copied because its upstream license attribution is conflicting;
the actual MIT calendar dependency is documented in core/THIRD_PARTY.md.

MIT License

Copyright (c) 2025 uviewpro.cn

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
