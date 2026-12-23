# Same-version 16 KiB native rebuilds

Mizar retains the public Maven versions, Java classes, JNI interfaces, SONAMEs,
Android minimum API contract and storage/media algorithms. Only the two ELF64
ABIs are rebuilt. Original armeabi-v7a/x86 bytes and all original non-replaced AAR
files are carried through verbatim. Nothing is written into the Maven cache.
No ELF program-header bytes, compatibility flags or RELRO removal are used.

## MMKV-static 1.3.17

- Upstream: https://github.com/Tencent/MMKV/tree/v1.3.17
- Exact tag commit: `8bf97e7816dbfe016273cc2b8f5c3f1b36f9621c`.
- Commit archive SHA256: `c374150c9bacf2fa586987cad5e2635bde502ef826e546b5c596c656a42d3010`.
- Original Maven AAR SHA256: `39faf6b00608d45fe806f85ae09e0869b3268a730eac4119b51e9cf5b08e412c`.
- NDK: `28.1.13356709` (r28b), matching the pinned upstream build.gradle.
- Upstream native/Core source files are unmodified. `c++_static`, `MMKV_STL_SHARED=0`,
  hidden visibility, unwind tables and O2 remain the upstream StaticCpp strategy.
- Preserve the complete upstream `LICENSE.TXT`, including BSD-3-Clause,
  OpenSSL/SSLeay and other third-party notices, as `LICENSE-MMKV.txt` in each AAR.

## Camera-core 1.4.2

- Release: https://developer.android.com/jetpack/androidx/releases/camera#1.4.2
- Official release source endpoint: `3e0a72e3dcd61a1dee78ce48b9092c6b3267b331`
  in `platform/frameworks/support`. The four JNI/CMake/link-script files are
  fetched from that exact Gitiles tree and their Git blob IDs are verified.
- Release manifest: `623d6ff380ca4c54faa0ae6730fafb5625077bb2` in
  `platform/manifest`, `default.xml`; it pins Support to the above commit and
  LibYUV to `b6334639e6fada9d8b607ef0a9979bab7e29b7f8`.
- Exact LibYUV archive SHA256: `7a3cf5aff6e8e55b97a31be704e5eea1053c6e78c8a6e149c646048b57d5d762`.
- Original Camera AAR SHA256: `bbca13760ce1587502eb15723d0e17fa0a3495d084e609c4e4c8d3c2e1c85cf8`.
- NDK: `25.0.8775105`. Both exact utility sources use the upstream JNI version
  script and static `libyuv::yuv`. No newer utility/codec implementation is used.
- AndroidX JNI sources are unmodified. An isolated CMake wrapper supplies the
  existing Prefab static target and additional page-layout flags; it does not
  package `yuv_shared`. Preserve Apache-2.0 Camera and BSD LibYUV licenses.

## Build and verification

Sources/builds/outputs stay under ignored `.cache/upstream/android/{mmkv,camera}`,
not a new Git/NPM workspace. Fetch explicitly, then build without implicit network:

```sh
node scripts/upstream/android/mmkv-camera-fetch.mjs mmkv
node scripts/upstream/android/mmkv-camera-fetch.mjs camera
node scripts/upstream/android/mmkv-camera-build.mjs mmkv
node scripts/upstream/android/mmkv-camera-build.mjs camera
```

Link with `-z max-page-size=16384`, `-z common-page-size=16384`, `-z relro`,
`-z now`; reject a mismatched export/type set, machine, SONAME or NEEDED set.
The report requires all PT_LOAD alignments >=16384, no RWE load segments,
and every preserved GNU_RELRO end divisible by 16384. This is source/ELF
evidence, not camera/MMKV App or physical 16 KiB-device runtime acceptance.
