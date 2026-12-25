# 高精度十进制计算 · mz.decimal

金额、积分等数值建议从接口到运算全程使用十进制字符串，避免先转为浮点数而丢失精度。SDK 可在应用初始化前调用，不访问网络，也不决定真实结算金额。优惠资格、下单金额和支付结果以服务端为准。

## 使用

```ts
import { mz } from '@mizar/core'

const d = mz.decimal
d.add('0.1', '0.2')                     // '0.3'
const total = d.multiply('19.99', '3')   // '59.97'
const fee = d.percent(total, '2.5')      // '1.49925'（费率 2.5%）
d.toFixed(fee, 2, 'down')                // '1.49'（向零截断，保留两位）
d.toUnits(total)                         // '5997'（分）
d.fromUnits('1', 6)                      // '0.000001'
d.divide('1', '3', 8, 'half-even')       // '0.33333333'
d.allocate('1', [1, 1, 1])               // ['0.34', '0.33', '0.33']
await d.sumAsync(Array(1000).fill('0.1')) // '100'
```

先逐项舍入再合计，与先合计再舍入可能相差一分。例如两笔 `'0.005'` 分别四舍五入到分后共两分，合并舍入只有一分。接入时需按原订单规则选择舍入时点，展示用的补零不改变计算精度。

## 方法与输入

- `DecimalInput` 为 `string | number`。字符串允许正负号、首尾空白、`.5` 和 `1.`，最多 1024 位数字，不接受指数、千分符、单位或空字符串。数字必须有限，整数必须在安全范围内；传入的浮点数按 JS 自身的十进制表示计算，无法恢复传入前已丢失的位数。
- 除 `compare`、`allocate`、`sumAsync` 外均同步返回字符串。默认去掉多余前导零和小数末尾的零，零不带负号。`scale` 表示小数位数，范围 0～1024，默认 2；`mode` 默认 `'half-up'`。
- 非法参数、除数为零、单位数不是整数、无效权重等抛出 `MizarError`，错误码为 `INVALID_ARGUMENT`；异步方法返回拒绝的 Promise。不要把输入错误视为零元。

| 方法 | 说明 |
|---|---|
| `normalize(n)` | 规范化字符串，如 `'+001.200'` 变为 `'1.2'`。 |
| `add(a,b)`、`subtract(a,b)`、`multiply(a,b)`、`percent(a,rate)` | 分别做加、减、乘、乘以百分数（`a × rate / 100`），不提前舍入。 |
| `compare(a,b)` | 小于、等于、大于分别返回数字 −1、0、1。 |
| `divide(a,b,scale?,mode?)` | 按完整余数舍入商。 |
| `round(n,scale?,mode?)`、`toFixed(n,scale?,mode?)` | 前者去掉无意义的小数尾零，后者保留指定位数。 |
| `toUnits(n,scale?,mode?)`、`fromUnits(n,scale?)` | 先放大 10 的 scale 次方再取整，或从整数最小单位还原。 |
| `allocate(amount,weights,scale?,mode?)` | 总额舍入一次，按最大余数法分配最小单位，同余数按输入顺序优先。返回等长、固定小数位的字符串数组，支持负总额。权重 1～4096 项，非负且至少一项为正；计算规模过大时抛出 `RESOURCE_EXHAUSTED`。 |
| `sum(values)`、`await sumAsync(values)` | 数组精确求和，不逐项舍入，空数组返回 `'0'`。 |

## 舍入模式

`half-up`、`half-even`、`half-ceil` 都取最接近值，正好一半时分别取远离零的一侧、末位为偶数的一侧、较大的一侧。例如 `-1.025` 保留两位，分别得到 `-1.03`、`-1.02`、`-1.02`。其余四种直接指定方向：`down` 向零，`up` 远离零，`floor` 向负无穷，`ceil` 向正无穷。

## 批量加速

可用 `await mz.decimal.sumAsync(values, { onBackend: backend => { /* native 或 js */ } })` 判断本次实际采用的结果来源。有效原生回执报告 `native`，不符合条件、原生异常或回执不合法而改用本地结果时报告 `js`。回调可选；成功时只通知一次，不返回明细，不改变计算结果。

同步方法始终在 JS 内计算。Android、iOS、Harmony 在 `mizar.rust.json` 开启 `plugins.decimal-processing`、保留 `nativeTasks` 并重新构建宿主后，可通过 `sumAsync` 使用 Rust 批量求和。仅 64～4096 项、规范化数字以逗号连接后不超过 131072 字节的输入才尝试一次跨桥，不传订单等业务对象。

小批量、旧基座、H5、小程序、禁用插件、原生整数范围溢出或回执格式无效时，由 JS 按相同规则求和，不降低精度。调用后修改原数组不会改变回退结果。性能对比应包含数据转换、跨桥和回执的时间。

复测：`node --experimental-strip-types --test tests/decimal-sdk.test.mjs tests/calculation-sdk.test.mjs`。
