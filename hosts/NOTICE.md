# Native integration notices

## Managed video processing

Android's real H.264/AAC MP4 exporter reuses the original generic compressor
with unmodified `com.otaliastudios:transcoder:0.10.5` (Apache-2.0) and its
`com.otaliastudios.opengl:egloo:0.6.1` (MIT) dependency. Their resolved, pinned
AARs contain Java/Kotlin bytecode and **no JNI/SO**, so no ABI or 16 KiB gate is
removed or relaxed. AndroidX annotations and Kotlin stdlib reuse host versions.
Both complete upstream licenses are in
[LICENSE-Video-Transcoder-Apache-2.0.txt](LICENSE-Video-Transcoder-Apache-2.0.txt)
and Android assets `mizar-video-transcoder-notices.txt` for App and Explorer.
The owned-file bridge is independent Mizar code adapted from the original
generic video compressor; no commerce/service configuration is copied.
The pinned engine is entered on Mizar's own worker so its real `finally`
cleanup runs before the callback. A library listener or cancelled `Future` is
not treated as a physical-cleanup acknowledgement. iOS/Harmony use their OS
AVFoundation/MediaKit codecs under platform SDK terms, not added SDK binaries.

Mizar's host implementations are independent templates. Selected generic I/O
and MMKV algorithms are adapted from the existing project with modification
notices; commerce/session logic, resources, account identifiers and private SDK
binaries are not copied. No runtime dependency on another checkout is required.

The integration APIs and sample patterns were checked against the Lynx project:

- [Lynx](https://github.com/lynx-family/lynx), Copyright The Lynx Authors,
  Apache License 2.0. The official host integration sample and native-module
  documentation are the references for initialization, resource providers and
  module registration. The Mizar implementations add a restricted bundle loader,
  versioned callback envelope, window metrics and JSON storage.
- [PrimJS](https://github.com/lynx-family/primjs), Apache License 2.0.
- The official image services bring [Fresco](https://github.com/facebook/fresco)
  (MIT), [SDWebImage](https://github.com/SDWebImage/SDWebImage) and
  [SDWebImageWebPCoder](https://github.com/SDWebImage/SDWebImageWebPCoder) (MIT),
  libwebp (BSD-style), and the Harmony imageknifepro package under its distributed
  license. Preserve the resolved packages' LICENSE/NOTICE files when distributing.

Dependencies are installed from their declared official package registries;
package-manager download directories retain upstream licenses. Before releasing
an application, include the resolved dependencies' license notices with that
application. Mizar does not grant rights to third-party names or replace their
licenses.

The original Lynx [Apache-2.0 license text](LICENSE-Lynx-Apache-2.0.txt) is
preserved alongside these integration notices. Its scope covers the attributed
official-sample-derived component; it does not decide the repository's overall
license policy.

## Native camera, scanner and image-processing dependencies

- Android uses CameraX 1.4.2 (`camera-core`, `camera-camera2`,
  `camera-lifecycle`, `camera-view`, `camera-video`), Copyright The Android Open Source Project,
  [Apache-2.0 upstream source](https://android.googlesource.com/platform/frameworks/support/+/androidx-main/camera/).
- Android barcode decoding uses unmodified ZXing `core` 3.4.1, Copyright 2007
  ZXing authors, [Apache-2.0 versioned source](https://github.com/zxing/zxing/tree/zxing-3.4.1/core).
  The legacy ZXing scanner application, javase and its unrelated dependencies
  are not included. This implementation does not add Google ML Kit.
- Android image metadata/orientation handling uses unmodified AndroidX
  `androidx.exifinterface:exifinterface:1.3.2`, Copyright 2018 The Android Open
  Source Project, Apache License 2.0. The resolved 1.3.2 POM declares Apache-2.0
  and the source archive retains the upstream copyright/license header.
  [Official version notes](https://developer.android.com/jetpack/androidx/releases/exifinterface#1.3.2),
  [versioned artifact metadata](https://dl.google.com/dl/android/maven2/androidx/exifinterface/exifinterface/1.3.2/exifinterface-1.3.2.pom),
  [upstream source](https://android.googlesource.com/platform/frameworks/support/+/androidx-main/exifinterface/).
  Mizar reads orientation for owned-image processing; its bounded output,
  cancellation and file-ownership integration is separate code, not a modified
  ExifInterface distribution.
- The complete Apache-2.0 text and these attributions are also packaged in
  `android/app/src/main/assets/mizar-capture-notices.txt`, so both Android
  products distribute them. The standalone copy is
  [LICENSE-Capture-Apache-2.0.txt](LICENSE-Capture-Apache-2.0.txt).
- iOS AVFoundation/Vision and Harmony Camera Kit/Scan Kit are platform APIs,
  not third-party open-source scanner libraries; their platform SDK terms apply.
  No legacy commercial HAR, business scanner actions or endpoints are copied.

## Tencent MMKV and adapted storage integration

- Android `com.tencent:mmkv-static:1.3.17`, iOS `MMKV:2.1.0` / `MMKVCore:2.1.1`,
  Harmony `@tencent/mmkv:2.4.2` are actual unmodified official dependencies.
  Copyright (C) 2018 THL A29 Limited, a Tencent company; BSD 3-Clause plus
  bundled third-party terms. [Upstream](https://github.com/Tencent/MMKV).
- The complete upstream [LICENSE-MMKV.txt](LICENSE-MMKV.txt) is preserved.
  Its text has SHA256 `7beb71bc0404734f5126c199f78dc0075421ab740ebcdb01256eca3e9703222f`
  across the pinned source versions. Root staging copies that exact file to
  native assets / Resources / rawfile as `mizar-mmkv-notices.txt` in both products.
- Generic initialization, handles, string codec, deletion and sync are adapted
  from the reference `MizarMmkvModule` and Harmony `MizarMmkvNativeStore` /
  RootDirectory / FileValidation. Reference-owned source copyright remains
  Mizar where present; files state the Mizar modifications.
  No reference account/session, encryption key, namespace or business endpoints
  are retained. Mizar's own prior backends require separate verified migration.
  See [storage contract](../docs/storage.md).
