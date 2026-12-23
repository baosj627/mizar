# Harmony optional modules

The root `mizar.modules.json` controls `faceDetection`, `svga`, `map` and
`nativeTasks` in the same App/Explorer Harmony project. All are enabled by
default. These switches are compile inputs, not runtime UI hiding.

The sole registered `entry` module in `build-profile.json5` uses
`./.generated/mizar-entry`. The root Hvigor file prepares that framework-owned
source projection synchronously before evaluating the entry module graph.
The original `entry/src` is the source of truth; edit application/native source
there, not in the generated directory. No second project or product is created.

Disabled modules remove their implementation sources and corresponding imports,
construction, invoke dispatch, capability registration and lifecycle calls.
SVGA additionally removes its component behavior and `@tb-open/svga` dependency;
native tasks remove the framework worker from `sourceOption.workers`;
map/face assets are excluded from projected raw files. Camera's face-detection
capability becomes `false` when the detection module is absent. Unrelated camera,
location, crypto, shared runtime services, MMKV and Lynx stay.
Shared permissions are preserved; disabling map does not disable ordinary GPS,
and disabling face detection does not remove camera use elsewhere.

The projection copies source/configuration/resources, preserving target options,
custom workers and relative local font-glue dependency/CMake inputs. Root SDK,
signing and AppScope settings remain in the existing project. Request/task plugin
copies use their canonical `plugins/` sources so direct IDE evaluation does not
depend on an old CLI stage. An unexpected consumer of a disabled implementation
fails explicitly instead of silently retaining it.

`pnpm setup:harmony` prepares the module before actual OHPM installation.
`pnpm native:harmony:app` / `pnpm native:harmony:explorer` refresh again after
staging and install dependencies when their input fingerprint differs. For direct
DevEco use, sync/install project dependencies after changing module configuration
(or run `pnpm setup:harmony` first), then start a new build. Hvigor source roots
are additive, so this integration does not use a fictitious exclusion-only
`sourceRoots` option.

The projection receipt is `.generated/mizar-entry/.mizar-projection.json`.
Successful CLI OHPM installation records its declaration fingerprint separately
in `.mizar-ohpm-installed.json`; it is an input-installation observation, not
package or device verification. The generator updates only tracked source
members, verifies their hashes, rejects foreign modifications and symlinked
inputs/outputs, and preserves `build`, `oh_modules` and OHPM's own lock file.
Existing archived HAPs are untouched. Generated products are under
`.generated/mizar-entry/build/<product>/outputs/<product>/`.

Before archiving, `verifyHarmonyModules(hap, plan)` reads the actual bounded HAP,
matches `resources/rawfile/mizar-modules.json` to the selected plan and scans all
packaged executable `ets/*.abc` for known disabled implementation class/record
and task-worker identities. Disabled face/map raw files, a task-worker ABC and
the independent `libsvga.so` must be absent. This is a known-closure residual
gate, not a complete bytecode verifier or enabled-capability acceptance; shared
Lynx/MMKV/font libraries and retained license notices are not forbidden.

Focused source projection and Hvigor public-type checks are distinct from a
real HAP build, package-content audit, installation and hardware acceptance.
No byte-size saving or capability acceptance follows from source checks alone.

References: [Hvigor context hooks](https://developer.huawei.com/consumer/cn/doc/HarmonyOS-Guides/ide-hmos-hvigor-config-ohos-sample),
[root build profile](https://developer.huawei.com/consumer/cn/doc/HarmonyOS-Guides/ide-hmos-hvigor-build-profile-app).
The installed Hvigor 6.24.4 public declarations/source graph were inspected.
