# Mizar 项目开发约定

这是 Vue 3 + TypeScript 跨端项目。根目录就是应用，不另建示例工程。先运行 `node scripts/ai-context.mjs` 查看本项目目标；再读 [Mizar 开发技能](.agents/skills/mizar-dev/SKILL.md) 中对应任务的指南。无需安装 AI 插件。

- 改页面先看 `mizar.config.ts` 的 `pages`，源码在 `src/pages/`。保留现有路由、分包、入口和项目自己的封装。
- 业务使用 `Mz*` 组件、`@tap`、`mz.*` 和 Mizar 生命周期。不要直接套用 DOM、uni-app、原生 SDK 或 Taro 的写法。平台差异放在适配器、组件或插件内。
- 安装依赖后用 `pnpm ai:context mz.request MzScroll` 查本版本的签名和实现入口。未找到先查源码；能编译不等于目标端支持。
- 先做最小修改，再运行相关检查和目标构建。说明改了什么、已验证哪些端、哪些仍需真机。不要把 H5 结果当成 App 验收。
- 不输出或提交本地配置、登录凭据、证书、签名密码和调试地址。保留第三方许可。未经明确要求不要发布、推送、覆盖安装或操作用户账号。
