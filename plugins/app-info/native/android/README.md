# Android integration boundary

`app-info` is a shared TypeScript plugin and needs no Android native code.
This directory intentionally contains no SDK or claimed native capability.

For a future plugin that really needs Android SDK methods, add its dependency
and native implementation here, connect it to the single `hosts/android`
project, register actual methods with the host, declare required permissions
and rebuild both product variants. App/Explorer share native source; never copy
the bridge into separate product projects. Validate real-device behavior and
licensing separately from compilation. Do not put keys or signing files here.
