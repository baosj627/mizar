# 原生图片处理与可选 Rust 插件

App 和 Explorer 共用 `mz.compressImage` 缩放、`mz.cropImage` 裁剪、`mz.composeImage` 图片图层与图片编辑器滤镜后端。页面无需引入 Rust、注册 JS 插件或改接口。编解码仍由系统负责。H5、微信和支付宝小程序继续用原有实现，不编译 Rust 或 WASM。

编辑器沿用 `await editor.filter({ name: 'sepia' })`。支持 grayscale、invert、sepia，以及带 `amount: -1..1` 的 brightness、contrast。原生端按方向解码并规范为非预乘 sRGB RGBA8，交给 Rust 原位处理后导出新的受管 PNG。像素上限仍为 524288（2 MiB），保留历史、撤销、超时及文件归属检查。只有不支持该操作时才走原来的 JS 像素流程；取消、超时和输出异常不重做。

## 启用、关闭与复测

1. 本仓三端均已开启。若将六个插件全部设为 `false` 或删除 `mizar.rust.json`，常规开发、打包和 Node 测试均不需要安装 Rust。关闭 `mizar.modules.json` 的 `imageProcessing` 也会排除该插件。
2. 图片插件是**增强型**：打开后保留系统实现和 Rust 缩放，运行时按格式、尺寸和可用性选择，不会把所有图片强制走 Rust。打包电脑不需要手动安装 Rust，也无需提前执行 `setup`。
3. 若只调整图片开关，请保留其他插件的配置。以下示例仅展示图片项：

```json
{ "schema": 1, "plugins": { "image-processing": true } }
```

这个例子打开三端。只开 Android 和 iOS 时改用 `["android", "ios"]`。平台列表接受 `android`、`ios`、`harmony`；全开用 `true`，全关用 `false`。下列命令按需要选择，`enabled` 若不传平台表示是否至少有一端开启。环境变量覆盖配置时针对全部平台。

```sh
# 只读查看本次选择；plan 中 native/rust 分别表示是否保留原生实现和引入 Rust。
node scripts/rust-plugins.mjs plan android
node scripts/rust-plugins.mjs enabled image-processing
node scripts/rust-plugins.mjs enabled image-processing harmony
pnpm native:android:app
pnpm native:ios:app
pnpm native:harmony:app
```

从源码构建 Android 图片插件时优先使用显式的 `MIZAR_ANDROID_NDK`、`ANDROID_NDK_HOME` 或 `ANDROID_NDK_ROOT`，否则查项目已有 NDK 缓存和本机 SDK。使用 r28 以上以兼顾旧系统加载和 16 KiB 对齐。Android Studio/Gradle 和 DevEco 原生投影自动接入；iOS 请走 Mizar 的原生构建命令，直接打开 Xcode 默认不链接 Rust。手动 Xcode 调试需先执行 `node scripts/rust-plugins.mjs build ios`，再给构建传入 `MIZAR_RUST_IMAGE=YES`。

切换开关或修改原生代码后，需重打并安装对应基座或安装包，页面热更新无法替换原生库。构建回执 `build-info.json` 的 `rustPlugins` 记录启用列表。临时对照可用环境变量 `MIZAR_RUST_PLUGINS=image-processing` 或 `MIZAR_RUST_PLUGINS=none` 覆盖项目开关；测试完取消覆盖。不要提交工具链、签名、临时二进制或 `.cache`。仅随插件维护经过核验的 `prebuilt` 目录。

## 打包电脑与维护者

- 打包优先使用本插件 `prebuilt/<平台>/<ABI 或 SDK>` 下的压缩库及清单。Android 四 ABI、iOS 真机与通用模拟器、鸿蒙 arm64-v8a 和 x86_64 共 8 份。根据源码、Cargo.lock、JNI、目标架构、构建规则和工具链版本选择，校验压缩与解压后的 SHA-256 后使用。只将选中的库暂存到 `.cache/mizar-rust`，不会把整个目录打进应用。清单与库应从同一受信任的仓库版本取得；校验不是发布者签名。
- 缺少预编译或输入变更时，仅对未命中的目标在项目 `.cache/mizar-rust/toolchain` 自动准备固定版本的 rustup 和 Rust，首次需要 curl、访问 static.rust-lang.org 及所在平台 SDK；不改系统 PATH、全局默认版本或 shell 配置。macOS、Windows、Linux 的 x64/arm64 有安装器校验值，具体交叉编译仍受宿主 SDK 限制。此插件不依赖第三方 crate，Cargo 使用 `--locked --offline`。预编译损坏则停止，不回退使用旧文件。
- `MIZAR_RUST_OFFLINE=1` 禁止下载 Rust，允许复用项目工具链；`MIZAR_RUST_PREBUILT_ONLY=1` 要求常规构建只能使用匹配的预编译。均不控制 Gradle、CocoaPods 或 OHPM 联网。
- 下面仅供维护者：`setup` 可提前缓存工具链；`prebuild` 忽略用户开关，从源码生成对应平台的分发文件；日常 `build` 不修改分发文件。更新 Rust 版本、链接参数、架构或源码后，重新生成受影响的库并一起提交清单。编译参数变化需同步更新 `scripts/rust-prebuilt.mjs` 的 recipe。

```sh
node scripts/rust-plugins.mjs setup android --abi arm64-v8a
node scripts/rust-plugins.mjs prebuild android
node scripts/rust-plugins.mjs prebuild ios
node scripts/rust-plugins.mjs prebuild harmony
```

## 处理范围

```ts
const result = await mz.compressImage({
  fileId: input.id, maxWidth: 1280, maxHeight: 1280, quality: 80, format: 'jpeg'
})
```

- 使用当前应用持有的图片文件，按原约定管理输出文件生命周期。没有跨 JS 桥传像素、路径或指针。任务、超时、取消、文件配额、EXIF 校验和 JPEG 质量仍由原生宿主管理。
- 缩放路径只处理普通正向 JPEG → JPEG 缩小，使用像素中心对齐的双线性插值，与系统滤镜不保证逐像素一致。压缩不一定更快，建议按目标机型实测后选用。
- 裁剪处理无缩放、正向、已解码的整数矩形，整行复制保留透明像素；带透明度转白底 JPEG 仍走系统。鸿蒙保留原生区域解码处理小选区（小于原图一半面积）或超过 8,388,608 像素的原图。
- 编辑器的 `rotate`、`compose` 继续用现有图层协议。同尺寸、完全在画布内的图片图层支持整数平移和 90°/180°/270° 旋转；按图层顺序混合预乘 sRGB RGBA8 和全局透明度（四舍五入至 8 位），可叠加 PNG 图片水印或多图拼接。ARM64 对常规无旋转透明图层每批并行混合 16 个像素，尾部按同一公式逐像素处理。浮点角度、缩放、裁边、复杂矩阵、文字水印、路径等仍由系统绘制。
- Android 与鸿蒙在工作线程锁定私有位图，不另建合成画布；iOS 用有上限的临时缓冲转换到画布的预乘格式，单个输入不超过 32 MiB。未命中时不写入画布；已写入后如解锁状态不明则结束任务，避免半透明图层重复叠加。
- ARM64 使用 NEON 加速宽高同时满足 3:2、4:3、2:1 的缩放。边缘余数和其他比例仍有通用实现；所有路径保留逐轴定点舍入和行跨度检查。
- Android 先按原计划采样。普通 JPEG 采样正好达到目标时直接编码；需要缩放时，仅对能命中向量内核的 ARM64 图片走 Rust，其他情况走 Canvas。
- iOS 延迟解码，将匹配输出色彩空间的 RGBX 像素读入有上限的临时缓冲，用完立即解除映射。大图在采样后仍有至少 25% 线性余量时才允许按整数倍预采样；单个输入缓冲超过 32 MiB 或格式不符时走原生路径。
- HarmonyOS 由解码器先做 2/4/8 倍采样。采样恰好命中尺寸时移交原 PixelMap，否则在异步工作线程创建输出、锁定像素、缩放、解锁。保持宿主单任务限制，超时后等待真实任务清理再复用资源。
- 不可用或缩放失败时走原系统处理。超预算、取消、超时和清理未确认不绕过原保护，不重复提交业务请求。

## 开发其他 Rust 插件

模式由框架的受信任注册表指定，不能在项目配置里把增强型强行切到替代型。具体接入和排除规则见 [Rust 插件开发](../rust.md)。

1. 在 `plugins/<id>/rust` 放独立的 Cargo 包、锁文件和 C 头文件。采用静态库、单个 LTO 编译单元和有插件前缀的 C 导出；明确字节长度、所有权和错误码。禁止解引用来自 JS 的裸指针。
2. 在 [构建注册表](../../scripts/rust-plugins.mjs) 登记受信任的 ID、宿主模块、crate、JNI 源文件、链接库和 iOS 编译选项。项目配置只接受已知 ID 与布尔值或平台列表，不能指定要执行的程序。产物分平台放到 `.cache/mizar-rust`。
3. 在 `native/<平台>` 放平台适配，接入宿主构建及成品检查。参考本插件的 Android 选定 ABI 暂存、iOS 按 SDK 归档、HarmonyOS 受控源码投影。新增能力仍需定义公开 API、平台支持和回退策略；构建注册本身不自动暴露 JS 方法。
4. 保留未安装工具链的回归、开关 A/B 和旧缓存反向切换测试。依赖版本、签名、ABI、页面包和压缩设置要相同，再比较包体和内存。

## 验证

参见 [裁剪、旋转、水印、拼接内核对照](BLIT-BENCHMARK.md) 和 [缩放包体、耗时与峰值内存对照](BENCHMARK.md)。应在目标真机和实际图片集上复测后再决定是否启用。

- 常规：`node --test tests/rust-plugins.test.mjs tests/rust-prebuilt.test.mjs`。显式 Rust 数值/内存边界测试：`node scripts/rust-plugins.mjs test`。
- [Android 模拟器测试](../../tests/fixtures/android-rust-image/README.md)：实际 APK 的图片处理器。
- Apple 平台：macOS 下执行 `MIZAR_RUST_BENCH=1 node --test tests/ios-rust-image.test.mjs`。使用 ImageIO、CoreGraphics 和 iOS 同一桥接头文件，不是 iPhone 真机测速。
- HarmonyOS：使用 [ArkTS 测试入口与复测说明](../../tests/fixtures/harmony-rust-image/README.md) 在独立模拟器比较。复测时确认命中 Rust，勿把回退当加速结果。
