# Mizar 共享 Rust 核心

`mizar_kernel` 是本地 `no_std` 依赖，不是独立运行时插件。它统一了 C 边界、内存区间与别名检查、带行跨度的像素布局和错误码。没有线程、文件路径或全局运行状态。各 staticlib 只链接所用部分，不用单独打包、加载或注册共享动态库。

- 宿主保留调度、取消、沙箱、文件租约、缓冲区生命周期和播放器。裸指针只在本次同步调用内借用；范围校验不能替代原生调用方对有效分配的保证。
- [图片](../image-processing/rust/include/mizar_image.h)：缩放及 5 种 RGBA8 滤镜。透明像素由宿主先归零，保留 alpha。
- [动画](../svga-processing/rust/include/mizar_svga.h)：规范化视觉数据解码到宿主提供的缓冲区，检查 MovieEntity 布局、纹理标记和逐图层帧数；不是通用 SVGA 读入器。返回 0 必须丢弃输出，沿用原有解码与校验。
- [文件](../file-processing/rust/include/mizar_file.h)：每个任务持有独立的 128 字节状态，分块更新，结束后得到 36 字节摘要。ARM64 具备所需指令时走硬件路径，其他架构使用通用实现。

- [运行策略](../runtime-policy/README.md)：更新版本及差量范围、图片缓存淘汰、只读连接选择。
- [十进制](../../docs/decimal.md)：批量求和，若原生不能精确表示则由 SDK 回退。
- [地理](../../docs/geo.md)：返回复杂轨迹的保留索引，原始对象仍归 JS 所有。

## 维护

启用方式见[插件配置](../rust.md)。改变核心源码或锁文件会使六个插件的旧预编译输入指纹全部失效。必须按平台重新生成对应预编译分发包，不能复用旧清单。常规用户不开插件不需要 Rust；命中预编译时不需要本机编译。

```sh
# 普通回归，不依赖 Rust，含空 PATH 下的 48 套预编译验证
node --experimental-strip-types --test tests/rust-*.test.mjs
# 维护者：Rust 单测；跨语言逐字节对照另需 Unix 主机 C 编译器和 Node 22
node scripts/rust-plugins.mjs test
MIZAR_RUST_PARITY=1 node --experimental-strip-types --test tests/rust-parity.test.mjs
```

图片、动画、文件三项的性能及包体对比见[测量记录](BENCHMARK.md)。
