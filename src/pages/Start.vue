<script setup lang="ts">
const title = "Mizar";
const page = usePageContext();
function about() {
  void mz.navigateTo({ url: '/pages/about', sourceKey: page.key });
}
</script>

<template>
  <MzPage>
    <MzView class="start">
      <MzText class="title">{{ title }}</MzText>
      <MzText class="hint">编辑 src/pages/Start.vue 开始开发</MzText>
      <MzButton variant="outline" @tap="about">关于项目</MzButton>
    </MzView>
  </MzPage>
</template>

<style scoped>
.start { display: flex; flex-direction: column; align-items: center; justify-content: center; flex: 1; padding: 40rpx; }
.title { font-size: 48rpx; font-weight: bold; color: #1a2436; text-align: center; }
.hint { margin: 20rpx 0 52rpx; font-size: 26rpx; color: #596781; text-align: center; }
</style>
