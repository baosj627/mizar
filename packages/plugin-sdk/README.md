# @mizar/plugin-sdk

Private workspace package for Mizar plugin authors. It wraps the existing core
registry; it does not load native SDKs or turn a registry entry into a capability.

```ts
import { definePlugin, installPlugins } from '@mizar/plugin-sdk';

const plugin = definePlugin({
  name: 'my-plugin',
  version: '0.1.0',
  targets: ['web'], // omit only when setup really supports every target
  setup(context) {
    // Acquire resources here, not at module import time.
    // context.onDispose(cleanup) registers cleanup before later async work.
    return { methods: { read: () => context.api.getCapabilities() } };
  },
});

const installation = await installPlugins(api, [plugin]);
// Pages may now use api.callPlugin('my-plugin', 'read').
await installation.dispose();
```

`api` should be the concrete instance returned by `configureMizar` or
`createMizar`. `PluginContext` contains `api`, `appId`, `environment`, `target`
and `onDispose(cleanup)`. A definition's `setup` may return a Promise of
`{ methods, dispose? }`; each method receives optional `unknown` arguments.
`PluginCleanup` may return `void` or `Promise<void>`.

The installer validates target support and duplicates before starting the
batch, rejects concurrent installation of the same name, and rolls back only
its own registrations in reverse order on failure. During asynchronous setup,
the core registry contains a lifecycle entry with no callable methods; await
installation before using the plugin. Missing methods remain `UNSUPPORTED`.

Register cleanup immediately after acquiring a resource, before awaiting more
work. Both `onDispose` callbacks and the returned `dispose` run in reverse
registration order; registering the same function twice does not call it twice.
Setup failures, installation disposal and core disposal all trigger cleanup
once. Pending calls are cancelled when the installation is disposed. A foreign
SDK's underlying asynchronous work cannot be forcibly cancelled: register its
own cancellation function, and resources returned after disposal are cleaned
when their setup resolves.

`installation.dispose()` is idempotent and awaits queued cleanup. It attempts
every cleanup and rejects a typed `PLUGIN_ERROR` if any fail. Core's existing
`api.dispose()` is synchronous: it starts cleanup without throwing async errors;
call and await `installation.dispose()` during teardown to observe completion
and cleanup failures. A planned shutdown may dispose the installation before
the core for strict reverse plugin teardown order. A host destroy event must
instead call core disposal synchronously while page lifecycle hooks are still
mounted, then unmount the UI and observe installation cleanup when available.
This also cancels pending setup without waiting for it. Async cleanup completion
is best-effort if the native host has already torn down its JavaScript runtime.
Legacy definitions need no new contract and keep their version strings and
single-argument method behavior.

## Optional contract

```ts
const deviceInfo = definePlugin({
  name: 'device-info',
  version: 'native-owned', // opaque registration version, not coerced to semver
  targets: ['lynx'],
  contract: {
    schema: 1,
    requires: { operations: ['getDeviceInfo'] },
    native: {
      key: 'MizarRuntime', bridgeVersion: '2', version: '2',
      methods: ['getDeviceInfo'],
    },
    methods: { read: { effect: 'read', timeout: 5000, maxConcurrent: 2 } },
  },
  setup(context) {
    return { methods: { read: () => context.api.getDeviceInfo() } };
  },
});
```

This wraps the actual existing host operation.
`MizarRuntime.version: '2'` is the bridge protocol revision,
not a Lynx, OS, or vendor SDK version. `mz.getNativeModuleCatalog()` reads only
the actual registered host table; old hosts, H5 and mini-program runtimes without
that native catalog return `UNSUPPORTED`. `mz.getPluginInfo(name)` reports
current registration metadata and real own method names (an asynchronous setup
entry has an empty method list); neither method claims OS permission or SDK
authorization. A contract cannot name an arbitrary native class, file path,
command, selector or remote module URL.

Contracts are copied and deeply frozen. The full batch is checked before any
setup starts, and requirements are checked again against current facts before
setup and method dispatch. Dependencies must already be registered or appear
earlier in the batch; optional `versions` are exact opaque alternatives.
Declared methods must exist as real own implementation functions. Declaring
capabilities, native operations or versions never creates them.

`permissions` contains intent entries (`name`, `scope`, optional
`allowLimited`). Only entries referenced by `methods[name].permissions` are
checked. `system`, `browser` and `mini-program` must match the actual target and
the real permission result. These guards call `checkPermission`, **not**
`requestPermission`: a denied, unknown or mismatched result cannot silently
prompt or become a grant. Request authorization explicitly in application UI.

Contract methods optionally receive a second `PluginCallContext` with
`signal`, absolute `deadline`, `onCancel(cleanup)` and `trackResource(resource)`.
The deadline includes core hooks, requirements and permission waits; core and
SDK share one deadline. Register the native provider's real stop/cancel action
with `onCancel`. Cancellation and timeout stop logical delivery, not physical
native work: a token remains until the actual implementation Promise settles.
Limits are 32 physical calls across SDK owners and a per-method default of 8
(`maxConcurrent: 1..32`). Timeout defaults to 30 seconds and can be 1..120000 ms.
Legacy methods without a contract still receive only their original argument.

## Resource obligations

Declare each resource's `key`, `kind`, `scope`, `maxCount` and optional total
`maxBytes`; then track a newly acquired resource immediately:

```ts
const lease = context.trackResource({
  key: 'images', id: actualOwnedId, bytes: actualSize,
  release: () => releaseWithActualProviderAck(actualOwnedId),
});
await lease.release();
```

`release` must be idempotent and resolve the **actual** physical release result.
Only boolean `true` refunds the slot and bytes. `false`, rejection or an unknown
result retains them; `lease.release()` can retry after a failed attempt and
deduplicates an in-flight attempt. Do not return `true` merely because deletion
or cancellation was scheduled. Identifier and byte snapshots cannot be changed
by mutating the resource options after acquisition.

`runtime-owned`/`external-user-grant` ledgers belong to the concrete runtime,
including a failed-cleanup reinstall; `app-installation` quotas are shared by
same-app registrations; `process-cache` quotas span app IDs in this JS process.
These are bounded cooperative SDK obligations, not OS permission grants or a
cross-process storage registry. Native backends must retain their own real
installation/process quotas and access checks. Tracking an external grant does
not grant permission to revoke another runtime's reference. A method can track
only resource keys listed in its `methods[name].resources`. A late resource
returned after cancellation/disposal is queued for cleanup, and unknown ACKs
remain visible as retained budget/`PLUGIN_ERROR` rather than fake success.

The SDK is for trusted application plugin code. It does **not** sandbox hostile
JavaScript: `context.api` is still the cooperative application facade. Resource
release callbacks, `effect: 'read'|'write'` and declared scopes are policy intent;
native adapters/providers remain the authority for paths, leases, permission,
foreground ownership, actual callbacks and OS support. Source/model tests do
not replace real host build, hardware, permission or service acceptance.
