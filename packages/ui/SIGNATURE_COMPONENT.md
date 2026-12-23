# 手写签名组件

`MzSignature` 捕获真实渲染器 touch / H5 mouse 事件，提交有界折线笔迹，并显式调用 `mz.renderSignature` 生成新的 owned PNG。它不做身份认证、证书签约、手写识别、上传或系统相册写入。没有预置签名字样，也不会用固定轨迹冒充用户输入。

## 公开契约

```vue
<MzSignature v-model="strokes" :width="640" :height="320"
  :surface-height="200" background="#FFFFFF" @confirm="receive" />
```

- `v-model` 为 `ImageSignatureStroke[]`（`points:[{x,y}]`、可选 `color/lineWidth`）。数组属于调用者；只在完整落笔/抬笔成功后发布新数组，组件不修改传入数组。清空发布 `[]`，撤销删除最后一整笔。外部值变化取消未完成笔迹和未领取的导出。
- `width/height` 是逻辑文档像素，默认 `640×320`，整数 `1..4096`、乘积不超过 `8_000_000`。显示区域通过真实测量等比 contain，不拉伸笔迹。`surfaceHeight` 为 CSS 像素，默认 200、显示限制 80..1024；容器宽度自适应，灰色留白不接收落笔。
- 新笔默认 `color='#1E2330'`、`lineWidth=3`；只接受 `#RRGGBB/#RRGGBBAA` 和 `0.5..64` 文档像素。每笔记录当时的颜色与宽度。传入笔未声明属性时沿用导出 API 的默认值，不被新笔颜色追溯修改。背景默认透明。
- 最多 64 笔、每笔 1024 点、合计 4096 点；不会生成无限节点。相邻实际输入距离小于 0.75 文档像素的点被合并；不增加未采集的轨迹。超限会放弃当前整笔并发出 `limit`，不会默默提交缺尾笔画。空白不能导出，单个真实落点可以导出。
- `disabled` 禁止绘制、清空、撤销和导出，但已有笔迹保持可见；不再抢占写字区的滚动手势。错误的尺寸/颜色/传入笔迹禁用输入与导出。
- `label` 同时传 H5 ARIA 与 Native accessibility label。按钮可访问且最小 44px；自由手写本身需要指针，不声称键盘、屏幕阅读器或压感笔等价输入。未实现 pressure、coalesced events、平滑曲线、pointer capture、擦除局部笔画或多指书写。

事件：`update:modelValue`、`change`、`confirm(receipt)`、`error({operation:'input'|'export'|'release',error})`、`limit`。暴露 `clear()`、`undo()`、`exportImage():Promise<boolean>`、`cancel()`、`release()`、`takeResult()`、`retryCleanup()`、`getSnapshot()`。

## 输出所有权

`confirm` 返回 `{image,take()}`。`image` 是借用快照，组件仍持有资源；只有 `take()` 成功返回 `ManagedImage` 才转移所有权。同一回执只能领取一次；编辑、释放、离页或 runtime 更换后旧回执失效。业务领取后必须自行 `mz.releaseFiles({ids:[image.id]})`。无需领取时由组件负责释放。

导出通过 `mz.createTaskQueue` 的 signal 执行，不依赖未保证存在的全局 AbortController。清空、撤销、外部模型更新、禁用和显式取消都会取消等待、拒绝迟到输出并释放组件仍拥有的图片。取消等待不假装强制停止底层编码；实际 API promise 排空之前不会启动第二次导出。资源清理失败显示 `cleanupPending`，可显式重试；不伪造已释放。

page hide 取消当前输入和导出、释放未领取结果，已完成的受控笔迹仍由调用者保留；卸载不再发布组件事件。示例 `ImageCompositionPanel` 在 hide 时额外清空其受控笔迹，并释放它领取的 PNG。runtime owner fence 由旧队列 disposed 状态判断，禁止通过稳定 `mz` 门面把旧 id 发给新 runtime；旧 adapter/core 负责 runtime 销毁后的迟到产物。

## 私有平台边界

| 渲染面 | 输入坐标与事件 | 写字区内的手势竞争 |
| --- | --- | --- |
| Taro / 微信 | view 的 `clientX/clientY` 减官方 boundingClientRect viewport 坐标；touch identifier 配对 | 真正 `<view :catch-move="true">`，另在落笔期间取得最近 `MzScroll` 私有输入锁、暂设 scroll-y=false；结束/取消恢复。不把 catchtouchmove 当作必然阻止 scroll-view 原生手势 |
| Lynx Native | touch `pageX/pageY` 减相对 LynxView 的测量矩形；不用相对实际 target 的 x/y | 非 flatten 的 view、全角 consume-slide-event；iOS 保留 simultaneous touch 事件投递 |
| Lynx H5 | `clientX/clientY` 减 web-core 实际 getBoundingClientRect；touch 和左键 mouse | 私有 CSS touch-action:none；不靠 passive BG 回调 preventDefault。区域外或禁用时正常滚动 |

每次落笔重新测量，异步期间仅缓冲有界实际输入；抬笔再测量核对同一矩形。尺寸为零、查询失败、位置变化或 scroll owner epoch 改变不会猜偏移；当前笔放弃。父 scroll owner 不存在时也有抬笔复测，覆盖通知晚到的移动。多指、不同 identifier、touchcancel、鼠标移出/丢失左键、离页取消未完成笔。测量沿用 UI 私有 query / timeout / cancel 契约，不暴露业务 DOM，也不增加纵向滚动 owner。

微信纵向滚动容器请使用已有 `MzScroll` owner：实际工具验证仅 catchtouchmove 不足以阻止父 scroll-view 纵向手势，因此签名取得该 owner 的引用计数输入锁。锁只控制 Taro 的纵向滚动开关，不改变 scroll-x、已观察到的 scrollTop 或业务门面。每个 release 幂等，测量失败、多指、结束、取消、hide、unload、unmount 与 runtime 替换均释放；旧 release 不会撤销下一代的新锁。runtime 替换通知来自单独的 runtime-owned lifetime task，不依赖轮询或全局 AbortController。嵌在非 Mizar 私有滚动容器中无法锁定该容器，不承诺同等滚动仲裁。

预览以有界 CSS capsule / dot 近似折线；每笔单独 opacity 组（Lynx `flatten=false`）内用不透明 RGB 绘制，避免同一笔的关节/末尾反复叠加 alpha；不同笔仍各自 source-over。导出由真实 Canvas/native path 光栅化。几何来自同一逻辑笔迹，但 **不是像素级预览保证**：抗锯齿与折线连接在不同渲染器可能不同，Lynx Native opacity 组的最终像素仍需各设备实测；最终 PNG 的 source-over/path 结果为准。边框放在区域外（当前 pad 无 border），不把边框算作绘制原点。

核验依据：已安装 Taro 4.3.0 的 common touch types / catch-view 模板、web-core 0.20.2 的事件序列化与 boundingClientRect 实现；官方 [Lynx TouchEvent](https://lynxjs.org/api/lynx-api/event/touch-event)、[view](https://lynxjs.org/next/api/elements/built-in/view.html)、[Taro Vue 事件说明](https://docs.taro.zone/docs/vue-overall)。这些契约不证明各原生设备的系统手势行为已验收。

## 示例与验证边界

Detail 图片能力区域新增 `ImageCompositionPanel`，仅 development 本机 fixture 按钮下载 `256×160` 四色 PNG，另一个按钮执行 `320×240` PNG 合成：白底、`(0,0,320,40)` 珊瑚顶条、`(16,56,160,120)` contain 图片、`(192,56,96,96)` 半透明蓝矩形和 6px 折线。签名区域不预填任何笔迹，需真实手写后才能导出 `640×320` 白底 PNG。两类输入/输出均本示例独立持有；不借用相邻示例资源，不上传，不调用相册写入，不触发私人图片选择器。

`tests/signature-components.test.mjs` 挂载实际 SFC（Taro 使用已安装原生标签编译 transform），测试坐标空间、快速输入缓冲、落点/线段、mouse、disabled、clear/undo、限额、父滚动与末尾测量、离页与查询取消。`signature-controller.test.mjs` 测输出领取、取消、晚结果、清理失败与 runtime fence。`image-composition-demo.test.mjs` 测独立 owned 来源、显式下载/合成、真实组件嵌套、示例 hide 清空/释放。这里的事件和图像 API 端口是测试输入/mock，并非真实设备手写证据。

Browser 实际鼠标/触摸、微信工具和 Android/iOS/Harmony 真机书写、滚动竞争、系统中断、长笔迹性能、实际导出像素，应分别记录。编译、mounted tests 或固定合成 fixture 都不能代替真实手写验收。
