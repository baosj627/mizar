<script setup lang="ts">
function back() {
  void mz.navigateBack({ delta: 1 });
}
</script>

<template>
  <MzPage>
    <MzView class="about">
      <MzText class="title">关于项目</MzText>
      <MzText class="hint">这是第二个页面，路由配置在 mizar.config.ts。</MzText>
      <MzButton variant="outline" @tap="back">返回首页</MzButton>
    </MzView>
  </MzPage>
</template>

<style scoped>
.about { display: flex; flex-direction: column; align-items: center; justify-content: center; flex: 1; padding: 40rpx; }
.title { font-size: 40rpx; font-weight: bold; color: #1a2436; }
.hint { margin: 20rpx 0 52rpx; font-size: 26rpx; color: #596781; text-align: center; }
</style>
