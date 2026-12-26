# 图片合成

## App 二维码直绘

启用 `image-processing` Rust 插件并重建基座后，Android、iOS、Harmony 可在合成画布上直接绘制黑白二维码。保留原编码器的纠错级别和四周静区，将含静区的正方形矩阵逐行拼成 ASCII `0`（白）/`1`（黑）字符串；不能传入原始链接。旧基座、未启用插件的基座、H5 和小程序继续使用原来的图片图层。

```ts
// rows 为已编码的二进制字符串数组，含静区
if ((await mz.getImageCompositionCapabilities()).qrMatrix === true) {
  const modules = rows.length;
  const size = modules * Math.floor(512 / modules);
  const image = await mz.composeImage({ width: size, height: size, format: 'png',
    layers: [{ type: 'qrMatrix', modules, cells: rows.join(''), x: 0, y: 0, size }] });
  // 展示或保存完成后释放成品
  await mz.releaseFiles({ ids: [image.id] });
}
```

`modules` 为 1–185，`size` 为 16–1024 像素且不小于模块数。坐标和尺寸必须为整数，图层不得越界，不接受透明度或变换，与图片图层共用最多 8 层的限制。优先使用整数倍尺寸。缺少能力时在分派前返回 `UNSUPPORTED`，超时或取消后不要自动重试。
