# 原生运行策略（runtime-policy）

在 `mizar.rust.json` 启用 `runtime-policy` 并保持 `nativeTasks` 模块开启，重打 App 或 Explorer。未开启时仍使用原生实现。H5、小程序不依赖此库。

- 更新：按十进制字段比较宿主版本，最多 64 字节、四段，不转为浮点或定长整数；增量索引按批校验最多 128 个非重叠范围。Rust 只借用数字和版本字符串，原生端仍校验来源、哈希、文件与下载大小，并负责整包回退、发布和回滚。
- 图片源缓存：输入最多 1001 对 (距上次访问毫秒数, LRU 序号)，先淘汰过期记录再选出超额的最旧记录。保留各端时钟容差。内核无文件操作，不能绕过文件类型、路径、容量检查或独立提交索引。
- 网络：仅接收宿主计算好的只读资格、保守状态和剩余时间。返回连接池选择及 H3 建连时间预算，不改 URL、证书策略、方法或请求体。网络恢复、取消、冷却与重放权限仍由各宿主管理，不能通过本插件重发写请求。

## 复测

存储：Android、iOS、Harmony 的大 JSON 读写可直接校验 UTF-16 内容，不为校验再创建
一棵对象树。仅返回“确认有效”或“交由原解析器判定”；不改变 MMKV 的键和持久化格式。
短内容、不常见转义、深层嵌套等继续由原生路径处理。

```sh
node scripts/rust-plugins.mjs test
node --test tests/rust-prebuilt.test.mjs
MIZAR_RUST_PLUGINS=image-processing,svga-processing,file-processing,runtime-policy node scripts/rust-plugins.mjs build ios --sdk iphonesimulator
```

- [缓存微基准](../../tests/fixtures/rust-policy-bench.c)：链接本插件的目标静态库，在同一环境分别传入 `native` 和 `rust`。对照组为 C 全排序参考，不是三端原生缓存落盘耗时。
- [版本和摘要微基准](../../tests/fixtures/ios-runtime-policy-bench.m)：使用模拟器 SDK、ARC、Foundation、`-O3`，引入本插件和 file-processing 的 rust/include，链接各自模拟器静态库与 zlib。分别传入 `native|rust` 和 `version|file`。每进程预热 4 次，报告 21 轮中位时间和进程峰值 RSS。不要把单项结果解释成整包升级或文件下载速度。
- [像素夹具与限制](../image-processing/BLIT-BENCHMARK.md)。
