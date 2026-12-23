# Harmony integration boundary

`app-info` is a shared TypeScript plugin and needs no Harmony native code.
This directory intentionally contains no SDK or claimed native capability.

For a future plugin that really needs a Harmony SDK, add a supported dependency
and native implementation here, connect it to the single `hosts/harmony`
project and register actual methods. Declare permissions and rebuild both
products from the shared host source. Validate real-device behavior and licensing
separately from compilation. Do not put private keys, certificates or signing
profiles here, and do not claim an Android/iOS SDK works on Harmony unchanged.
