# lynx-uview

适用于 [Lynx](https://lynxjs.org/)(Vue Lynx / Vue 3)的 UI 组件库,1:1 复刻 [uView Pro](https://uviewpro.cn/) 的 API 与视觉。

- 移植自 [uView Pro](https://github.com/anyup/uView-Pro) 0.6.15(MIT License),保留其组件命名(`u-*`)、props、事件与主题体系。
- 尺寸单位:源码统一写 **rpx**(750 设计稿宽),与微信小程序 / uni-app 习惯一致。构建期由 `postcss.config.mjs` 统一转为 `vw`(Lynx 原生与 Web 平台双端一致);JS 侧动态尺寸经 `$u.addUnit()` 处理。
- 主题:`src/uview/theme.css` 全套 CSS 变量(`--u-type-primary` 等),与 uView 同值。
- 图标:uView 全套 216 个 iconfont 图标(`src/uview/icons.ts` unicode 映射 + base64 **TTF**),`<UIcon name="..." />` 使用。
- 进度:**全量完成**——99 个组件目录(与 uview-pro 0.6.15 逐目录对齐,零缺失),80 个演示页,分组与顺序对齐官方文档。

## 开发

```bash
pnpm install
pnpm dev
```

- Web 预览(带图标字体注入的包装页):<http://localhost:3001/preview>
- 原生预览:LynxExplorer 扫终端二维码。

## 结构

```
src/
├── uview/                 # 组件库本体
│   ├── components/u-*/    # 组件(u-xxx.vue + types.ts)
│   ├── libs/              # $u 工具(addUnit/toStyle/config)
│   ├── theme.css          # 主题 CSS 变量
│   ├── iconfont.css       # 图标字体 @font-face
│   ├── icons.ts           # 图标名 -> unicode 映射
│   └── index.ts           # 入口($u、组件导出)
├── demos/                 # 各组件演示页
├── components/            # 演示壳组件(导航栏等)
└── App.vue                # 演示 App(组件列表 + 演示页)
```

## Lynx 适配要点(与 uni-app 版 uView 的差异)

- 模板中组件必须用 PascalCase(`<UIcon />`),kebab-case 会被当作 Lynx 原生元素。
- **组件根节点的 `<style scoped>` 规则不生效**:根元素挂的是父作用域的 `l-css-id`,自身 scoped 的根类选择器永远匹配不到。根节点的布局/配色一律放进 `rootStyle` computed 内联(`$u.toStyle([base, ..., props.customStyle])`),类名保留供使用方在父作用域覆盖。
- scoped 里的 `@keyframes` 名编译后会加 hash,内联 `animation` 按原名引用解析不到 —— 被内联样式引用的动画统一定义在全局 `theme.css`。
- `<text>` 不继承父 `<view>` 的 `color` / `font-size`,文字样式直接写在 text 上;`line-height: 1` 会竖切中文字形,勿用。
- 图标不走 `:before` 伪元素(Lynx 不支持),由 `icons.ts` 映射直接渲染 unicode 字符。
- **图标字体必须是 TTF,不能用 WOFF2**:Lynx 原生 Android 端只支持 TTF / OTF / TTC(iOS 才支持 WOFF/WOFF2),用上游的 woff2 会导致 Android 真机整套图标不渲染。`iconfont.css` 已由上游 woff2 本地解压为 TTF 内联(216 个码位无损)。另,Lynx 的 `@font-face` 不支持 `font-style` / `font-weight` / `font-display`,已去掉。
- `hover-class`、`open-type`、本地存储等 uni 专属能力保留 prop 但不生效(见各组件注释)。开关的 `vibrateShort` 默认跟随 Mizar 的 UI 轻触设置，传 false 可单独关闭。
- Web 预览端 `@font-face` 在 shadow DOM 不注册,`/preview` 包装页负责把字体提升到 document(见 `lynx.config.ts`)。
- Lynx 无 `createSelectorQuery`,需要元素尺寸的组件(如 `u-slider`)走 `ref.invoke({ method: 'boundingClientRect' })`,并提供 `track-width` 之类的兜底 prop。
- 不要用 `Math.random()`:Lynx 主线程/背景线程会各求值一次,两侧结果不一致会导致渲染与逻辑对不上(如 `u-keyboard` 的乱序键位改用 `random-seed` + 确定性洗牌)。

## 平台能力缺口与降级清单

以下组件在 uView 原版依赖 uni-app 独有能力,Lynx 无等价 API。**能实现的部分已完整实现,不能实现的一律做成"由使用方注入"的钩子**(prop / 事件 / 插槽),并在组件文件头注释、`types.ts`、演示页三处标注。

| 组件 | uni 原版依赖 | 本移植版 |
| --- | --- | --- |
| `u-picker` / `u-select` / `u-calendar` / `u-city-select` | `<picker-view>` 原生惯性滚动+吸附 | 每列一个 `scroll-view` + JS 吸附;**每行可直接点选**为主通路 |
| `u-circle-progress` | `<canvas>` + `ctx.arc()` | 纯 CSS 双半圆遮罩绘制圆环 |
| `u-avatar-cropper` | canvas 像素裁剪 + 相册 + 页面栈 | 仅裁剪框 UI 与参数回调,**实际导出必须由宿主提供 `export-handler`** |
| `u-upload` | `uni.chooseImage` / `uploadFile` | 完整 UI 与状态机,选图/上传经 `choose-handler` / `upload-handler` 注入 |
| `u-lazy-load` | `IntersectionObserver` | 受控:由外层 `scroll-view` 的 `@scroll` 注入 `scroll-top` |
| `u-no-network` | `uni.getNetworkType` / 网络状态监听 | 受控:`is-connected` 由使用方注入 |
| `u-index-list` | 页面滚动 + `uni.pageScrollTo` | 组件自带 `scroll-view` 承载列表,索引点击滚到锚点 |
| `u-waterfall` | 节点查询比较左右列高 | 优先 `boundingClientRect`,失败回退奇偶交替分配 |
| `u-safe-bottom` / 各组件 `safe-area-inset-bottom` | iOS 安全区 | 无安全区 API,退化为 0,可用 `height` prop 指定 |
| `u-root-portal` | `<teleport>` / 小程序 `root-portal` / renderjs | Lynx 三者皆无,退化为原地渲染 + 建议改用 fixed 定位 |
| `u-transition` | 14 个 `@keyframes` 动画类 | 改用 `transition` + transform/opacity |
| `u-tabs-swiper` | 使用方自写 uni `<swiper>` 回调链 | 内容区改为组件内置,`@transition` 的 dx 联动不可等价 |
| 各组件文案 | `useLocale()` i18n | 无 i18n 层,内置 zh-CN 等值常量,可经 prop 覆盖 |
