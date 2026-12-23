<script setup lang="ts">
import type { ImageSignatureStroke } from '@mizar/core';
defineProps<{ example: string }>();
const strokes = ref<ImageSignatureStroke[]>([]);
const toastOpen = ref(false), toastType = ref<'text' | 'success' | 'error' | 'loading'>('text'), toastPosition = ref<'top' | 'center' | 'bottom'>('center');
const dialogOpen = ref(false), showCancel = ref(false), asyncClose = ref(false), result = ref('');
const message = ref('这是本地组件演示。确认和取消都只更新本页状态，不会提交数据。');
async function toast(type: typeof toastType.value, position: typeof toastPosition.value = 'center') { toastOpen.value = false; await nextTick(); toastType.value = type; toastPosition.value = position; toastOpen.value = true; }
function dialog(cancel: boolean, asynchronous = false) { showCancel.value = cancel; asyncClose.value = asynchronous; dialogOpen.value = true; }
async function beforeClose(action: 'confirm' | 'cancel') { if (asyncClose.value && action === 'confirm') { await nextTick(); result.value = '已完成本地异步确认'; } return true; }
onHide(() => { toastOpen.value = false; dialogOpen.value = false; });
</script>
<template>
  <MzView class="vant-core-demo">
    <template v-if="example === 'toast-component'">
      <MzText class="vant-core-demo__title">基础用法</MzText><MzView class="vant-core-demo__card"><MzButton @tap="toast('text')">文字轻提示</MzButton></MzView>
      <MzText class="vant-core-demo__title">状态提示</MzText><MzView class="vant-core-demo__row"><MzButton variant="outline" @tap="toast('success')">成功</MzButton><MzButton variant="outline" @tap="toast('error')">失败</MzButton><MzButton variant="outline" @tap="toast('loading')">加载</MzButton></MzView>
      <MzText class="vant-core-demo__title">自定义位置</MzText><MzView class="vant-core-demo__row"><MzButton variant="outline" @tap="toast('text', 'top')">顶部</MzButton><MzButton variant="outline" @tap="toast('text', 'bottom')">底部</MzButton></MzView>
      <MzToast v-model="toastOpen" :type="toastType" :position="toastPosition" message="操作提示，只影响本地页面" :duration="1600" />
    </template>
    <template v-else-if="example === 'dialog-component'">
      <MzText class="vant-core-demo__title">消息与确认</MzText><MzView class="vant-core-demo__card"><MzButton @tap="dialog(false)">消息提示</MzButton><MzButton variant="outline" @tap="dialog(true)">消息确认</MzButton></MzView>
      <MzText class="vant-core-demo__title">关闭前处理</MzText><MzView class="vant-core-demo__card"><MzButton variant="outline" @tap="dialog(true, true)">异步确认</MzButton><MzText class="vant-core-demo__hint">确认前可以检查条件，不满足时保留弹窗。</MzText></MzView>
      <MzDialog v-model="dialogOpen" title="Mizar 确认弹窗" :message="message" :show-cancel="showCancel" :before-close="beforeClose" @confirm="result = '已确认，仅更新演示状态'" @cancel="result = '已取消，没有提交'" />
    </template>
    <template v-else-if="example === 'loading-component'">
      <MzText class="vant-core-demo__title">加载类型</MzText><MzView class="vant-core-demo__card"><MzLoading>圆环加载</MzLoading><MzLoading type="spinner">旋转指示器</MzLoading><MzLoading type="dots">呼吸圆点</MzLoading></MzView>
      <MzText class="vant-core-demo__title">大小与颜色</MzText><MzView class="vant-core-demo__row"><MzLoading :size="20" color="#348bee" /><MzLoading :size="40" color="#ff655c" vertical>加载中</MzLoading></MzView>
    </template>
    <template v-else-if="example === 'signature'">
      <MzText class="vant-core-demo__title">手写、撤销与清空</MzText><MzView class="vant-core-demo__card"><MzSignature v-model="strokes" :surface-height="200" @error="result = String($event.error)" @confirm="result = '已生成本地签名图片；组件负责未领取资源的清理'" /><MzText class="vant-core-demo__hint">在画板上书写。仅点击导出才生成本地图片；没有上传或签署业务。</MzText></MzView>
    </template>
    <template v-else-if="example === 'uploader'">
      <MzText class="vant-core-demo__title">媒体选择与预览</MzText><MzView class="vant-core-demo__card"><MzUpload title="选择本地图片" :max-count="3" :choose="{ mediaType: ['image'] }" @error="result = String($event.error)" /><MzText class="vant-core-demo__hint">点击后由当前平台选择图片。未配置 upload 地址，不会上传；离开页面自动释放资源。</MzText></MzView>
    </template>
    <template v-else-if="example === 'style-utilities'">
      <MzText class="vant-core-demo__title">文字省略与分隔线</MzText><MzView class="vant-core-demo__card"><MzText class="mz-ellipsis" style="width: 360rpx;">这是一行较长的文字，超出宽度后显示省略号。</MzText><MzView class="mz-hairline--bottom" style="height: 72rpx; width: 100%;"><MzText>统一主题分隔线</MzText></MzView><MzText class="vant-core-demo__hint">工具类由 MzPage 的公共样式提供。多行交互省略使用 MzTextEllipsis。</MzText></MzView>
    </template>
    <MzText v-if="result" class="vant-core-demo__result" role="status">{{ result }}</MzText>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
@use './demo-surface' as demo;
.vant-core-demo { display: flex; flex-direction: column; padding-top: 0;
  &__title { @include demo.title; margin: 28rpx 0 16rpx; }
  &__card { @include demo.card; gap: 24rpx; }
  &__row { @include demo.card; flex-direction: row; align-items: center; gap: 16rpx; .mz-button { flex: 1; width: 0; min-width: 0; padding-left: 8rpx; padding-right: 8rpx; } }
  &__hint, &__result { @include demo.hint; }
  &__result { margin-top: 28rpx; padding: 20rpx 24rpx; border-radius: 20rpx; background-color: theme.$color-primary-soft; color: theme.$color-primary; }
}
</style>
