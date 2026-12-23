# Measured content components

These additions preserve existing default behavior and the coral theme. They
do not add a scroll owner, browser-DOM calls in business code, or a public
selector-query API. Geometry is UI-private.

## MzNoticeBar

Existing `static` (default) and `vertical` modes remain unchanged. New mode
`horizontal` displays the current message in one line. It does not rotate the
message array; use `vertical` for that existing behavior.

- `speed`: logical pixels per second, default 40, bounded to 0–1000. Zero
  disables movement. Invalid non-finite values use the default.
- `gap`: spacing between repetitions, default 32px, bounded to 0–1000.
- Existing `paused` pauses the CSS animation in place and stops measurement
  timers. Page hide also pauses animation and cancels pending queries/timers.
- `measure({viewportWidth, textWidth, overflow})` reports changed, actual sizes.
- `unavailable(error)` reports failed native queries, never an estimated width.
- `ref.refresh(): Promise<boolean>` requests an immediate measurement when
  active; false means disabled/hidden/cancelled/query failure.

The viewport and an unwrapped, intrinsic-width text node are measured. Long
text uses two equal measured segments, one decorative and accessibility-hidden,
with a linear animation travelling half the full track. Its duration is
`(textWidth + gap) / speed`. Short/zero-width text does not animate. Changing
text, speed, gap or measured dimensions resets the cycle; pausing does not.
There is no character-count estimate or fixed oversized measurement canvas.
Native screen-reader behavior still requires separate client acceptance.

## MzWaterfall

`heightMode="explicit"` remains the default and keeps the existing height-based
column layout. `MzWaterfallItem.height` is now optional; explicit mode still
uses the existing 120px fallback when absent/invalid. Auto mode ignores it.

`heightMode="auto"` measures the container width, commits the resulting equal
column width, then measures each item's natural height at that width. It assigns
each following item to the currently shortest column. The container receives
the resulting measured total height, with no nested vertical scroller.

- Every valid unique-key slot is mounted once. Stable-key items use absolute
  positioning after measurement; moving columns does not destroy their state.
- Before valid geometry exists, items remain in ordinary vertical flow. Initial
  width zero does not publish invented positions. When width becomes available,
  the width/height measurement sequence runs again.
- `#item({item, index, column})` retains its existing arguments. In auto mode
  `column` is undefined until measured; do not make natural height depend on
  this value. Avoid `height: 100%` in auto slots: use natural content or explicit
  image dimensions/aspect ratios so a measurable intrinsic height exists.
- `layout({height, columns, items})` reports only changed measured layouts.
  Each item is `{key,index,column,left,top,width,height}`; its type is exported
  as `MzWaterfallPosition`. Application objects are never mutated.
- `unavailable(error)` reports missing/invalid/failed measurements. The
  component falls back to ordinary flow rather than guessed heights.
- `ref.refresh(): Promise<boolean>` runs up to two measurement passes and
  returns whether a valid auto layout is ready. Cancellation never starts a
  replacement pass. Explicit mode returns true without querying.

Give the container its normal untransformed content width; place padding around
it, not on the measured root. Items with duplicate/invalid keys are excluded,
as in explicit mode. Auto mode renders all items; it is **not virtualization**.

## Platform contract, changes and lifetime

Both components reuse the existing private rectangle queries: Lynx's immutable
`select().invoke({method:'boundingClientRect'}).exec()` chain and Taro's
`nextTick` plus page-scoped `createSelectorQuery().in(page)` batch. Flat results
and Lynx `{data: rect}` results are normalized. Each query times out after 1500ms.
Notice's text query uses its viewport as an explicit ancestor with Taro's
`#ancestor >>> #descendant` selector: recursive Taro templates can place the
text inside a native custom-component boundary where a page-level ID query
returns null even though the text is visibly rendered. This private scope does
not change Waterfall or scroll-owner queries.

Lynx layout events request a fresh measurement. A single-flight 500ms fallback
checks enabled components while their page is active on both renderers; this also catches Taro
async image/text layout and viewport changes without assuming a per-view resize
event. A CSS-hidden/zero-width subtree retains this slow check so becoming visible
can be detected; a framework page-hide cancels it. Updates are not an immediate
ResizeObserver guarantee. Call `refresh()`
after application changes when immediate layout is needed. Stable measurements
do not repeatedly emit or restart the animation. Polling is linear in the
number of rendered auto-waterfall items; paginate large datasets.

Page hide/unmount/disable cancels pending native callbacks, timeout and polling.
Page show resumes measurement. Superseded content generations cannot publish
late results. A persistent identical query error is reported once until recovery.

API checks used installed Taro 4.3.0 `types/api/wxml/index.d.ts:191` and existing
Lynx query implementations; CSS follows official
[intrinsic layout](https://lynxjs.org/guide/ui/layout/index.html),
[white-space](https://lynxjs.org/api/css/properties/white-space.html),
[animation](https://lynxjs.org/api/css/properties/animation.html), and
[Taro rectangle query](https://docs.taro.zone/docs/apis/wxml/NodesRef) contracts.
No old media assets, icon fonts, business endpoints or vendor code were copied.

Mounted tests compile both renderer SFC paths and exercise native query callback
contracts, zero/changed sizes, async content, cancellation, timer cleanup and
stable slot instances. Those mocked geometry callbacks are not an actual layout
engine. CSS compilation/type checks are not evidence of physical motion, font
metrics or native-device rendering. Browser/WeChat and Android/iOS/Harmony
acceptance remain separate; no native build is claimed by this change.

Demo: component tab → ContentControlsPanel → 消息提示 (long/short and pause),
LayoutControlsPanel → 自动测高瀑布流 (grow/reset the first natural-content item).
