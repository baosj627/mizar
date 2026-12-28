# Mizar

使用 Vue 3 和 TypeScript 编写页面，支持 Android、iOS、Harmony、H5、微信小程序和支付宝小程序。框架、宿主和可运行的双页示例在同一个仓库里。

## 在线体验

**[打开 Mizar · 开阳 H5 体验版](https://baosj627.github.io/mizar/)** · [开发教程与 API 文档](https://baosj627.github.io/mizar/docs/) · [下载 Android 体验版](https://github.com/baosj627/mizar/releases/latest) · [在插件市场安装 DevTools](https://plugins.jetbrains.com/plugin/37653-mizar-devtools)

手机扫码即可体验，无需安装。点击「开始体验」查看组件示例，切到「功能」试用浏览器支持的能力。

<a href="https://baosj627.github.io/mizar/"><img src=".github/h5-qr.png" width="164" height="164" alt="手机扫码打开 Mizar H5 体验版"></a>

完整示例位于 [h5-demo 分支](https://github.com/baosj627/mizar/tree/h5-demo/src)。GitHub Actions 使用主分支的框架和示例分支的页面自动发布到 GitHub Pages。默认克隆或通过插件新建项目时，仍从精简的双页模板开始。

## 用 AI 开发

在项目根目录打开 AI 编程助手，先读 [AGENTS.md](AGENTS.md)。[Mizar 开发技能](.agents/skills/mizar-dev/SKILL.md) 按任务提供页面、接口与平台指南。支持项目技能的助手可直接用 `$mizar-dev`；其他助手可复制这段话：

> 先读 AGENTS.md，确认当前项目的平台和路由。在现有首页加一个入口，跳到带 id 的详情页，返回时不要重复加载。按已选平台检查并报告结果。

```sh
node scripts/ai-context.mjs                         # 未装依赖也能看目标平台和入口
pnpm ai:context mz.request MzScroll usePageScope   # 安装依赖后查当前版本的签名和源码位置
```

## 快速开始

使用 Node.js 22.22.3 及以上的 22.x，或 24.15.0 及以上的 24.x，配合 pnpm 11.21.0。

能力说明：[十进制计算](docs/decimal.md) · [地理计算](docs/geo.md) · [App 端 Rust 插件](plugins/rust.md)。

```sh
git clone https://github.com/baosj627/mizar.git
cd mizar
pnpm install --frozen-lockfile
pnpm dev:h5
```

修改 `src/pages/Start.vue` 开始开发。路由和应用配置在 `mizar.config.ts`，原生应用标识在 `mizar.workspace.json`。正式发布前请改为自己的应用标识，配置相应平台的开发工具和签名。

| 目标 | 本地开发 | 编译资源 |
| --- | --- | --- |
| H5 | `pnpm dev:h5` | `pnpm build:h5` |
| 微信小程序 | `pnpm dev:mp-weixin` | `pnpm build:mp-weixin` |
| 支付宝小程序 | `pnpm dev:mp-alipay` | `pnpm build:mp-alipay` |
| App | `pnpm dev:app --platform android` | `pnpm build:app --platform android` |

App 可将 `android` 换为 `ios` 或 `harmony`。页面服务与原生安装包是两步；运行或打包原生应用需要对应平台的工具链。运行 `pnpm build:release:all` 可以本地生成三端资源到 `dist/release/mizar`，不会自动发布。

## WebStorm 和 IntelliJ IDEA

在 WebStorm 或 IntelliJ IDEA 的「设置 → 插件 → Marketplace（插件市场）」中搜索 **Mizar DevTools**，确认发布者为 **Mizar**，点击「安装」，按提示重启 IDE。也可直接查看 [JetBrains Marketplace 插件页](https://plugins.jetbrains.com/plugin/37653-mizar-devtools)。

**Mizar DevTools 1.2.2** 已上架，支持 WebStorm 和 IntelliJ IDEA 2025.1–2026.3（251–263.*）。启用内置 Git 插件后，可从「新建项目 → Mizar」选择一个或多个平台，也可以给已有项目增加平台。

新版支持准备 Node.js 和 pnpm、检查依赖更新与安全公告、在独立控制台查看运行输出。打包前可核对版本号和构建号，支付宝小程序打包成功后可直接打开支付宝开发者工具。详见 [DevTools 使用教程](https://baosj627.github.io/mizar/docs/guide/devtools/)。

使用 Mizar DevTools 1.2.4 时，运行或打包失败可在「日志」查看脱敏后的构建阶段、错误原因、源码位置和退出码（以工具实际返回为准）。若输出目录被占用，请核对 PID 并停止对应任务后重试。鸿蒙构建如提供本次原生日志路径，分享日志前请自行脱敏。

## 本地配置

模板不含商业 SDK、应用密钥、签名材料或业务服务地址。请在本机单独配置，不要提交 `.mizar*.local.json`、证书或调试状态。执行 `pnpm check` 检查工作区、页面和各端类型，并运行测试。第三方许可与来源见 [宿主声明](hosts/NOTICE.md) 和各依赖的许可文件。
