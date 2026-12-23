# Scroll-aware UI contracts

`MzSticky` and `MzIndexList` use the page's existing `MzScroll`. They do not
create a second vertical scroller or query browser DOM from application code.
No new `mz` business capability or public selector-query facade is introduced.

## MzSticky

Props: `top` (logical pixels, default 0), `zIndex` (0–999, default 10),
`disabled` (returns the element to relative flow). The default slot is unchanged.
This is real renderer `position: sticky`, not a fixed-position approximation.
Its containing block must extend through the area where it should remain
sticky; wrapping it in a short or clipping ancestor can end or prevent sticking.
Put page headers directly in the scroll content, and give the header an opaque
surface where needed. No synthetic `stuck` or scroll-completion event is offered.

Lynx's restriction to direct children of scroll-view applied before 3.9.
The configured Android/iOS 4.1 and Harmony 4.0 hosts are newer, but compatibility
documentation is not native-device acceptance. See the official
[position contract](https://lynxjs.org/api/css/properties/position.html).

## MzIndexList

Props: `groups: { value: string | number; label: string; disabled?: boolean }[]`,
`modelValue`, `offsetTop` (pixels above the index bar), `animated` (default true),
`disabled`, `label`. Duplicate or invalid group keys are rejected by the shared
selection normalization. Disabled sections remain visible but cannot be chosen.

- `#section({group, index})`: arbitrary section content, with no fixed row height.
- `#header({group, index})`: optional replacement for the default group heading.
- `update:modelValue` / `change(value)`: observed current section, not an assumed
  completed programmatic scroll. External value changes request a measured jump.
- `select(value)`: native scroll command was dispatched; not animation completion.
- `unavailable(error)`: no owning scroll, missing/hidden nodes, invalid geometry,
  interrupted geometry, native query timeout or unavailable scroll command.
- `ref.refresh(): Promise<boolean>`: refresh actual native geometry.
- `ref.scrollTo(value): Promise<boolean>`: remeasure and dispatch a valid jump.

The index control is a wrapping sticky top bar with minimum 44px hit targets.
It does not claim the old narrow side-rail drag gesture or virtualized sections.
All section content is rendered under the single parent scroll owner. Each tap
remeasures, so asynchronous images or different slot heights cannot cause
`index * rowHeight` jumps. Geometry also refreshes after scrolling settles,
group changes, page ready/show, and Lynx layout events. Call `refresh()` after
asynchronous content changes when immediate active-section accuracy is needed,
especially on mini-program renderers without a per-view layout event.

Put spacing in a content wrapper, not padding/borders on `MzScroll` itself.
The scroll owner's private first child is a zero-height content origin.
Changing or removing that origin, putting leading layout decorations before it,
or applying transforms to the owner/anchors invalidates the geometry contract.
The sticky rail's *measured* height is subtracted from jump destinations.

## Internal measurement and verification

`scroll-owner.ts` is package-private and is not exported from `@mizar/ui`.
Both scroll renderers provide actual observed offsets and a measurement epoch.
Native rectangles for viewport, content origin and section anchors are queried
in one request batch. Content offsets are `anchor.top - origin.top`; viewport
offset is `viewport.top - origin.top`. No device width, row height or timeout
is used to fabricate missing geometry.

Lynx uses official `createSelectorQuery().select().invoke({method:
'boundingClientRect'}).exec()`; Taro waits for native render via `nextTick` and
uses page-scoped `createSelectorQuery().in(page)` and `boundingClientRect`.
Queries have a bounded failure timeout, reject when scrolling changes their
epoch, and clear timers/ignore late callbacks on owner hide or destruction.
Existing Taro observed-scroll-top synchronization and public repeated
`scrollTo` commands remain intact. Public scroll event payloads are preserved.

Mounted SFC tests exercise both renderer paths, variable geometry, dynamic
remeasurement, disabled/missing groups, real scroll-event normalization,
controlled values, stale query rejection, timeout and teardown. Native query
callbacks in those tests are contract mocks, not an actual native layout engine.
CSS delegation tests are likewise not proof that a header physically sticks.
Browser, WeChat tool and Android/iOS/Harmony device scrolling/sticking require
separate acceptance; no native build or device acceptance is claimed here.
