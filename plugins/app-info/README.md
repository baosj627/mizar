# @mizar/plugin-app-info

A real shared plugin installed from the application's `src/plugins.ts` list.
It has no native dependency or registration and accepts every framework target,
including `unknown` without pretending that platform APIs are supported.

```ts
import { mz } from '@mizar/core';
import type { AppInfo } from '@mizar/plugin-app-info';

const info = await mz.callPlugin<AppInfo>('app-info', 'getInfo');
```

`getInfo` ignores its optional argument (`{}` is accepted) and returns
`{ appId, environment, target, capabilities }`. Identity fields are captured
from the installed Mizar instance; `capabilities` is a fresh real
`api.getCapabilities()` snapshot. `appId` is the framework's storage namespace,
not an Android package, iOS bundle ID, Harmony bundle name or WeChat account ID.

This is identical shared source on Lynx native, Lynx for Web and Taro. Target
and capability values differ only according to the configured adapter and
actual providers. The native subdirectories are integration notes/placeholders,
not native app-info implementations.
