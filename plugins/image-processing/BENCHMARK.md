# 图片缩放插件：开关对照

下文是仅含缩放的历史版本。当前版本的滤镜、SVGA、文件校验和三插件合计包体见[共享核心测量记录](../rust-core/BENCHMARK.md)。

**默认关闭**。可按平台启用；缩放内核的提速不能等同于完整图片处理的提速。不改变 H5、微信或支付宝小程序。以下为开发机模拟器测试，不代表真机、商店下载大小或完整应用常驻内存。

## 同配置打包

数字为字节，关闭 → 开启。只比较同一行；相同宿主、ABI、页面资源、签名方式及构建选项，仅切换 `MIZAR_RUST_PLUGINS=none` 和 `image-processing`。Android、鸿蒙均核对了成品中的库和桥接代码；iOS 核对链接结果。禁用后不依赖历史 Cargo 缓存。

| 构建 | 关闭 | 开启 | 增量 |
| --- | ---: | ---: | ---: |
| Android Debug APK arm64-v8a | 91,606,372 | 91,622,931 | +16,559 |
| Android Debug APK armeabi-v7a | 69,254,166 | 69,270,724 | +16,558 |
| HarmonyOS Debug HAP arm64，未签名 | 28,879,143 | 28,901,865 | +22,722 |
| iOS Release arm64 模拟器 .app 文件总量 | 32,589,137 | 32,590,129 | +992 |
| 上述 .app 的 ZIP | 10,845,087 | 10,848,836 | +3,749 |

iOS 是同一 Xcode 模拟器构建，不是签名 IPA。旧版 Rust 对应 .app 为 32,589,921 B、ZIP 为 10,846,954 B。

## 运行对照

合成正向 JPEG，质量 80。每行依次为 **系统原生 / 优化前 Rust / 优化后 Rust**（包含平台预采样、直接编码和回退）。每条路径独立起进程，交替顺序，列出每轮耗时中位数的中位数和各轮峰值的中位数。测试时暂停本轮回归与编译，开发机仍有其他进程；小幅差异不代表稳定优势。平台间计时边界、输入纹理和内存统计不同，不能横向比较。RSS 含运行时及缓存，不是单次申请量。

| 平台 | 输入 → 输出 | 耗时 ms，原生 / 旧 / 新 | 峰值 MiB，原生 / 旧 / 新 |
| --- | --- | ---: | ---: |
| Android | 3840×2160 → 1280×720 | 21.80 / 24.18 / 21.06 | 107.91 / 103.34 / 103.54 |
| Android | 1920×1080 → 1280×720 | 13.45 / 15.60 / 12.69 | 107.95 / 103.09 / 103.06 |
| Android | 1280×720 → 960×540 | 6.42 / 7.72 / 6.13 | 102.54 / 97.37 / 97.22 |
| Android | 1984×1488 → 1280×960，新版 Canvas | 18.81 / 21.64 / 18.98 | 113.89 / 107.57 / 113.74 |
| Android | 1024×768 → 512×384，均为系统采样 | 2.50 / 2.36 / 2.38 | 93.41 / 93.50 / 93.44 |
| iOS | 4032×3024 → 1280×960，旧版回退原生 | 30.31 / 30.07 / 27.35 | 126.19 / 126.39 / 90.52 |
| iOS | 1920×1080 → 1280×720 | 13.60 / 11.92 / 9.45 | 94.55 / 93.16 / 73.00 |
| iOS | 1024×768 → 512×384 | 4.64 / 3.75 / 2.95 | 57.28 / 68.20 / 49.28 |
| iOS | 1280×720 → 960×540 | 6.69 / 6.25 / 4.45 | 59.66 / 73.11 / 54.45 |
| HarmonyOS A | 1920×1080 → 1280×720 | 37 / 38 / 36 | 272.13 / 219.57 / 214.21 |
| HarmonyOS A | 4032×3024 → 1280×960 | 50 / 54 / 54 | 371.60 / 233.95 / 230.84 |
| HarmonyOS A | 1024×768 → 512×384，新版直编 | 20 / 25 / 24 | 381.63 / 226.36 / 224.78 |
| HarmonyOS B | 1920×1080 → 1280×720 | 37 / 39 / 36 | 271.88 / 215.14 / 220.17 |
| HarmonyOS B | 4032×3024 → 1280×960 | 51 / 54 / 55 | 366.52 / 233.38 / 233.47 |
| HarmonyOS B | 1024×768 → 512×384，新版直编 | 21 / 25 / 24 | 374.04 / 223.20 / 226.56 |

- [Android 9 arm64](../../tests/fixtures/android-rust-image/README.md)：从两个 APK 调用真实处理器，含读写。旧 Rust 列复用当前 APK、只替换为优化前的 JNI 库，隔离内核和路由变化。5 轮，每轮预热 3 次、计时 11 次，取各轮中位数的中位数；内存为 VmHWM。4032×3024 在 48 MiB 堆模拟器上均被原有工作内存预算拒绝，不计入耗时。3840×2160 由解码器先采样到 1920×1080；1024×768 采样后直接编码，开关均不调用 Rust。 1920 组单测缩放线程 CPU（含 JNI）为 1.204 / 3.230 / 0.180 ms。前三组新旧 Rust 输出逐字节一致；与 Canvas 相比 RGB PSNR 为 41.78、43.11、42.83 dB。1984 组原先的通用标量缩放比 Canvas 慢，现直接回退 Canvas，输出与系统一致。
- [iOS 18.5 arm64 模拟器](../../tests/fixtures/ios-rust-image.m)：同一处理器桥接头和 ImageIO/CoreGraphics，含编码到磁盘，进程 ru_maxrss。5 轮，每轮预热 3 次、计时 15 次。旧版同时保留解码缓存和 CGDataProviderCopyData 副本，新版关闭立即缓存并以 vImage 直接填充临时映射，用完立即解除映射。4032 组旧版超过 32 MiB 转原生，新版解码到 2016×1512 后再走 Rust；与系统输出 RGB 平均绝对误差 1.91/255，PSNR 38.69 dB，并非无损。1920、1280、1024 组新旧输出解码后像素一致。
- [HarmonyOS API 24 arm64](../../tests/fixtures/harmony-rust-image/README.md)：空白 Stage HAP 复用 ArkTS、N-API 与同一 Rust 静态库，含质量 80 编码及释放，不含写盘。新旧各用独立包名；轮换系统、新、旧的先后顺序，独立启动进程，每次按表内顺序依次跑三组，每组预热 3 次、计时 15 次。RSS 每 16 ms 采样，可能遗漏瞬时峰值，后两组含前一组进程缓存；与上次 5 ms 采样不可直接横比。

### 鸿蒙：缩放更快不等于整条路径更快

分两批各 5 轮交错测量。新版对旧版，1920 组的解码后处理（含缩放、分配及交接）从 7 降至 4 ms，4032 组从 10 降至 8 ms。新旧三组 JPEG 长度与校验值一致。相比原生，两批 1920 组均快 1 ms，4032 组均慢 4 ms。第二批 4032 组原生 / 新版的解码为 24 / 20 ms，解码后处理 4 / 8 ms，编码及释放 23 / 26 ms。原生的解码步骤已按目标尺寸缩放，不能把其中一段直接当作内核对比。1024 组新版已绕过 Rust，编码及释放仍需 20 ms，原生为 17 ms。不能把差异全归因于 Rust，也不把进程 RSS 差等同单张图片节约的内存。

旧版在 ArkTS 主线程同步分配输出 PixelMap，现改为后台分配、锁定和缩放。物理工作未结束前不复用任务槽；取消、迟到完成及清理失败都有专项测试。上次高负载下的 `THREAD_BLOCK_6S` 没有调用栈，本轮也观测到高负载时尚未启动测试程序、读取系统日志已超时。降载重启后 30 个测试进程均完成，未在本次测试包日志发现相同告警。16 ms 事件循环采样中，新版 A 批出现一次最大间隔 767 ms（1024 组，未执行 Rust 内核），B 批最大间隔为 31 ms。该观测包含调度、采样本身及预热，既不是 UI 帧耗时，也不足以排除真机阻塞。

## 单独复测缩放内核

[独立 C 调用](../../tests/fixtures/rust-image-kernel.c) 仅测 ABI，不代表端到端速度。示例适用于 macOS / Linux 开发机：

```sh
benchdir=$(mktemp -d)
cargo build --manifest-path plugins/image-processing/rust/Cargo.toml --release --locked --offline --target-dir "$benchdir"
cc -O3 tests/fixtures/rust-image-kernel.c "$benchdir/release/libmizar_image.a" -o "$benchdir/measure"
"$benchdir/measure"
```

每组预热 5 次、计时 41 次，取中位数。比较优化前后时只替换静态库，校验输出。Rust 单测再按旧版算法逐字节检查定点插值、未对齐的行首、行尾填充与非整块尾部。

本轮 Apple Silicon 单独内核（旧 → 新，ms）：1920→1280 为 3.109 → 0.180，1280→960 为 1.737 → 0.216，2016→1280 为 4.166 → 2.724，1024→512 为 0.671 → 0.043，4032→1280 为 4.384 → 3.075。五组校验值相符。这里的 4032 直接处理原尺寸，与移动端先采样的路径不同。

## 在已启动的 iOS 模拟器复测

以下使用已启用插件的环境；将 UDID 换成自己的测试模拟器，按需替换尺寸与模式。用临时目录保存生成物。

```sh
node scripts/rust-plugins.mjs build ios --sdk iphonesimulator
benchdir=$(mktemp -d)
xcrun --sdk iphonesimulator clang -target arm64-apple-ios15.0-simulator -O3 -fobjc-arc -fblocks -framework Foundation -framework CoreGraphics -framework ImageIO -framework Accelerate tests/fixtures/ios-rust-image.m .cache/mizar-rust/ios/iphonesimulator/libmizar_image.a -o "$benchdir/bench"
xcrun simctl spawn UDID "$benchdir/bench" fixture "$benchdir/in.jpg" "$benchdir/out.jpg" 1920 1080
xcrun simctl spawn UDID "$benchdir/bench" coregraphics "$benchdir/in.jpg" "$benchdir/out.jpg" 1280 720
xcrun simctl spawn UDID "$benchdir/bench" rust "$benchdir/in.jpg" "$benchdir/out.jpg" 1280 720
```

4032×3024 → 1280×960 应命中 `rust`（输入 2016×1512）；4032×3024 → 2400×1800 则用 `fallback`，命中与预期不符时断言失败。
