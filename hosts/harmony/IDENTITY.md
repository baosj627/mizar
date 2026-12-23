# Harmony product identity

The existing single Harmony project resolves `profiles.app.bundleId.harmony`
from the root `mizar.workspace.json` (legacy string identities remain compatible
through the shared resolver). Explorer likewise supports a string or platform
map. Missing/invalid Harmony IDs and App/Explorer
collisions fail before applying an identity; other platform fields are not used
as a fallback.

The root `hvigorfile.ts` installs the official `afterNodeEvaluate` hook. Public
`OhosAppContext.setAppJsonOpt` / `setBuildProfileOpt` update only the in-memory
bundle names. CLI and direct DevEco builds therefore use the same identity:
`app` uses the App ID, `explorer` uses Explorer, and IDE `default` maps to App.
Existing product names, SDK versions, labels, targets and developer signing
configuration stay unchanged. Neither native JSON5 nor signing files are
rewritten; no second project is generated.

Changing bundle name still requires the application to configure its own
matching Harmony provisioning/signature. An unsigned HAP or source/type test
does not prove a signed package or installable device identity. After changing
the workspace, start a new DevEco build/sync so Hvigor evaluates the hook again.

Official API reference:
[Hvigor build-context customization](https://developer.huawei.com/consumer/cn/doc/HarmonyOS-Guides/ide-hmos-hvigor-config-ohos-sample).
The installed Hvigor 6.24.4 types and setters were also checked; framework tests
exercise the actual hook with controlled SDK contexts, not a HAP build.

After packaging, `verifyHarmonyIdentity(hap, expectedBundleId, profile)` from
`scripts/verify-harmony-identity.mjs` checks the actual bounded ZIP's root
`module.json` against the selected identity before archiving. The current SDK
does not include its product name there; the receipt then explicitly reports
`productProfileVerified:false`, rather than inferring it from a file name.
This gate does not verify a signature, provisioning or device installation.
