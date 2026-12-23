# MzUpload: explicitly submitted, component-owned media

`MzUpload` selects local media but never automatically uploads it. All platform
work goes through `mz.chooseMedia`, `mz.uploadFile`, `mz.releaseMedia`,
`mz.previewImage` and `mz.createTaskQueue`. No server, credentials, business
response parser, path-based file deletion or platform SDK is built in.

## Props and events

- `upload?: {url, name?, headers?, formData?, timeout?, allowInsecureLocalhost?}`:
  application-supplied transfer configuration. No URL means selection-only;
  explicit upload requests fail rather than claiming success. The core HTTPS,
  header, form-field and development-localhost rules remain authoritative.
- `choose?: {mediaType?, sourceType?, timeout?}`: forwarded media selection
  options. Default is album/images. A camera-only request selects one item;
  unsupported camera/media combinations are reported by the real adapter.
- `maxCount` defaults to 9 (bounded 1–32); a single picker request is at most 9.
  `maxFileBytes` defaults to 50 MiB (bounded 1–50 MiB), `maxTotalBytes` to
  128 MiB (bounded 1–256 MiB). Non-integer values use defaults. Excess returned
  resources are rejected and released, never silently retained off-screen.
- `concurrency` defaults to 2 (bounded 1–4); `maxPending` defaults to 16 (0–64).
  These two queue settings are captured on mount; remount to change them.
- `disabled` blocks selection/new upload/preview, not cancellation or cleanup.
  `cancelOnHide` defaults to true. `title` defaults to “待上传文件”.

`change(snapshot)` supplies detached metadata snapshots containing `items`,
`choosing`, `hidden`, `disposed`, and `cleanupPending`. Item state is one of
`selected`, `queued`, `uploading`, `transferred`, `error`, `cancelled`.
Each item contains its temporary `file`, observed `progress` or null, and any
HTTP `response`/error metadata. There is deliberately no external file v-model:
the component cannot adopt, delete or upload arbitrary caller-owned handles.

`response(item)` is emitted for every non-stale HTTP response, including
4xx/5xx. A 2xx response sets `transferred`, meaning transport completion only.
The response body is untouched text; the application must interpret business
receipts. There is no business `success` event and no automatic retry. Progress
comes only from transport callbacks; unknown totals remain null, and completion
does not invent a missing 100% callback.

`error({operation, fileId?, error})` reports selection, upload, preview or
release errors. HTTP failure remains in `response`/item state. User picker
cancellation is not turned into a generic error alert.

## Ref methods

- `choose(): Promise<boolean>` starts selection.
- `upload(id?): Promise<boolean>` explicitly submits one owned item or all
  selected/failed/cancelled items. The boolean means at least one queue task
  was accepted and its consumer wait settled, **not** HTTP/business success.
- `retry(id)` is an explicit upload attempt with current props; queued attempts
  retain the endpoint/headers/form fields approved at their original submission.
- `cancel(id?)` cancels one/all uploads and retains the source for retry.
- `preview(id)` opens images only; videos remain selectable/uploadable but are
  not passed to an image-preview API. Preview success means opened, not closed.
- `remove(id)` cancels and removes one owned row, then requests its release.
- `clear()` invalidates pending selection, cancels uploads, removes all rows
  and requests release. `retryCleanup()` retries only failed release records.
- `dispose()` retires the controller and cleans current resources. Late
  selections are released when they arrive, not awaited indefinitely. A false
  cleanup result/pending count must not be described as successful deletion.
- `getSnapshot()` returns detached current state.

## Ownership, cancellation and quotas

Only IDs returned by this component's selection are owned. Event recipients
borrow their metadata; they must not release those IDs or persist temporary
paths as permanent files. Distinct IDs may legitimately share a native path;
the UI neither deduplicates by path nor touches another component's records.
Actual shared-path/preview/upload leases belong to the adapter.

Cancel/clear/remove use queue signals and attempt revisions. Late progress or
responses cannot overwrite a retry or resurrect removed rows. Cancelled work
still occupies its queue concurrency slot until its callback truly settles;
native quota limits may additionally reject work from concurrent components.
The UI does not bypass the runtime's shared 256 MiB/128-resource budget.

Page hide cancels uploads by default but retains selected media and previews.
It does not cancel the system picker merely because opening that picker caused
a hide. Unload/unmount cancels selection and uploads, then requests release.
Release failures retain retry records. While mounted, they are reported via
`error`; teardown failures are also logged, not converted to a successful
cleanup assertion. Underlying deletion failure records remain adapter-owned.

An empty runtime-owned queue acts as a lifetime sentinel until pending late
cleanup settles. Once its creating runtime is disposed, this controller
retires and never sends old IDs to a replacement `mz` runtime. Old-runtime
resource cleanup remains that runtime/adapter's responsibility; recreate the
component after runtime replacement. This is not a promise of hot-swapping an
already-disposed native bridge.

## Verification boundary

Executable controller tests use the real Mizar task queue, with deferred media
and transfer boundaries. Mounted SFC tests execute both renderer paths and the
real page lifecycle. They cover manual-only upload, quotas, unknown progress,
HTTP/business-result distinctions, cancellation/retry, shared-path IDs,
hide/unload, late results, release failures and runtime retirement. They do
not upload private files, call a live server, prove camera/album authorization,
or certify any OS preview lifecycle.

The UI always requests release through the owner API, including during removal.
Adapter protection of files used by an open preview must be independently
verified. In particular, Taro preview completion is not a close notification;
the separately maintained adapter must not unlink an active preview based only
on that Promise.
