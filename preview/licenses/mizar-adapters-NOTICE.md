# Adapter dependency notices

Mizar uses unmodified **jsQR 1.4.0**, by the jsQR authors/contributors,
under the Apache License 2.0, for local QR decoding from image pixels.
Source: https://github.com/cozmo/jsQR
Package: https://www.npmjs.com/package/jsqr/v/1.4.0

The pinned package and lockfile preserve its original distribution. No source
modifications are made to the decoder. Mizar's bounded-image, ownership,
cancellation and platform adapters are separate integration code.

H5 builds the package's `dist/jsQR.js` as local `jsqr.js` (build-time minification
may change the distributed bytes, without source modifications), this notice, and the package's
complete `LICENSE` as `jsqr-LICENSE.txt`. The mini-program bundle includes the
same complete decoder at `capabilities/runtime/jsqr.js`, with its full license
co-located at `capabilities/runtime/jsqr-LICENSE.txt` and this notice copied into
its build output. Retain those files in application distributions.
The source template also retains the full
[Apache-2.0 license text](../../hosts/LICENSE-Capture-Apache-2.0.txt).
No upstream NOTICE file is supplied
by jsQR 1.4.0. This attribution does not define Mizar's overall licensing policy.

The library runs locally and has no camera, network or analytics integration.
QR-only fallback support must not be described as universal barcode decoding.

## Added general SDKs

- Native MMKV backends remain the original real SDKs; full platform license texts
  are retained under `hosts/`. H5 uses WebCrypto; mini-program encryption uses
  pinned `@noble/ciphers 1.3.0` with its MIT `LICENSE` copied into output.
  App-only authenticated same-install backups reuse those SDKs' single-store
  backup/restore and existing OS-vault providers in an isolated private purpose;
  no new cryptographic library, key escrow, cloud export or SDK license is added.
  MMKV's existing CFB is not described as AEAD. Scope and evidence boundaries:
  `docs/encrypted-storage-maintenance.md`.
- SVGA integration/version/platform differences and full upstream licenses are
  retained in `hosts/LICENSE-SVGA-*`, `packages/adapters/SVGA-LICENSE.txt` and
  `packages/ui/src/vendor/svga-weapp/NOTICE.md`. Source vendor modifications are
  bounded ownership/decoding/platform adaptation, not a new commercial SDK.
- `pako 2.1.0` provides bounded zlib preflight; its MIT/Zlib distribution license
  remains in the pinned package and is copied alongside built vendor notices.
- `leaflet 1.9.4` retains its BSD-2-Clause license in local map distributions.
  TianDiTu is an application-configured service, not bundled private map data,
  and the old provider.json/Key is intentionally excluded.
- MediaPipe Tasks/BlazeFace retain Apache-2.0 license/model card under
  `assets/mizar-face`; H5 ships local WASM/model, Android ships the same model.
  Detection is local geometric output, not identity/liveness certification.

These notices do not define Mizar's overall source license or grant an
application a provider Key, commercial license, signing identity or service.
