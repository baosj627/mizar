# iOS integration boundary

`app-info` is a shared TypeScript plugin and needs no iOS native code.
This directory intentionally contains no SDK or claimed native capability.

For a future plugin that really needs an iOS SDK, add its dependency and native
implementation here, connect it to the single `hosts/ios` project and register
actual methods. Configure required privacy usage descriptions/entitlements and
rebuild both product schemes, which share sources. Validate real-device behavior
and licensing separately from compilation. Do not put account credentials,
private keys, provisioning profiles or signing certificates here.
