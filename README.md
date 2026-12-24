# Mizar

这是 [Mizar H5 体验版](https://baosj627.github.io/mizar/) 的完整示例分支。查看 [开发教程与 API 文档](https://baosj627.github.io/mizar/docs/)，或从 [主分支](https://github.com/baosj627/mizar) 的精简模板开始开发。

## 快速开始

使用 Node.js 22.18 至 24.x、pnpm 11.21.0。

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

1.2.1 支持 2025.1–2026.3（251–263.*）。启用内置 Git 插件后，可从「新建项目 → Mizar」选择一个或多个平台，也可以在已有项目中增加平台。详见 [DevTools 使用教程](https://baosj627.github.io/mizar/docs/guide/devtools/)。

## 本地配置

模板不含商业 SDK、应用密钥、签名材料或业务服务地址。请在本机单独配置，不要提交 `.mizar*.local.json`、证书或调试状态。执行 `pnpm check` 检查工作区、页面和各端类型，并运行测试。第三方许可与来源见 [宿主声明](hosts/NOTICE.md) 和各依赖的许可文件。
