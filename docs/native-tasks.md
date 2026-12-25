# 受管文件处理

## 受管文件流式校验（可选）

三端 App 启用 [file-processing](../plugins/rust.md) 且保留 nativeTasks 后可用。获得当前运行实例持有的受管文件后：

```ts
if (mz.canIUse('hashManagedFile')) {
  const { sha256, crc32, size } = await mz.hashManagedFile({ fileId: file.id });
  // sha256、crc32 分别为 64、8 位小写十六进制，size 单位为字节。
}
```

宿主在后台按 64 KiB 分块，一次读取同时计算两个摘要，最多 256 MiB。只接受有效的受管 ID，不接受磁盘路径、URL 或跨实例文件；等待完成再释放文件。旧基座、关闭开关和非 App 端不支持本接口。既有字符串摘要 `runNativeTask` 不受影响。

## 受管文件压缩、解压和分片合并（可选）

三端 App 的 `file-processing` 提供独立的 `transformManagedFile` 能力。
请查询实际基座，不要由 `hashManagedFile` 或 Rust 配置推断可用性。

```ts
if (mz.canIUse('transformManagedFile')) {
  const merged = await mz.transformManagedFile({
    operation: 'merge', fileIds: parts.map(part => part.id), maxBytes: 64 * 1024 * 1024,
  });
  try {
    const compressed = await mz.transformManagedFile({ operation: 'gzip', fileIds: [merged.id] });
    try {
      const restored = await mz.transformManagedFile({
        operation: 'gunzip', fileIds: [compressed.id], maxBytes: 64 * 1024 * 1024,
      });
      try { /* 使用 restored.id，例如调用 mz.hashManagedFile */ }
      finally { await mz.releaseFiles({ ids: [restored.id] }); }
    } finally { await mz.releaseFiles({ ids: [compressed.id] }); }
  } finally { await mz.releaseFiles({ ids: [merged.id] }); }
}
```

- 输入只能是本实例仍持有的受管文件 ID。合并按 1–32 个 ID 的顺序直接拼接字节，不自动排序或推断网络范围。压缩、解压各只接受一个文件；仅支持单成员 gzip，不提取目录或归档路径，拒绝截断、校验错误和尾随字节。
- 输入合计最多 256 MiB。`maxBytes` 是输出预留上限，默认 50 MiB，范围 1 字节至 128 MiB，仍受宿主实际共享配额限制。超限不交付部分文件。返回新受管文件 `{id, path, size}`，输入不转移所有权，等待完成后再按需释放。
- Rust 以 32 KiB 分块组织读写、控制合并和编解码进度、执行输出限额及流结束检查；gzip 使用系统 zlib。没有新增联网、上传、自动断点续传或单独的取消 API。实例结束时不接收迟到结果；Harmony 后台工作完成后才释放租约。
- 已有下载检查点在复制前缀时可用 Rust 增量 SHA-256，未安装插件时保留系统实现；校验失败不切换后端重试。原有受保护记录、强 ETag、精确 Range 和关闭回执规则不变。

本机验证：`node --experimental-strip-types --test tests/rust-file-transform.test.mjs`；
另用主机目标的 release 静态库运行 `node tests/fixtures/rust-file-transform.mjs /path/to/libmizar_file.a`，
检查真实 ABI 与 zlib 互通、限额、取消、损坏流和文件安全。已配 Android SDK 和 JDK 时追加 `--jni`，可在主机 JVM 检查生产 JNI 的增量摘要、压缩解压和取消回调。该夹具耗时包含同步落盘，不是移动端性能对比。
