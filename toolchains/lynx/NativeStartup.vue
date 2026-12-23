<script setup lang="ts">
// 同步首屏不读取 Pinia、宿主、存储或账号；主/后台两个运行域输出完全相同。
defineProps<{ error?: string }>();
</script>

<template>
  <view id="mizar-startup-preview" class="mizar-startup" :flatten="false">
    <view class="mizar-startup__heading"><view class="mizar-startup__title" /><view class="mizar-startup__subtitle" /></view>
    <view class="mizar-startup__card"><view class="mizar-startup__banner" /><view class="mizar-startup__line" /><view class="mizar-startup__short" /></view>
    <view class="mizar-startup__status"><view v-if="!error" class="mizar-startup__dot" /><text class="mizar-startup__text">{{ error || '正在准备精彩内容' }}</text></view>
  </view>
</template>

<style>
.mizar-startup { width: 100%; height: 100%; display: flex; flex-direction: column; background-color: #f7f7f9; padding: 80px 24px 24px; box-sizing: border-box; }
.mizar-startup__heading { display: flex; flex-direction: column; margin-bottom: 24px; }
.mizar-startup__title { width: 120px; height: 20px; border-radius: 10px; background-color: #e8e8ed; }
.mizar-startup__subtitle { width: 180px; height: 12px; margin-top: 14px; border-radius: 6px; background-color: #ededf1; }
.mizar-startup__card { display: flex; flex-direction: column; padding: 16px; border-radius: 20px; background-color: #ffffff; }
.mizar-startup__banner { width: 100%; height: 160px; border-radius: 12px; background-color: #f0f0f4; }
.mizar-startup__line { width: 80%; height: 14px; margin-top: 20px; border-radius: 7px; background-color: #ededf1; }
.mizar-startup__short { width: 45%; height: 12px; margin-top: 12px; border-radius: 6px; background-color: #f0f0f4; }
.mizar-startup__status { display: flex; flex-direction: row; justify-content: center; align-items: center; margin-top: 36px; }
.mizar-startup__dot { width: 7px; height: 7px; border-radius: 4px; margin-right: 8px; background-color: #e9a4ae; }
.mizar-startup__text { color: #92929d; font-size: 14px; }
</style>
