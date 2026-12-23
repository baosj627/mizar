# 平台与排错

在项目根目录执行。Node.js 和 pnpm 版本以 `package.json` 的 `engines`、`packageManager` 为准。新检出且依赖缺失时执行 `pnpm install --frozen-lockfile`。不要为了修环境随手改锁文件。

## 选择最小的验证路径

`node scripts/ai-context.mjs` 优先读取 `package.json` 的 `mizarDevTools.platforms`；没有选择记录时才按 `dev:*` 脚本推断候选端。候选端不代表本机配好了 SDK。按需求选行，App 示例中的 `android` 可换为 `ios` 或 `harmony`。

| 目标 | 类型检查 | 开发服务 | 页面构建 |
| --- | --- | --- | --- |
| 微信 | `pnpm typecheck --target mp-weixin` | `pnpm dev:mp-weixin` | `pnpm build:mp-weixin` |
| 支付宝 | `pnpm typecheck --target mp-alipay` | `pnpm dev:mp-alipay` | `pnpm build:mp-alipay` |
| H5 | `pnpm typecheck --target h5` | `pnpm dev:h5` | `pnpm build:h5` |
| App | `pnpm typecheck --target app --platform android` | `pnpm dev:app --platform android` | `pnpm build:app --platform android` |

- 页面改动：`pnpm check:portable`、`pnpm check:page-resources`，再做相关目标类型检查和构建。涉及公共导出时检查 `pnpm check:auto-imports`，清单确实改变才运行 `pnpm prepare:auto-imports`。
- 小程序自动化验证时设置环境变量 `MIZAR_MINI_OPEN=0`，避免弹出开发者工具。开发和构建不要同时写同一输出目录。微信导入 `dist/mp-weixin`；主包接近预算时看 `.cache/taro/wechat-package-budget.json`，区分预警和超限。
- 框架改动：先跑相关 `node --experimental-strip-types --test tests/<文件>.test.mjs`，再按影响范围跑 `pnpm check`。后者是检查和测试，不是目标产物或设备验证。
- 原生改动：`pnpm dev:app` 加平台仅启动页面服务。构建宿主前核对 `mizar.workspace.json` 的 app / explorer 身份、工具链和签名。用项目实际存在的脚本，例如 `pnpm native:android:app`。原生构建共享暂存路径，串行执行。安装、上传和发布不是默认验证动作。

## 从现象找入口

| 现象 | 优先检查 |
| --- | --- |
| 找不到页面或跳错页 | `mizar.config.ts` 中 path、source、分包和 Tab；导航的来源页面实例。 |
| 组件未知或某端空白 | `pnpm ai:context MzScroll` 等查公开组件；对比 `packages/ui/src/lynx.ts` 与 `taro.ts`，再看模板、容器高度和控制台首个错误。 |
| 仅小程序报错 | `toolchains/taro/runtime.ts`、分包引用、开发者工具实际导入目录和包体报告。`mizar.config.ts` 的 appId 是存储命名空间，不是小程序 AppID。 |
| H5 正常、App 失败 | `toolchains/lynx/entry.ts` 之后分别走 web / lynx 适配器。检查旧基座、原生注册、权限和设备日志；不要用浏览器全局变量补丁。 |
| 返回后重复请求、列表卡住 | 检查 show/hide 时序、重复订阅、已失效的异步结果与嵌套滚动。 |
| 服务连接或构建失败 | 先看第一条错误，再核对 Node、pnpm、目标参数、`pnpm doctor` 及对应工具链。只记录必要的脱敏信息。 |

验证结果分开写：源码检查、类型检查、资源构建、浏览器/开发者工具、模拟器、真机。未运行的项不要标记通过。
