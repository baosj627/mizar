# 能力与插件

## 接口调用

先看同项目已有服务、鉴权与错误处理。用 `pnpm ai:context mz.request usePageScope` 查类型入口，继续看 `RequestOptions` 和 `RequestResponse<T>`；`headers` 为复数。HTTP 失败可能正常返回，必须处理 `statusCode`，再按后端契约判断业务结果。只有确认读取无副作用时才传 `effect: 'read'`，不能仅凭 GET 就允许重放。

以下是一个固定详情页的读取模式。放在 setup 中；`itemId` 由 onLoad 赋值。`itemUrl`、`parseItem` 和 `Item` 由业务层提供，分别负责生成 URL、校验响应和定义数据。不要编造接口地址或把泛型当校验。

```ts
const scope = usePageScope('item')
const detail = ref<Item | null>(null)
const state = ref<'idle' | 'loading' | 'ready' | 'failed'>('idle')

async function loadItem() {
  if (!scope.visible || !itemId.value || state.value === 'loading' || state.value === 'ready') return
  const current = scope.capture()
  state.value = 'loading'
  try {
    const res = await mz.request<unknown>({
      url: itemUrl(itemId.value), method: 'GET', effect: 'read', signal: scope.signal,
    })
    if (!current()) return
    if (res.statusCode < 200 || res.statusCode >= 300) throw new Error('HTTP ' + res.statusCode)
    detail.value = parseItem(res.data)
    state.value = 'ready'
  } catch {
    if (current()) state.value = 'failed'
  }
}

onShow(() => { if (state.value === 'idle') void loadItem() })
onHide(() => { if (state.value === 'loading') state.value = 'idle' })
```

先注册 `onLoad` 再注册 `onShow`，因为注册时可能同步回放。隐藏时本轮 `capture()` 失效；同一个页面实例再次显示，只重试被中断的工作。失败时给用户可见的重试入口调用 `loadItem`。

出栈后重进是新实例，跨实例复用需按 ID 缓存并定义失效条件。若同一页面能切换对象或搜索条件，再加请求序号，按 ID/条件作废旧结果。写操作另做防重与服务端确认。

## 确认某端是否支持

1. 查 `packages/core/src/types.ts` 的 `Mizar` 和继承接口，再看 `packages/core/src/index.ts` 的实现及 `mz` 转发。查 `packages/core/src/capability-query.ts` 确认合法能力键。
2. 到 `packages/adapters/src/` 对照 `lynx.ts`（App）、`web.ts`（H5）、`taro.ts`（小程序）及实际委派的实现。再核对目标端权限、宿主注册、SDK 配置及失败回调。补框架能力时同时补对应契约测试，保留明确的不支持错误。
3. `mz.canIUse('login.provider.weixin')` 查的是微信登录能力，不是用户已授权。`mz.login({ provider: 'weixin' })` 返回的 code 需交给后端换取会话。H5 授权跳转要检查该端的授权入口和回调。
4. `mz.canIUse('requestPayment.alipay.app')` 不能证明商户配置正确。支付回调也不能当作到账结果，以服务端查单为准。不支持、取消、超时、拒绝授权要各自处理。

## 插件路线

先看 `plugins/app-info/src/index.ts` 的 `definePlugin`、`src/plugins.ts` 的 `applicationPlugins` 和 `src/main.ts` 的 `installPlugins`。验证安装了具体方法后再调用：

```ts
if (mz.getPluginInfo('app-info')?.methods.includes('getInfo')) {
  const info = await mz.callPlugin('app-info', 'getInfo')
  // 按插件契约使用 info
}
```

`callPlugin` 能用不表示任意插件都存在。JS 注册、`mizar.modules.json` 的模块开关、`mizar.plugins.json` 的原生接入分别核对。若改动原生部分，检查 `plugins/<name>/native/` 与 `hosts/`，重编对应宿主并真机验证，不要只重编页面。
