# 图片裁剪、直角旋转、图片水印和拼接

[基准夹具](../../tests/fixtures/rust-image-blit.c) 比较独立 C 参考公式与实际 Rust C ABI，都是 Release 下的已解码 RGBA8，**不代表系统 Canvas、应用端到端耗时或真机提速**。预分配输入和输出，预热 5 轮，计时 31 轮，交替调换执行顺序，每轮重置白底并逐字节比较整个结果（重置和校验不计时）。完整进程的峰值包括 C 参考、Rust、两个输出缓冲和输入样本，不能据此推断 Rust 的单独内存开销。

## 样本和结果

下表每格为 C 参考 / Rust 中位时间，单位 ms。Apple Silicon 开发机和 iOS 18.5 模拟器各一轮进程；Android 8.0 API 26 只读模拟器取三轮进程各列中位数。三个环境的四张输出校验值一致。

| 样本 | macOS arm64 | iOS arm64 模拟器 | Android arm64 模拟器 | 校验值 |
| --- | ---: | ---: | ---: | --- |
| 1920×1080 居中裁成 1600×900 | 0.271 / 0.143 | 0.266 / 0.189 | 0.162 / 0.438 | 7ceab26c |
| 1920×1080 顺时针 90° | 1.421 / 0.987 | 1.388 / 0.909 | 3.277 / 3.532 | a209cb44 |
| 512×256 透明水印，图层不透明度 0.6 | 0.267 / 0.050 | 0.265 / 0.050 | 0.100 / 0.054 | ea2c8aaf |
| 四张 960×540 不透明图拼接 | 0.636 / 0.592 | 0.408 / 0.322 | 0.883 / 0.441 | 56284c44 |

进程峰值分别为 38,048、97,200、26,864 KiB。Android 模拟器旋转结果波动明显（Rust 3.231–5.838 ms），裁剪和旋转没有显示出稳定优势。测试机有并发构建，数据仅供定位复测，不作为发布门槛。独立的 iOS 桥接夹具另外检查小位图裁剪、旋转方向和取消。首轮 HarmonyOS arm64 模拟器 HDC 命令超时，恢复连接后已补测。

补测同一夹具：先运行无参数模式逐字节核对，再分别用 `native` 和 `rust` 参数运行各三个进程，独立统计中位耗时和四项合测峰值。两组不可混用；这里的 `native` 表示 C 参考，不是系统图片 API。

| C 参考 / Rust | Android arm64 模拟器 | Harmony arm64 模拟器 |
| --- | ---: | ---: |
| 裁剪 ms | 0.1210 / 0.1961 | 0.1219 / 0.2469 |
| 旋转 ms | 1.3987 / 1.4904 | 1.6532 / 2.3030 |
| 水印 ms | 0.1195 / 0.0503 | 0.0970 / 0.0510 |
| 拼接 ms | 0.6512 / 0.2875 | 0.8113 / 0.3114 |
| 峰值 KiB | 18520 / 18560 | 20324 / 20288 |

## 复测方法

在仓库根目录，使用本项目指定的 Rust 版本和相应 target。已有工具链时不需要改全局 PATH。下文 `cargo`、`clang` 也可以用本机绝对路径。只使用隔离的测试模拟器，不要在真机或日常业务设备上运行。

```sh
benchdir=$(mktemp -d)
src=tests/fixtures/rust-image-blit.c
cargo build --manifest-path plugins/image-processing/rust/Cargo.toml --release --locked --offline --target-dir "$benchdir"
cc -O3 "$src" "$benchdir/release/libmizar_image.a" -o "$benchdir/blit"
"$benchdir/blit"
```

跨端时先用相同的 cargo 命令加上 `--target TARGET`，以下命令均从 `$benchdir/TARGET/release` 取对应静态库。禁止用其他 ABI 的旧库替代。替换下文的模拟器 ID、临时目录和 SDK 根路径：

```sh
# iOS ARM64 模拟器，TARGET=aarch64-apple-ios-sim
lib="$benchdir/aarch64-apple-ios-sim/release/libmizar_image.a"
xcrun --sdk iphonesimulator clang -target arm64-apple-ios15.0-simulator -O3 "$src" "$lib" -o "$benchdir/blit-ios"
xcrun simctl spawn UDID "$benchdir/blit-ios"
xcrun --sdk iphonesimulator clang -target arm64-apple-ios15.0-simulator -O3 -fobjc-arc -fblocks -framework Foundation -framework CoreGraphics -framework ImageIO -framework Accelerate tests/fixtures/ios-rust-image.m "$lib" -o "$benchdir/bridge-ios"
xcrun simctl spawn UDID "$benchdir/bridge-ios" blit

# Android ARM64，TARGET=aarch64-linux-android；NDK_BIN 指向 r28c 的 LLVM bin
"$NDK_BIN/clang" --target=aarch64-linux-android26 -O3 "$src" "$benchdir/aarch64-linux-android/release/libmizar_image.a" -lm -o "$benchdir/blit-android"
remote=$(adb -s SERIAL shell mktemp -d /data/local/tmp/mizar-image.XXXXXX)
adb -s SERIAL push "$benchdir/blit-android" "$remote/"
adb -s SERIAL shell chmod 500 "$remote/blit-android"
adb -s SERIAL shell "$remote/blit-android"

# HarmonyOS ARM64，TARGET=aarch64-unknown-linux-ohos；OH_NATIVE 指向 openharmony/native
"$OH_NATIVE/llvm/bin/clang" --target=aarch64-linux-ohos --sysroot="$OH_NATIVE/sysroot" -O3 "$src" "$benchdir/aarch64-unknown-linux-ohos/release/libmizar_image.a" -lm -o "$benchdir/blit-harmony"
hdc -t SERIAL shell mktemp -d /data/local/tmp/mizar-image.XXXXXX
hdc -t SERIAL file send "$benchdir/blit-harmony" REMOTE_DIR/blit-harmony
hdc -t SERIAL shell chmod 500 REMOTE_DIR/blit-harmony
hdc -t SERIAL shell REMOTE_DIR/blit-harmony
```

只接纳全部四行显示 `checked`、校验值正确且退出码为 0 的结果。HDC 目标显示已连接不等于命令已运行。复测结束后，在非一次性模拟器上仅清理本轮生成的临时文件。
