The private MizarSvgaRenderer methods retain code from @tb-open/svga 1.3.5,
licensed under Apache-2.0. Original distribution: https://ohpm.openharmony.cn/#/cn/detail/@tb-open%2Fsvga

Mizar modifications: instance-only legal zero transforms, fractional stroke
alpha, both native protobuf line-dash spellings, and vector-only clip paths.
The public SDK Player/Renderer remains installed; no global prototype/cache is
modified. MizarSvgaMatte wraps real SDK draws using owned OffscreenCanvas and
ImageBitmap alpha-group isolation. MizarSvgaAudio owns actual AVPlayer dataSrc
outputs, avoiding upstream non-awaited audio cleanup. Product/SDK licenses and
branding remain independent; this notice is not an overall legal opinion.
