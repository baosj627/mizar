# MediaPipe Tasks Vision 0.10.32: same-version Android native rebuild

Upstream: https://github.com/google-ai-edge/mediapipe/tree/v0.10.32
Commit: `8317ba78778738ba90a521e7e4580a2ba0129c81` (Apache 2.0).
The exact source archive digest, build tools, actual linked SDK archives,
native symbols, SONAME, NEEDED, load segments and RELRO boundaries are recorded
in the generated `output/report.json`. Source verification checks every file
against the fixed source archive; only the four declared build files differ.

The source target is the full upstream OSS Vision JNI target ending `_src`,
not the default downloaded binary. All declared Vision graphs and their CPU
OpenCV and GPU dependencies remain. No JNI/runtime/algorithm/model source is
modified. No additional feature-disabling define is added.

Build-only changes:

- Public `rules_android_ndk` repository/toolchain, Android API 24, NDK r28b
  28.1.13356709 and Bazel 7.4.1; the normal upstream toolchain uses its matching
  C++20 support. The host SDK is explicitly declared for host generators.
- Add `common-page-size=16384` beside the upstream `max-page-size=16384`.
  Actual compiler/linker output, not rewritten ELF fields, satisfies the strict
  16 KiB LOAD and GNU_RELRO-end requirement. RELRO is not disabled.
- Xcode 27 exposes `TARGET_OS_MAC` in zlib 1.2.13's host headers. A macOS-only
  `-Dfdopen=fdopen` prevents zlib's classic-Mac NULL macro from corrupting the
  POSIX declaration. Android receives no such macro; zlib algorithms are intact.
- The published AAR embeds OpenCV instead of requiring `libopencv_java4.so`.
  Reuse the exact pinned official OpenCV 4.12 Android SDK's static archives for
  the two public ports referenced by the full Vision closure: core and imgproc,
  with their native dependencies and system `-lz`. The exact full-target Bazel
  cquery confirms these ports; image codecs/DNN belong to other targets.
  OpenCV DNN's independent protobuf archive is not a Vision dependency and
  would collide with MediaPipe's own fixed protobuf runtime. No Vision graph,
  CPU converter, GPU path, Java class or ABI capability is removed to make it
  link. OpenCV private source/compiler details are not claimed byte-equivalent
  to Google's internal release build; exported JNI and loader contracts are
  checked exactly against the original Maven AAR.

The two 64-bit `.so` files are rebuilt. Original Java classes, resources,
manifest and both 32-bit native files are copied unchanged and byte-checked.
This output is staged separately; it does not overwrite Maven/Gradle caches.
Upstream permissions for native object and header-only dependencies are kept
as their actual license/notice files in `output/notices`, and added to the
new AAR under `META-INF/mizar/upstream/mediapipe`. FFT2D/STB permissions embedded
in original README/header text are retained rather than rewritten summaries.
The official OpenCV SDK static dependencies also include existing Intel IPP
binary redistribution terms (Intel Simplified Software License, October 2022),
so the dependency chain is not exclusively OSI open source. No additional
account/license-service commercial SDK is integrated. IPP EULA and third-party
programs, KleidiCV 0.5.0 Apache permissions/copyright, Tegra BSD and ITT's
BSD-3-Clause option are preserved from exact source/archive pins. This is
permission-record preservation, not legal clearance. The complete text is also
aggregated in `output/THIRD-PARTY-NOTICES.txt` for the host publisher's asset.

Commands (with previously verified pinned Bazel/NDK binaries present):

```sh
node scripts/upstream/android/mediapipe-source.mjs
node scripts/upstream/android/mediapipe-build.mjs
node --test tests/native-upstream-mediapipe.test.mjs
```

`--audit-only` audits already-produced compiler outputs, retains notices and
repackages the unchanged original AAR entries without starting a compiler.
SDK source/ELF/AAR evidence is not App installation, device inference, original
internal compiler reproduction, or user acceptance evidence.
