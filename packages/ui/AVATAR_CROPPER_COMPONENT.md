# MzAvatarCropper

`MzAvatarCropper` 是真实图片裁切 UI，不上传、不请求账号或系统全屏，不包含裁切手势模拟。所有选图、信息读取、预览副本、最终裁切与清理由私有控制器调用 `mz.chooseMedia`、`mz.getImageInfo`、`mz.compressImage`、`mz.cropImage`、`mz.releaseMedia`、`mz.createTaskQueue` 完成；业务没有 DOM、Canvas、平台分支或裸 adapter 门面。

## 使用与所有权

```vue
<script setup lang="ts">
import { mz } from '@mizar/core';
import { MzAvatarCropper, type MzAvatarCropReceipt } from '@mizar/ui';
async function accept(receipt: MzAvatarCropReceipt) {
  const output = receipt.take();
  if (!output) return; // 被取消/替换/卸载，或已经领取。
  try {
    // 此处才归应用拥有：保存为页面当前头像，或交给应用自己的显式流程。
    // 本例不保留图片，故在 finally 释放。真实页面保留时在其生命周期结束释放。
  } finally {
    await mz.releaseMedia({ ids: [output.id] });
  }
}
</script>
<template><MzAvatarCropper :output-size="512" format="png" @confirm="accept" /></template>
```

`source?: ManagedMedia` 必须是当前运行时仍有效的图片资源。传入时只是借用，组件在成功、失败、换图、取消及卸载中都不释放该输入；调用者必须保留它直到组件不再读取/裁切。`getImageInfo` 与后续处理之间没有跨调用租约，应用提前释放输入后，组件会报告错误，不能接管或恢复所有权。`source.id` 变化触发重新读取；相同 ID 不会改变既有所有权。

未传入 `source` 时显示“选择图片”，用户明确点击后选择单张图片。默认仅相册；`choose.sourceType` 可由应用显式配置，组件不会自动打开选择器或发起权限请求。组件拥有所选原图，保留到替换、清空或卸载。不要把 `change` 的原图快照当成所有权转移。

每次成功裁切产生新 ID。`confirm` 事件的 `{ image, take }` 中 `image` 是借用快照；同步或稍后调用 `take()` 成功后才把这个特定输出原子移交应用。重复领取、旧回执、资源已替换/清理/卸载/运行时退休时返回 `null`，旧回执不能领取新输出。也可用组件 ref 的 `takeResult()` 领取当前结果。应用领取后负责 `mz.releaseMedia`；组件立即移除结果状态，不继续使用已转移资源。

没有监听事件或没有领取时，输出仍归组件；下一次裁切、几何调整、重新读取、替换、清空或卸载时释放。不会因为没有接收者而泄漏，也不通过 `v-model` 隐含转移所有权。组件自身的 1024 像素预览副本永远不转移给应用。

## 输入与交互

| Prop | 默认 | 约束/意义 |
| --- | --- | --- |
| `source` | 无 | 借用的当前运行时图片，存在时禁止内部选图 |
| `choose` | 相册 | 只允许 `sourceType`、`timeout`；强制 `count: 1`、`mediaType: ['image']` |
| `outputSize` | `512` | 正方形输出最大边；交给 image API 验证，合法范围 1–8192，不放大小图 |
| `format` | `png` | `png` 或 `jpeg`，透明度/压缩依 image API 契约 |
| `quality` | `80` | 1–100，交给 image API 验证 |
| `maxZoom` | `8` | 裁切最大放大比例，有限值限制为 1–16 |
| `timeout` | API 默认 30000ms | 单次读取/压缩/裁切超时；合法范围 1–600000 |
| `disabled` | `false` | 禁止选择/读取/裁切/几何调整；切换为 true 取消当前处理 |

事件：`change(snapshot)`、`confirm(receipt)`、`error({ operation, error })`。错误 operation 为 `choose/read/crop/release`，底层 `MizarError` 保持其错误码；不把 UNSUPPORTED、RESOURCE_EXHAUSTED 或空资源伪装为成功。

ref：`choose()`、`load()`、`crop()`、`move(dx,dy)`、`zoom(inward)`、`reset()`、`takeResult()`、`cancel()`、`clear()`、`retryCleanup()`、`getSnapshot()`。`move` 使用方向符号，每次移动当前裁切边长约 10%；`zoom` 每次约 1.25 倍。几何操作仅在可编辑时生效，全部有限整数坐标、正方形且不越界。`clear()` 不修改外部 source prop；之后“读取预览”/`load()` 可以重新借用该 prop。API 返回 boolean 表示该操作是否仍有效，不表示服务器业务成功。

## 坐标与显示

- `getImageInfo` 的 width/height 已归一化 EXIF，包括转置方向。初始裁切为原图最大居中正方形。
- `compressImage(maxWidth=1024,maxHeight=1024,format='png')` 只生成有界、方向归一化预览。预览 viewport 为 192×192，图像用 `scaleToFill` 填充依据原图尺寸推导的显示框；因为预览宽高各自 floor，预览只作定位，不承诺逐像素等同最终输出。
- 唯一权威几何是原图归一化坐标的整数 `{x,y,width,height}`。CSS 从这些坐标派生，最终 `cropImage.fileId` 始终是原图 ID，绝不把 1024 预览作为裁切源，也不从 DOM/CSS 反算坐标。
- 只提供可访问的方向、放大/缩小、居中和确认按钮。按钮带文字，方向按钮同时有 H5 ARIA 与 native accessibility label；没有拖动、捏合、自由旋转、圆形 alpha 蒙版或触觉/屏幕阅读器实机验收声明。输出是正方形图片，应用可以自行圆形显示。
- 内联组件没有新增竖向 scroll owner；192px 预览、可换行按钮适合 320px 页面及 pane。更窄嵌套容器应由应用确保有足够的内容宽度。

## 生命周期、配额与能力边界

普通 page hide 取消读取/裁切但保留当前输入和已完成预览，page show 不自动重新处理。原生选图自身可能引发 page hide，因此 hide 不取消正在打开的选择器；若选择在隐藏期间完成，保留原图并等待 show 后用户点击“读取预览”。unload/unmount 会取消全部工作并释放所拥有的原图、预览及未领取输出。

异步恢复同时检查运行时 sentinel、revision、取消信号和销毁状态。晚到的选择/预览/裁切产物由原资源 owner 清理，不能覆盖更新状态。旧换图清理也不能重新加载新图。`mz` facade 切换运行时后旧组件退休，绝不把旧 ID 发给新运行时；旧 adapter 的最终清理由 core/runtime 负责，需要重新挂载组件才能继续。

组件 task queue concurrency=1/maxPending=1，取消的非协作任务保留槽直到真正结束。仍遵守底层单图片任务锁、256MiB/128 资源共享预算、每次图片输出预留 50MiB、图像像素/格式上限；不自动循环重试配额或设备错误。失败的释放保留在 `cleanupPending`，报告 release error，提供重试；运行时 sentinel 保留到清理成功或运行时退出。

底层仅静态 JPEG/PNG，平台 canvas/编码/EXIF/输出格式和设备限制以 所在平台的图像处理能力 为准。Taro 必须已有 ready 的框架页面私有 Canvas；隐藏/未 ready 时明确失败，不降级成假的本地路径。组件没有原生平台自行绘图或 H5-only 实现。

## 验证等级

`tests/selection-avatar-cropper-controller.test.mjs` 使用真实 task queue 和可控异步服务，验证整数几何、借用/拥有、回执原子转移、取消晚到、运行时换代、清理失败及换图竞态。`tests/selection-avatar-cropper-mounted.test.mjs` 编译并挂载真实 SFC（Taro 使用实际 mini 编译 nodeTransforms），验证两端渲染、方向/缩放/确认、props、page hide/unload 和输出领取。

这些验证证明 UI 调用了真实公共能力契约，不是像素编码、实际相册权限、原生内存、真机手势或屏幕阅读器验收。各平台最终图片像素与颜色仍需实际宿主测试。组件源码基于 Mizar 当前公开图片 API 重新实现，未引入旧业务数据、服务 URL 或新第三方依赖。
