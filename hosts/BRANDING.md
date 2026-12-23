# Shared Mizar branding

The App and Explorer variants share the approved **M-shaped folded bridge +
single coral star** identity. Installation identifiers, display names and bridge
contracts are unchanged. Both products use white launch backgrounds, never a
stretched/cropped illustration; the logo stays centered at a fixed logical size
when a device rotates or unfolds.

## Source and reproducible export

- `src/assets/brand/mizar-app-icon.png`: approved opaque white app-icon source.
- `src/assets/brand/mizar-mark-source.png`: approved transparent raster source.
- `src/assets/brand/mizar-mark.png`: alpha-trimmed 512px page mark. Pages import
  only this optimized file, not either full-resolution source.
- `scripts/generate-brand-assets.mjs`: deterministic resizing/padding of these
  exact images; no tracing, recoloring or replacement drawing.

Run `node scripts/generate-brand-assets.mjs` on macOS to export launcher/favicon
resources using the system `sips` command. To also regenerate the transparent
page mark, supply `MIZAR_SHARP_MODULE` as an absolute path to an installed
`sharp` module; only trim, resize and PNG compression are used. Ordinary builds
use the committed outputs and need neither image tool.

| Surface | Registered assets |
| --- | --- |
| Android | Five launcher density PNGs, adaptive white icon, centered legacy launch drawable and Android 12+ splash attributes |
| iOS | Shared AppIcon asset catalog, coral AccentColor, centered aspect-fit LaunchLogo storyboard; both generator and Xcode project include them |
| HarmonyOS | Identical `app_icon.png` in AppScope and entry; existing white start-window background |
| H5 | PNG favicon and Apple touch icon, copied by the Lynx H5 configuration |

PNG masters are raster artwork, not editable vector masters. The image export
does not constitute trademark clearance or app-store/device acceptance.

## Native page image support

Launcher icons alone do not enable Lynx `<image>` rendering. The native hosts
therefore install the official image services matching their engine pins:

- Android: `lynx-service-image:4.1.0` and Fresco `2.3.0`; the Fresco pipeline
  initializes and the service registers before `LynxEnv` initialization.
- iOS: `LynxService/Image:4.1.0`; its podspec pins SDWebImage `5.15.5` and
  SDWebImageWebPCoder `0.11.0`. The actual service source uses
  `LynxServiceRegister`, so no private-header/manual registration is added.
- HarmonyOS: `@lynx/lynx_image_service:4.2.0`, backed by its declared
  `@ohos/imageknifepro:1.0.9`; registered before `LynxEnv.initialize`.

These are the [official Lynx integration patterns](https://lynxjs.org/guide/start/integrate-with-existing-apps.html),
checked against the exact installed package sources. Source registration and
successful compilation are not proof of rendered images on an actual device.
The shared PNG page mark is embedded as a data URI by the Lynx bundle build;
native resource staging/host loader policy is unchanged.

## Verification — 2026-10-05

- Android: JDK 21 Gradle `:app:testAppDebugUnitTest`,
  `:app:testExplorerDebugUnitTest`, `:app:assembleAppDebug` and
  `:app:assembleExplorerDebug` passed. Both Debug test suites retain 14 passing
  tests each; unchanged test tasks may be up-to-date. `aapt dump badging`
  confirms the launcher now resolves the adaptive icon without changing IDs.
- iOS: both `Mizar / Debug` and `MizarExplorer / Debug-Explorer` built for the
  generic iOS Simulator using `CODE_SIGNING_ALLOWED=NO`. The processed Info.plist
  contains AppIcon and LaunchScreen; `verify-products.rb` checks their shared
  resource registration as well as identities/security. No device signed build.
- HarmonyOS: App and Explorer `assembleHap` Debug builds passed with the actual
  image-service/native libraries and new icon resources. HAPs are unsigned.
- `node --test tests/brand-assets.test.mjs`: three source/PNG-contract tests pass.
  Property-list, storyboard/XML and Ruby syntax checks pass.

After the final shared page build, `npm run stage:hosts` copied the redesigned
frontend to all three hosts. All six Debug products were rebuilt **serially**,
then archived through the existing artifact-copy helper under
`dist/native/<app|explorer>/<android|ios|harmony>/debug/`. Build metadata was
updated without changing identifiers/signing or claiming device acceptance.
The archive copy replaces complete `.app` directories so old resources cannot
survive the refresh. The current Android and iOS native AccentColor sources use
functional coral `#D83A48`; bright `#FF655C` is reserved for small shared UI/icon
accents against neutral `#F7F8FA` and white surfaces. The approved Logo artwork
is unchanged. All six packages below include these current native colors.

The light home-page refresh rebuilt all six products serially once more.
The current bundled frontend, including the cached-page window-resume
correction, is **404,486 bytes**, SHA-256
`97bf92b9859cdd22bd0f42e8fe8fb81ceb60692bfc757b86a68c368ec3d24057`.
This exact hash was verified from **each archived APK, iOS .app and Harmony HAP**
and its `build-info.json`, not only from staging resources. All six build
commands succeeded; current logs are
`/tmp/mizar-home-light-{android|ios|harmony}-{app|explorer}.log`.
The 130 shared contract tests, portability checks, both TypeScript targets and
App/H5/WeChat bundle builds passed. H5 interactive checks covered the four tabs,
search/state retention, real local HTTP response, favorites, saved forms and
overlay cancellation/loading cleanup; these are separate from native evidence.

These checks prove package/resource integration of the final page bundle, not
its rendered device behavior. No device was installed, launched or tested.
Existing upstream warnings remain visible (Apple SDK deprecations, Harmony
published-HAR API warnings and Android Gradle migration notices); this is not a
warning-free or rendered-runtime acceptance claim.
