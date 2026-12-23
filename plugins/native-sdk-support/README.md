# 原生插件的宿主支持

这里提供构建期配置读取和各平台的宿主、权限与生命周期辅助代码，不是业务页面 API。

`build/config.cjs` 中的 `choices(root, platform)` 读取项目的 `mizar.plugins.json`。文件不存在时返回空配置。例如：

```json
{
  "schema": 1,
  "plugins": { "example": { "enabled": true, "platforms": ["android", "ios"] } }
}
```

- `platforms` 可以省略，也可包含 `android`、`ios`、`harmony` 中的一个或多个平台。
- 开关不自动安装或注册插件，也不改变 `mizar.modules.json` 的基础能力裁剪。
- `local(root, name)` 仅供受信任的构建过程读取项目配置。不要将本地私有配置或读取结果提交到仓库或打入页面包。
