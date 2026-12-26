# Rust 插件：两种实现策略

Rust 是原生宿主的可选后端，保留现有 JS 接口并按能力声明新操作。App 和 Explorer 共用选择结果。H5 及小程序不参与。

| 宿主模块 | Rust 开关 | enhancement（增强型） | replacement（替代型） |
| --- | --- | --- | --- |
| 禁用 | 任意 | 都不接入 | 都不接入 |
| 启用 | 关闭 | 系统实现 | 系统实现 |
| 启用 | 开启 | 系统实现 + Rust，桥接层负责运行时回退 | 排除指定系统实现，改用 Rust；失败不能偷偷换回原生 |

项目只在 `mizar.rust.json` 选插件和平台，不从 JSON 注入脚本、路径或模式。本仓配置在 Android、iOS、Harmony 均开启六个增强型插件；未配置的插件仍默认关闭。下面示例把文件处理限制在 Android，其余五项开三端。每个值可以是 `true`、`false` 或非空平台列表（`android`、`ios`、`harmony`）。

```json
{
  "schema": 1,
  "plugins": {
    "image-processing": true,
    "svga-processing": true,
    "file-processing": ["android"],
    "runtime-policy": true,
    "decimal-processing": true,
    "geo-processing": true
  }
}
```

| 开关 | 必需模块 | 启用后的边界 |
| --- | --- | --- |
| [image-processing](image-processing/README.md) | imageProcessing | 图片缩放、滤镜、整数裁剪、直角旋转、图片水印、原尺寸拼接和[二维码矩阵直绘](../docs/image-composition.md)；避免整幅图经 Base64 往返页面。 |
| [svga-processing](../docs/svga.md) | svga | 对常见 2.x 压缩源进行解包、预算检查和时间轴规范化；保留原视觉解码入口、平台渲染器和音频播放。 |
| [file-processing](../docs/native-tasks.md) | nativeTasks | 新增 `mz.hashManagedFile`，一次读取计算 SHA-256 和 CRC32；`mz.transformManagedFile` 支持受管文件 gzip、gunzip、分片合并。断点校验只算 SHA-256。 |
| [runtime-policy](runtime-policy/README.md) | nativeTasks | 热更新版本与增量范围校验、图片缓存过期与容量、只读连接策略、[存储 JSON 快速校验](../docs/storage.md)。无 JS 入口，不控制请求重放。 |
| [decimal-processing](../docs/decimal.md) | nativeTasks | `mz.decimal.sumAsync` 大批量精确求和；超出可表示范围使用 JS 精确计算，不自动舍入。 |
| [geo-processing](../docs/geo.md) | nativeTasks | `mz.geo.simplifyAsync` 复杂轨迹压缩；不读定位、权限、业务属性或地图服务。 |

两个计算 SDK 的同步方法及无原生库时的批量实现都使用可移植 JS。旧基座不会收到未注册的操作。可通过 `mz.canIUse('decimal.sumAsync')` 和 `mz.canIUse('geo.simplifyAsync')` 检查公共方法，返回值不表示原生加速已开启。

修改后重打基座或安装包，页面热更新无法启用原生插件。预编译、工具链和离线模式见[构建说明](image-processing/README.md)。各插件以本地 Cargo 依赖静态复用[共享核心](rust-core/README.md)，不用单独开启核心。

## 复测插件

以下入口位于 `h5-demo` 分支的完整示例源码，不在默认起步项目中。验证原生能力时使用 App 基座，浏览器预览走 JS。

在「页面与数据工具 → 任务队列 → 校验批量计算」可查看两项实际采用的后端。金额应为 1278.72，轨迹应由 512 点压为 256 点。新宿主预期两项均为 Rust；未启用时两项为 JS，结果相同。在已配置示例文件服务的开发环境中，进入「文件传输 → 下载与上传」，下载示例文件后点「压缩并校验示例文件」。再测「画布与图片 → 图片编辑 / 图片缓存」「媒体选择与预览 → 图片合成」「动画播放」「资源与应用更新」；这些页面的功能成功不等于每个输入均走了 Rust。

## 维护者接入替代型

下例为注册字段示意，不是额外启用的插件。在 `scripts/rust-plugins.mjs` 的注册表中加入条目，模块名须已纳入模块目录。

```js
'sample-codec': {
  mode: 'replacement', module: 'sampleCodec', crate: 'sample_codec',
  android: { source: 'sample_jni.c', libs: [] }, iosFlag: 'MIZAR_RUST_SAMPLE_CODEC',
  nativeSources: {
    android: ['hosts/android/app/src/main/java/org/mizar/playground/SampleNative.java'],
    ios: ['SampleNative.m'],
    harmony: ['src/main/ets/module/SampleNative.ets']
  }
}
```

- 只列可独立裁剪的原生实现文件。保留注册、权限、生命周期和公共协议。若原生算法与桥接写在同一文件，先拆开再注册。Rust 关闭时也必须能编译运行。
- Android 按项目根目录下的 Java 源路径排除；开启时加入插件 `native/android` 桥和指定 ABI 的 JNI 库。不要与模块裁剪的同名替身重叠。
- iOS 声明 Xcode Sources 阶段唯一文件名。通过 Mizar 打包命令设置 `EXCLUDED_SOURCE_FILE_NAMES`、宏和库；公共入口按 `#if MIZAR_RUST_SAMPLE_CODEC` 选择桥接。不要让原生实现在其他 target 或 Pod 中重复链接。
- HarmonyOS 先从 entry 投影中移除指定 ETS 实现，再调用本插件的 `native/harmony/project.cjs` 的 `project(root, writes)`，改写入口、准备所选 ABI 静态库并注册 N-API。参考图片插件。不得依赖已排除的文件。
- 每个 crate、iOS 宏和被替代文件必须唯一。每个插件是独立 staticlib；除共享核心外，输入放在自己的 `rust/` 内，包含锁文件和头文件。Android JNI 只包含该目录头文件及系统头。Cargo 离线编译，不在打包期间拉取第三方 crate。维护预编译时检查许可证、绝对路径和本地信息。
- 用 `node scripts/rust-plugins.mjs plan android`（也可用 ios、harmony）检查 `native`、`rust` 和 `exclude`，再分别打包开关两种状态，检查 APK、链接映射或 HAP，确认替代型的旧实现确实没有进入最终产物。应用层接口、错误语义、性能和设备行为仍需各插件自行验证。
