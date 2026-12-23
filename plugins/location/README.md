# 系统定位扩展

注册 `@mizar/plugin-location/plugin` 导出的 `locationPlugin` 后：

```ts
const state = await mz.callPlugin('location', 'getState');
// 附近商家等允许短时缓存的场景显式启用；签到、核验仍调用 mz.getLocation。
const cached = await mz.callPlugin('location', 'getLastKnownLocation', {
  maxAge: 120000,
  maxAccuracy: 2000,
});
const address = await mz.callPlugin('location', 'reverseGeocode', {
  latitude: 31.2,
  longitude: 121.5,
});
```

- `getState` 返回 `{ available, enabled }`。Android、iOS、Harmony 使用系统定位开关；微信使用系统设置；浏览器无法读取系统 GPS 开关，`enabled` 为 `null`，不会伪报已开启。
- `getLastKnownLocation` 只读取 Android、iOS、Harmony 已有的系统位置缓存，不启动采样、不弹出权限请求、不创建后台任务。必须已授权并且位于前台；没有缓存、时间不可靠、过期或精度不足时返回 `null`，有效时返回 WGS84 `LocationInfo`，保留真实采样时间。`maxAge` 为必填整数 `1..300000` 毫秒，`maxAccuracy` 为必填有限正数且不超过 `10000` 米。系统定位关闭、权限被拒或平台不可用仍返回明确错误。
- 缓存查询不会改变 `mz.getLocation` / `mz.watchLocation` 的实时定位语义。业务必须主动选择允许的缓存年龄与精度，不能在签到、考勤或其他要求实时坐标的流程中隐式复用缓存。
- `reverseGeocode` 接受 WGS84 坐标，返回 `province`、`city`、`district`、`formattedAddress`。App 使用系统地理编码服务，可能需要网络；字段取决于系统实际返回，不补造地址。
- `resolveCity` 仅用于 App 前台已授权的城市识别，接受相同坐标和可选 `requestId`，返回 `{ province, city, source }`，来源为 `provider`、`system` 或 `cache`。默认仅使用系统服务，不影响 `reverseGeocode`。需要配置主服务时，用 `createLocationPlugin({ cityProvider })` 替换默认插件，回调 `async ({ latitude, longitude, signal }, api) => ({ province, city })` 由应用提供，负责坐标精度、凭据、传输策略及响应校验，并把 signal 传给请求。框架不提供第三方地址或密钥。
- 主服务未配置、失败或返回无效城市时立即启用系统解析，主服务尚未返回时等 1.5 秒再并行启用。先返回有效城市者生效，整次解析限时 6 秒。取消、失去前台或无权限时终止，不补发。
- 仅同时传入非空 `cacheScope`（不超过 512 字符的非敏感会话分区）和 `accuracy`（米，0 < 值 ≤ 200）时才可缓存。插件实例只保留最近一次合格结果及原点，100 米内可复用，命中不续期，2 分钟后或插件释放时清除。结果不含坐标，不能替代实际取点。
- 页面需要主动取消时，调用 `reverseGeocode` 可同时传入唯一 `requestId`（1～128 位字母、数字或 `_.:-`）。离页或替换任务时调用 `cancelReverseGeocode({ requestId })`，返回 `{ cancelled }`；只取消本插件实例拥有的对应任务，不接受原生桥接内部标识，重复取消返回 `false`。取消后不会交付迟到地址。
- 系统地理编码限制在前台运行，每个运行时最多 4 个请求，原生约 14 秒超时。取消、后台切换、运行时释放使原请求失效。无法物理取消的平台保留原生任务占位直到实际完成。
- H5 / 微信小程序不提供系统位置缓存和系统逆地理编码，调用会返回 `UNSUPPORTED`；应用可另接具备合法凭据的地图服务。
- 原生扩展修改后需重建基座。源码和构建检查不等于定位服务的真机验收。
