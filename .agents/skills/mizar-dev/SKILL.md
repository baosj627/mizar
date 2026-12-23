---
name: mizar-dev
description: 在 Mizar（开阳）Vue 3 + TypeScript 项目中新增或迁移页面、配置路由和分包、使用 mz API 与 Mz 组件、接入插件、排查跨端问题或构建验证。适用于含 mizar.config.ts 的应用或框架本身，覆盖 Android、iOS、Harmony、H5、微信与支付宝小程序。不用于普通 Vue 或未迁入 Mizar 的 uni-app 工程。
---

# Mizar 跨端开发

## 先拿到本项目的事实

1. 在含 `mizar.config.ts` 的根目录读 `AGENTS.md`，执行 `node scripts/ai-context.mjs`，不需要先装依赖。按用户指定的端和项目实际选择工作；未启用的端先说明差异，不要自行改平台范围。
2. 在 `mizar.config.ts` 查目标路由和 `source`，读一个同类页面及其调用的业务模块。不要假定首页文件名、后端地址或服务返回格式。
3. 安装依赖后，用 `pnpm ai:context mz.navigateTo onLoad MzScroll` 一次查多个名字。结果来自当前工作区的类型和自动导入表。查不到时先看包的公开导出与调用处，不要猜方法名、从私有路径导入或硬转 `any`。

## 只读与任务相关的指南

- 新页面、列表详情、生命周期、迁移或布局异常 → [页面和导航](references/pages.md)。
- 联网、登录、支付、权限、扩展 API 或插件 → [能力与插件](references/capabilities.md)。
- 平台选择、构建、某端异常或验证 → [平台与排错](references/targets.md)。

优先复用业务层和公开接口。若问题只出在一个端，先定位分歧发生在哪一层，再决定是否改框架。不要修改生成物来修复源文件。

## 交付

对实际改到的路径做检查。页面至少看 `pnpm check:portable`、`pnpm check:page-resources` 和目标端类型检查，涉及打包、分包或宿主时还要验证对应产物。反馈具体命令、结果、未覆盖范围和可重复的操作步骤。缺少工具或账号就标注阻塞，不能模拟成功。
