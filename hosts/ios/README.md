# Mizar iOS host

One ordinary Objective-C/UIKit project, one `Mizar` native target and one
CocoaPods dependency graph, iOS 15+. App and Explorer are product configurations
of the same native source, not copied host applications. No developer team,
certificate or account AppID is included.

| Profile | Shared scheme | Debug / Release configuration | Bundle ID | Product / display name |
| --- | --- | --- | --- | --- |
| `app` | `Mizar` (existing entry point retained) | `Debug` / `Release` | `org.mizar.app` | `Mizar.app` / Mizar · 开阳 |
| `explorer` | `MizarExplorer` | `Debug-Explorer` / `Release-Explorer` | `org.mizar.explorer` | `MizarExplorer.app` / Mizar Explorer |

Lynx, LynxBase, LynxService, LynxServiceAPI, XElement and PrimJS are pinned
to **4.3.0**. Rebuild the native base after changing `Podfile.lock`.

Both schemes reference the same target and `Mizar/Resources/main.lynx.bundle`.
`Mizar/Info.plist` expands the selected configuration's identity/display/profile
variables. Different bundle IDs provide separate iOS application sandboxes.

The table shows the template defaults, not fixed application identifiers.
`mizar.workspace.json` is the identity source: `profiles.app.bundleId.ios` selects
the App identity when `bundleId` is a platform map; the existing shared string
form (including Explorer's default) remains supported. Both products must have
different iOS identifiers. The four project configurations share the generated
`MizarIdentity.xcconfig`, while their CocoaPods target configs and signing settings
remain separate and unchanged.

After editing identities, run `pnpm prepare:native-identities` at the framework
root before building directly in Xcode. The native CLI and bundle-staging commands
perform this synchronization automatically. Xcode's validation phase rejects
stale settings or a Bundle Identifier/profile override; it does not rewrite
configuration files after Xcode has already resolved the build settings. Open
the workspace again/build again after synchronizing if Xcode cached old settings.
Do not regenerate the entire Xcode project to change an application identifier.

## Run from the framework root

```sh
pnpm dev:ios
# Only list known devices; do not build or install
pnpm devices:ios
# Explicit target, including non-interactive terminals
pnpm dev:ios --device DEVICE_ID
# Same native project, Explorer identity
pnpm dev:ios --profile explorer
# Install and launch the embedded Debug bundle without watching
pnpm dev:ios --device DEVICE_ID --no-watch
```

The run command asks you to choose one physical device or available iPhone/iPad
simulator and builds, installs and starts only that target. A selected Shutdown
simulator is booted; no other simulator is booted, shut down or erased.
Full Xcode (with devicectl)/CocoaPods must be installed. For a physical device,
finish pairing/trust and Developer Mode,
then configure your own development signing for the selected scheme. The CLI
does not create certificates, sign into accounts or enable device settings.
Simulator builds do not need a physical-device signing identity.

Simulator development loads the local loopback service. Physical-device
development copies successfully compiled Bundles through CoreDevice into the
Debug App's private cache, so a USB or already-paired wireless connection does
not require a LAN-facing compiler server. This does not proxy business APIs.

Successful shared-source changes trigger a full reload, not state-preserving
HMR. Native code/plugins/dependencies require stopping and rerunning the command.
Ctrl+C stops this session without uninstalling the App or clearing its data.
The `native:ios:*` commands below are build-only, not device run commands.
For a reusable physical-device Debug base, run `npm run base:ios` on a Mac to
export `dist/native/app/ios/debug/Mizar-development.ipa` without connecting a
phone. The arm64 iPhone/iPad deployment baseline is iOS 15.0; provisioning must
still cover the target device. Windows can install the signed IPA using
`npm run install:ios -- --ipa PATH --device UDID` after preparing the optional
USB tool. No Mac-first installation is required.
Windows developers then run `npm run dev:ios` (or `npm run dev:ios:lan` on either
OS) and explicitly connect the installed base to its private, session-bound
LAN address. Successful edits fully reload the page. Native source, module,
permission or dependency changes require a new Mac-built base. Release has no
LAN connection UI or loader; no signing material is read by the page server.

Build the framework's native target and stage `main.lynx.bundle` into
`Mizar/Resources/` first. The `Resources` folder is a real Copy Bundle Resources
entry in the checked-in project. Missing resources fail explicitly at runtime.

```sh
cd hosts/ios
pod install
xcodebuild -workspace Mizar.xcworkspace -scheme Mizar -configuration Debug \
  -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath build CODE_SIGNING_ALLOWED=NO build
xcodebuild -workspace Mizar.xcworkspace -scheme MizarExplorer -configuration Debug-Explorer \
  -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath build CODE_SIGNING_ALLOWED=NO build
ruby verify-products.rb
```

Compile-only outputs with the commands above are
`build/Build/Products/Debug-iphonesimulator/Mizar.app` and
`build/Build/Products/Debug-Explorer-iphonesimulator/MizarExplorer.app`.
For Release settings/builds use `Release` and `Release-Explorer` respectively;
the product names remain unchanged. These commands do not boot, install on or
launch a simulator, use developer certificates or publish either product.
`CODE_SIGNING_ALLOWED=NO` disables developer code-signing tasks. The installed
Apple linker can still attach an ad-hoc signature to simulator Mach-O files;
this has no developer team, certificate or distribution identity.

If CocoaPods cannot find the pinned Lynx or PrimJS versions, refresh the
official spec repository with `pod repo update lynx-family` and retry `pod install`. Do not
substitute a different engine release.

Open `Mizar.xcworkspace`, not the `.xcodeproj`, after installation. To regenerate
the Xcode project from the auditable source definition, run
`ruby generate-project.rb`, then run `pod install` again.

Both Debug configurations can load your own development bundle URL through their Run
environment variable `MIZAR_DEV_BUNDLE_URL`, for example
`http://localhost:<dev-port>/main.lynx.bundle`. Replace `<dev-port>` with
the port printed by the current `pnpm dev:app --platform ios` command; it is allocated automatically.
Device localhost is the device itself;
use a reachable LAN hostname for a real device. ATS permits local networking,
not unrestricted arbitrary HTTP. Use HTTPS when the network or ATS requires it.
No URL schemes or external links can inject a bundle URL. Both Release
configurations explicitly compile with `DEBUG=0`, ignore this environment
variable and load only the bundled resource. Explorer does not bypass Release
security. The existing local-network ATS policy is unchanged; arbitrary HTTP
loads are not enabled.

The root CLI uses that loopback URL for Simulator. For a physical device it
instead copies the successfully compiled Bundle through CoreDevice into the
selected App's private cache and supplies the fixed-session development file
name at launch. The Debug native reader validates the owned cache name, file
boundary and size before consuming it. The file reader and URL development
branches are absent from Release; no arbitrary external file path is accepted.

`MizarRuntime` implements the version 0.1 callback contract. Geometry is measured
from the controller's full viewport in points, with real safe-area insets after
window attachment. JSON key/value storage uses an atomic Application Support
file and serial queue, reports file errors, and is persistent but unencrypted.
The framework adapter owns appId/environment key namespacing.

XElement/Input is registered explicitly under `input` and `x-input` by
`MizarInput`. Its `value`/`controlledvalue` props add controlled text updates;
official user-input events expose `detail.value`. Merely installing the Input
subspec does not register these tags, and its `default-value` is only initial.

Under the installed Apple clang, published Lynx source treats ignored future
results and deprecated UIKit APIs as errors. The Podfile demotes only those
diagnostic categories with `-Wno-error=...`, keeps them visible, and never edits
downloaded dependency source. See `Podfile.lock` for the complete resolved graph.

## 图片服务依赖

`LynxService/Image` 4.3.0 固定使用 SDWebImage 5.15.5。保留官方 `LynxService/Http`，
通过本地 `MizarLynxImageService.podspec` 单独编译官方同一版本 ZIP 中的
`LynxImageService.{h,m}`，不改上游源码、注册逻辑或缓存入口。SDWebImage
固定为 5.21.7，WebPCoder 0.11.0 与 libwebp 1.6.0 保持不变。不要同时添加
`LynxService/Image`，否则会出现两份实现。升级时复核官方 ZIP 的 SHA-256、
私有头路径和依赖声明，并验证 WebP、动图、缩略图及缓存。

## Verification

The shared host includes the official Lynx image service, the corresponding
SDWebImage dependencies, the Mizar AppIcon catalog and a white centered
LaunchScreen storyboard. Both product configurations use these same resources.

Run `ruby verify-products.rb` in this directory after preparing the native
dependencies. Verify both schemes and identities separately. A compile-only
check does not validate signing, device launches or runtime behavior.
