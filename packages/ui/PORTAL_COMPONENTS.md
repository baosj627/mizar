# Portal and content full-screen contracts

`MzRootPortal` and `MzFullScreen` move content out of its original scroll or
clipping subtree. They do not enter OS immersive mode, hide status/navigation
bars, remove the WeChat title bar, or create another native page.

## Public components

`MzRootPortal` props are `modelValue` (default true) and `scope` (`page` by
default, or explicitly `app`). It renders the default slot with its original
page lifecycle, events and reactive state. The component does not create a
mask, add a scroll owner or intercept Back by itself.

- `update:modelValue(false)` and `close('page-hide')` request dismissal when
  the owning page hides or unloads.
- `change(boolean)` reports whether this portal has an active render lease.
- `unavailable(error)` reports a missing Lynx host or exhausted host capacity.

Hidden owners physically remove portal contents and release their layer even
if the application ignores the model update. Showing a cached page does not
resurrect that dismissed content: the application must perform a new false →
true opening transition. `modelValue=false` also unmounts slot content.
Use explicit slot content styles; caller attributes cannot override the
private frame or z-index and accidentally escape page scope.

`MzFullScreen` props are required boolean `modelValue`, `scope`, `title`,
`showClose` (true), and `closeOnBack` (true). It supplies an opaque full-size
surface, measured safe-area padding, an optional 44px close control and a flex
content slot. Scrolling is explicit: put a single `MzScroll` in that slot if
needed. It emits `update:modelValue(false)`, `close('close' | 'back' |
'page-hide')`, and `unavailable(error)`.

Where the navigation adapter supports interception, Back is consumed by the
newest visible FullScreen, before route pop. `closeOnBack=false` consumes Back
without closing, so it cannot dismiss a lower layer. Changing this policy
does not reorder existing layers. Unsupported interception is reported;
explicit close remains available, but the component cannot promise to block
the mini-program's system return gesture. Do not disable every explicit exit
path on a platform without interception.

## Hosts and ownership

Lynx/Web uses the real `Teleport` implementation exported by vue-lynx 0.5.1.
`MzAppShell` provides one uniquely identified, full-size physical target,
outside every page scroller. It is ready before any teleport is mounted.
`PageSlot` supplies a logical page host with the actual pane frame. Each page
portal is clipped to that frame; app scope uses the full shell content area.
Frame changes follow the existing window/pane controller, not guessed device
dimensions. An empty host has no pointer target; active surfaces opt in to
pointer handling.

All logical pages in a shell share opening-order leases (maximum 64 live
portals). Their surfaces use dense z-indices within the host, preserving
cross-pane ordering; closing, hiding and destruction release leases.
The shell host is z-index 900, below the existing modal/loading/toast service
layers (1000/1100). Surface ordering and Back ordering use opening order.
Generic RootPortal content manages its own modality/Back policy if needed.

Teleport retains logical injection. The portal preserves PageContext, while
resetting consumed safe-area state and rebinding pane geometry to page scope
or to the app viewport. Consequently app-scope descendants do not inherit the
left pane's narrowed window, and their new surface reserves real safe insets.

Taro's WeChat build delegates to the native `root-portal` with `enable=true`.
It uses a fixed, explicitly framed surface and needs no Lynx AppShell target.
Without a split pane, page/app scope both cover the current native page's
content viewport: neither reaches a different native page or system UI.
The installed Taro 4.3 H5 RootPortal implementation is unsupported; Mizar's H5
build uses the Lynx/Web path instead. Native root-portal does not supply Back
interception; no per-layer PageContainer is added or fabricated.

## 弹窗的点击边界

自定义弹窗优先把遮罩和内容面板放在同一层，只给遮罩绑定关闭。这样普通选项无需逐个拦截点击，点面板留白也不会关闭。必须在祖先处理外部点击时，在内容容器上使用 `@tap.stop`。App 和 Lynx Web 需要在监听注册时就阻止原生冒泡；不要在发出业务事件后才调用 `stopPropagation()`。

如果自定义控件根本不需要改写点击，让监听直接透传到实际节点即可。如果它必须自己校验、或把同一手势转发为 `tap` 和 `click`，可从 `@mizar/ui` 导入 `useForwardedTap`：将监听声明为响应式 `ForwardedTapProps`，在根节点 `v-bind="tapBinding()"`，其中 `tapBinding = useForwardedTap(props, dispatch)`。由 `dispatch(event)` 传递原事件并决定要发出哪些通知；不要再给根节点额外挂一个 `@tap`。这个方法用于真实点击，不用于把 `confirm`、`select` 等业务通知伪装成原生事件。

## Evidence and references

Mounted tests use real Vue Teleport in a custom renderer and real Mizar
navigation/page lifecycle/window code. They check movement out of the source
scroll tree, layer LIFO, uncooperative v-model owners, hide/unload/destruction,
cross-pane geometry, app-safe-area injection, unsupported Back and missing
hosts. The Taro native portal transport is a test contract adapter, not a
mini-program compositor. These tests do not prove native hit testing,
clipping, system gestures, accessibility focus trapping or device behavior.
Those need separate H5/WeChat/native runtime acceptance. No native build is
part of this component verification.

- [Vue Teleport: target readiness, preserved hierarchy, multiple targets](https://vuejs.org/guide/built-ins/teleport.html)
- [Taro RootPortal: native detach and enable support](https://docs.taro.zone/docs/components/viewContainer/root-portal/)
- [vue-lynx Teleport example](https://github.com/Huxpro/vue-lynx/blob/main/examples/teleport/src/App.vue)
