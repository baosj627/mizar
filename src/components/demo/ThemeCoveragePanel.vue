<script setup lang="ts">
const text = ref('同一套主题变量');
const note = ref('输入框与占位文字使用当前主题。');
const checked = ref(true), enabled = ref(true), popup = ref(false), tab = ref<string | number>('one');
const tabs = [{ value: 'one', label: '主题一' }, { value: 'two', label: '主题二' }];
</script>
<template>
  <MzConfigProvider :disabled="false">
    <MzCard class="theme-coverage" title="全组件主题覆盖" description="继承外层配置，切换不会重建输入或表单状态">
      <MzText class="theme-coverage__text">卡片、文字、输入、标签、表单、提示与进度同步响应。</MzText>
      <MzInput v-model="text" placeholder="主题输入框" aria-label="主题输入框" />
      <MzTextarea v-model="note" placeholder="主题多行输入" aria-label="主题多行输入" :height="80" />
      <MzCheckbox v-model="checked" label="主题复选框" />
      <MzSwitch v-model="enabled" label="主题开关" />
      <MzView class="theme-coverage__tags"><MzTag label="珊瑚重点" /><MzTag label="成功语义" tone="success" /><MzTag label="警告语义" tone="warning" /></MzView>
      <MzAlert title="动态主题提示" description="语义色覆盖不是给图片、视频或签名像素染色。" type="success" />
      <MzTabs v-model="tab" :items="tabs" label="主题示例页签" />
      <MzCell title="主题列表项目" description="边框、次级文字和表面同步响应" value="示例" />
      <MzProgress :percentage="65" label="主题线形进度" />
      <MzCircleProgress :percentage="65" label="主题圆环进度" />
      <MzButton @tap="popup = true">打开主题弹层</MzButton>
    </MzCard>
    <MzRootPortal v-if="popup" v-model="popup"><MzPopup v-model="popup" title="动态主题弹层">
      <MzCard title="Portal 也保留主题" description="位于滚动树外，仍继承创建它的配置。"><MzInput v-model="text" aria-label="弹层主题输入框" placeholder="弹层主题输入框" /><MzButton @tap="popup = false">关闭主题弹层</MzButton></MzCard>
    </MzPopup></MzRootPortal>
  </MzConfigProvider>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.theme-coverage { margin-top: 32rpx; }
.theme-coverage__text { color: theme.$color-text; line-height: 48rpx; }
.theme-coverage .mz-input, .theme-coverage .mz-textarea, .theme-coverage .mz-alert, .theme-coverage .mz-progress, .theme-coverage .mz-circle-progress, .theme-coverage .mz-button { margin-top: 24rpx; }
.theme-coverage__tags { display: flex; flex-direction: row; margin-top: 24rpx; }
</style>
