# Mizar HarmonyOS host

Independent Stage-model ArkTS/Hvigor application. Official OHPM SDK packages are
pinned to Lynx, HTTP and image services 4.2.0 and PrimJS 4.2.1; no local-source overrides or sibling
repository paths. Build API 24, minimum/target API 20 (HarmonyOS 6.0.0). Native
packages are filtered to arm64; no x86_64 emulator workaround is included.

## One source, multiple products

App and Explorer share this one project and the complete `entry/src/main/`
native source. Products customize application identity; targets customize the
launcher ability label and generated `BuildProfile` fields. No native source or
business page is copied for Explorer.

| Product | Module target | Bundle name | Application / launcher label |
| --- | --- | --- | --- |
| `app` | `entry@app` | `org.mizar.app` | `Mizar · 开阳` |
| `explorer` | `entry@explorer` | `org.mizar.explorer` | `Mizar Explorer` |
| `default` (compatibility) | `entry@default` | `org.mizar.app` | `Mizar · 开阳` |

The old `product=default` and `entry@default` command remains valid and uses the App
identity configured in the workspace. The two new identities have independent private
application storage. The generated `MIZAR_HOST_VARIANT` and `MIZAR_HOST_NAME`
identify the selected host without inspecting UA/device brand or guessing from
its SDK version.

Build the selected framework frontend and stage its `main.lynx.bundle` into the
single `entry/src/main/resources/rawfile/` destination before packaging. App and
Explorer currently embed the same staged frontend artifact; changing a host
profile alone does not invent another Explorer business UI or unrestricted
remote loader. A root CLI can stage each profile's frontend before its native
build, then copy the resulting HAP to a profile-specific delivery directory.

## CLI contract

For daily development, run one command from the framework root:

```sh
pnpm dev:harmony
# List current hdc connections without building or installing
pnpm devices:harmony
# Explicit connection key, including non-interactive terminals
pnpm dev:harmony --device CONNECT_KEY
# Explorer product of this same project
pnpm dev:harmony --profile explorer
# Install and launch the Debug App without source watching
pnpm dev:harmony --device CONNECT_KEY --no-watch
```

Choose one already-connected and authorized USB/wireless device or running
emulator. The command uses an unsigned Debug HAP only for a local TCP target
whose system properties identify it as a DevEco emulator. Physical devices and
unconfirmed targets require valid product signing. The command does not create
certificates, sign into accounts, pair devices or change trust.
Successful source compilation restarts only the selected product to load the
latest Bundle. This is a full reload, not state-preserving HMR. Native/plugin
changes require stopping and rerunning. Once watching, a temporary disconnect
keeps compilation alive; reconnect the same target to sync the latest successful
version. Ctrl+C or normal terminal closure stops this session's compiler children,
HTTP service and owned forwarding without uninstalling or clearing the App.
Rerunning safely reclaims verified previous native development services belonging
to this project/platform, not unknown port listeners or other projects.
Run `pnpm doctor --platform harmony` to check your local toolchain.

For build-only inspection, the following host-local commands remain available.
Open this directory in DevEco Studio, select the installed API 24 SDK, product
`app` or `explorer`, and its matching `entry` target. The following commands were
checked with installed OHPM `6.1.2.285` and Hvigor `6.24.4`:

```sh
cd hosts/harmony
DEVECO_STUDIO_HOME=/Applications/DevEco-Studio.app/Contents
"$DEVECO_STUDIO_HOME/tools/ohpm/bin/ohpm" install --all
DEVECO_SDK_HOME="$DEVECO_STUDIO_HOME/sdk" \
  "$DEVECO_STUDIO_HOME/tools/hvigor/bin/hvigorw" --mode module \
  -p product=app -p buildMode=debug -p module=entry@app \
  assembleHap --no-daemon

DEVECO_SDK_HOME="$DEVECO_STUDIO_HOME/sdk" \
  "$DEVECO_STUDIO_HOME/tools/hvigor/bin/hvigorw" --mode module \
  -p product=explorer -p buildMode=debug -p module=entry@explorer \
  assembleHap --no-daemon
```

Root CLI inputs are `product=app|explorer|default`, `module=entry@<product>`,
and `buildMode=debug|release`; invoke `assembleHap --no-daemon` in this directory.
Run native builds serially against this shared Hvigor project. Build modes share
the output path, so copy a wanted Debug artifact before building Release.

| Product | Actual unsigned output, relative to this host directory |
| --- | --- |
| `app` | `.generated/mizar-entry/build/app/outputs/app/entry-app-unsigned.hap` |
| `explorer` | `.generated/mizar-entry/build/explorer/outputs/explorer/entry-explorer-unsigned.hap` |
| `default` | `.generated/mizar-entry/build/default/outputs/default/entry-default-unsigned.hap` |

No signing configuration is supplied. These packages cannot be installed as
signed device applications. No certificate/account identity or deployment step
is part of the root build contract.

When switching product/target in DevEco Studio, use **Sync and Refresh Project**
to update the module model before running the selected product.

The profile keys were verified against the bundled official Hvigor schemas:
`products.bundleName/label`, `modules.targets.applyToProducts`,
`targets.source.abilities.label`, and Stage targets' **`config.buildOption`**
(not a top-level target `buildOption`). See the official
[project build-profile reference](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides/ide-hvigor-build-profile-app)
and [multi-product guide](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides/ide-customized-multi-targets-and-products-guides).

## Bundle loading and runtime

The root `dev:harmony` command provides its own strictly validated loopback
Bundle URL when launching the Debug App. It dynamically creates a tunnel
for the selected target; no manual `MIZAR_DEV_BUNDLE_URL` edit is needed. The
Debug loader accepts only the exact process-local URL admitted by the host,
including the CLI session marker, not arbitrary external links or a JS-selected
URL. Release ignores development launch parameters and always uses its packaged
resource.

Debug keeps the last successfully ready development Bundle in private local
storage. New downloads are candidates until the first visible page is ready;
failed downloads or startup never replace the committed cache. An ordinary icon
launch prefers the cached page, and failed remote loading falls back to it or the
embedded Bundle. Cache files are checksum-verified and bounded to 64 MiB.
Imported development images/fonts are bundled; business APIs and remote media
still require network access. Rebuild/update the native base once for this loader;
frontend refresh alone cannot retrofit it. Release does not use this cache.

For manual IDE development, `MIZAR_DEV_BUNDLE_URL` in
`entry/build-profile.json5` can still specify your own reachable HTTP(S) Bundle
URL; rebuild Debug after changing it. The remote fetcher requires both
`BuildProfile.DEBUG` and an exact match to the active host-owned development URL.
This policy is shared by every product and does not expand Release network trust.

`MizarRuntime` registers through `LynxView.modules`. Local KV retains the actual
MMKV backend; optional encrypted stores use their separate owner contract, and
OS-protected vault items are not a Preferences or MMKV substitute. Window dimensions and actual
system/cutout/navigation avoid areas are converted from pixels to logical vp;
unavailable safe-area information is `null`. The host fills the screen and the
framework owns safe-area padding. Ordinary local KV persistence does not by
itself promise encryption or OS-vault protection.

The published core HAR has no ArkTS input Behavior. `MizarInput` supplies the
independent native TextInput component and explicitly registers both `input` and
`x-input`, accepts `value`/`controlledvalue`, `placeholder`, `disabled`, and emits
`detail.value`. The Apache-licensed
official sample pattern and modification notice are preserved in its source.

An unsigned HAP build does not validate callbacks, keyboard input or layout on a device.
