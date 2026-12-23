# 页面与导航

## 新增一个带参数的详情页

1. 先查 `mizar.config.ts` 中的 `pages`，确认 `name`、`path` 和源码文件名都不重复。新文件放在 `src/pages/Item.vue`，在原 `pages` 数组中追加（不替换入口）：

```ts
{ name: 'item', path: '/pages/item', source: 'Item.vue', title: '详情' },
```

2. 在来源页面的 `<script setup lang="ts">` 中绑定页面实例，模板里先加 `<MzButton @tap="openItem('A 1')">进入详情</MzButton>`。接上列表后将测试值换成真实 ID，例如 `openItem(String(item.id))`。不要把对象、令牌等拼到 URL 里。

```ts
const nav = usePageNavigation()
function openItem(id: string) {
  return nav.navigateTo({ url: '/pages/item?id=' + encodeURIComponent(id) })
}
```

3. 目标页最小示例（复用现有导航栏时不要多放返回键）：

```vue
<script setup lang="ts">
const itemId = ref('')
const nav = usePageNavigation()
onLoad(query => { itemId.value = query.id ?? '' })
</script>

<template>
  <MzPage>
    <MzView class="body">
      <MzText>{{ itemId ? '编号：' + itemId : '缺少编号' }}</MzText>
      <MzButton variant="outline" @tap="nav.navigateBack(1)">返回</MzButton>
    </MzView>
  </MzPage>
</template>

<style scoped>
.body { flex: 1; display: flex; flex-direction: column; padding: 32rpx; }
</style>
```

4. 普通页面用 `nav.navigateTo`，已有 Tab 用 `nav.switchTab({ url })`。使用底层 `mz.navigateTo` 时在 setup 取 `const page = usePageContext()`，调用传 `sourceKey: page.key`。不要把点击事件对象误传成返回层数。
5. 微信分包按现有 `wechat.subPackages` 组织，业务跳转仍使用注册的逻辑路径。移动或删除页面时检查分包、`runtimePackage`、Tab 和所有跳转引用。不要直接改生成的 `app.json`。

## 页面可见性与状态

- 在 setup 中先初始化状态，再注册 `onLoad` 读取入栈参数，最后注册依赖这些参数的 `onShow`。已经发生的事件可能在注册时同步回放（见 `packages/vue/src/page-context-core.ts`）。`onReady` 处理页面就绪工作。不要同时在 mounted、load、show 启动同一请求。
- 仅展示静态数据时不用请求。需要可取消的读取时，按[能力指南](capabilities.md)在可见时发起，区分首次、进行中、成功、空态和可重试失败。详情返回只刷新已改变的数据。
- `usePageScope` 在 setup 创建，定时器用它的 `setTimeout` / `setInterval`，订阅清理交给 `scope.own(unsubscribe)`。`onHide` 暂停仅可见时的工作，`onUnload` 释放剩余资源。不要用忽略标记掩盖泄漏。
- 页内临时状态优先用 `ref`。跨页共享先复用现有 store，需要新建时从 `@mizar/pinia` 显式导入 `defineStore`、`storeToRefs`。应用入口已安装 Pinia；组件外显式传 `useMyStore(applicationPinia)`，不要每个页面重新创建实例。Pinia 默认不持久化。

## 迁移与布局

- `src/` 常用值和组件由编译器注入；类型和业务模块仍显式导入。自动导入清单见 `toolchains/auto-import/catalog.mjs`，不要手改 `types/auto-imports.d.ts`。
- HTML 或小程序 view/text/button 换成 `MzView`、`MzText`、`MzButton`；事件用 `@tap`。输入、图片、列表先查组件 props 与事件，不能把 DOM 事件结构照搬过来。
- 用 `MzPage`、Flex 和 rpx。先核对页面已处理的安全区，再决定是否加间距。长内容只设一个纵向滚动所有者：普通内容用 `MzScroll` 并给父链确定可用高度（例如 `flex: 1; min-height: 0`）；已滚动的列表外不再套滚动容器。弹层和固定工具栏放在滚动子树外。
- 验证带参进入、无参数、快速返回再进、后台切回、长内容和空数据；涉及手势时要在目标端实际拖动。
