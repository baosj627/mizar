# 地理计算 · mz.geo

`mz.geo` 只计算传入的点，不启动传感器、地图页面或网络请求。真实定位和选点仍由 定位及地图 接口负责。它可以在应用启动前调用；是否允许签到、核销等操作仍应由服务端校验。

## 使用

```ts
import { mz, type GeoPoint } from '@mizar/core'

const center: GeoPoint = { latitude: 31.23, longitude: 121.47, coordinateSystem: 'wgs84' }
const stores = [
  { ...center, name: '一店', latitude: 31.231 },
  { ...center, name: '二店', latitude: 31.25 }
]
const matches = mz.geo.nearby(center, stores, 500)
const closest = matches[0]?.point.name // 一店
const metres = mz.geo.distance(center, stores[0])
const within = mz.geo.inCircle(stores[0], center, 500)
const selected = mz.geo.convert(stores[0], 'gcj02')
const track = await mz.geo.simplifyAsync([center, ...stores], 5)
```

- 每个点必须有 `latitude`（−90 到 90）、`longitude`（−180 到 180）和 `coordinateSystem`（`wgs84`、`gcj02` 或 `bd09`）。经纬度单位是度。除转换外，同一次计算不能混用坐标系。无效输入抛出 `MizarError('INVALID_ARGUMENT')`。
- 地理计算不会替业务层四舍五入或将零坐标当作缺失值。距离以米计，采用半径 6378137 米的球面近似；它不是驾车里程或测绘结果。非 WGS84 点需要更准确的尺度时，先转换为 WGS84，并考虑转换与实际定位误差。

## 方法与边界

| 方法 | 返回值及约定 |
|---|---|
| `distance(a, b)` | 球面距离（米），不舍入。 |
| `bearing(a, b)` | 从正北顺时针量起的初始方位角，范围 [0, 360)。重合或对跖点没有唯一方向，不用作定向依据。 |
| `convert(point, target)` | 新坐标对象，只含经纬度和目标坐标系。GCJ-02 反算保留六次迭代，WGS84 与 BD-09 间经过 GCJ-02，均为近似转换。WGS84 正算在既有国内矩形判断范围外原值返回；没有扩大地图宿主允许的输入类型。 |
| `inCircle(point, center, radius)` | 在圆内或圆周上为 true。 |
| `inPolygon(point, ring)` | 经纬度平面射线法，边界算在内。 |
| `area(ring)` | 无符号球面近似面积（平方米）。围栏和面积接受至少 3 个点构成的简单单环，可省闭合点；不支持孔洞、自相交环及跨度 ≥180° 的经度范围。调用方应保证是简单环。 |
| `bounds(points)` | 至少 1 点；返回 `south/north/west/east/coordinateSystem/crossesAntimeridian`。跨越日界线时 `west > east`。 |
| `nearby(center, points, radius, limit?)` | 返回范围内原始点、原始下标及距离组成的 `{point,index,distance}[]`，先按距离、同距按原顺序。不会改动输入。 |
| `cluster(points, radius)` | 半径至少 0.001 米。球面三维网格查相邻格，按最近固定锚点聚合，等距选最早的组。锚点是每组首个点，结果 `{anchor,points}[]` 与输入顺序相关，不做传递合并。 |
| `simplify(points, tolerance)` / `await simplifyAsync(points, tolerance)` | Ramer–Douglas–Peucker 折线压缩，容差单位米，保留首尾和原始记录。以首点纬度为基准投影到局部平面，最多毫米精度，适用于局部轨迹而非长程跨纬度或极区路径。单段至多 8192 点，超过抛出 `RESOURCE_EXHAUSTED`；可将长轨迹按相邻段共享端点拆分。 |

## 按需加速

可给 `mz.geo.simplifyAsync(points, tolerance, { onBackend: backend => { /* native 或 js */ } })` 传可选观测回调。成功时仅通知一次最终结果来自有效原生回执（`native`）还是本地计算（`js`），不发坐标。同步的测距、坐标转换等不走这条桥。

同步方法与普通短轨迹走 JS。Android、iOS、Harmony 可在 `mizar.rust.json` 开启 `plugins.geo-processing`，并保持 `nativeTasks` 已开启，重新构建宿主。仅 `simplifyAsync` 的 256～4096 点轨迹、实际分段扫描量超过点数的 64 倍且量化输入在支持范围内时，才会尝试将计算交给 Rust。平滑轨迹通常无需跨桥。原生只接收量化的相对坐标与容差，不传业务字段。

旧基座、H5、小程序、未开启插件、模块拒绝或无效回执都使用同一 JS 算法，延续已计算的分段栈。调用期间请勿原地改写点对象。压缩耗时受轨迹形状、桥接和设备影响；不要把内核耗时等同于端到端耗时。

复测：`node --experimental-strip-types --test tests/geo-sdk.test.mjs tests/calculation-sdk.test.mjs`。
