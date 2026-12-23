<script setup lang="ts">
import { createMapContextDemo } from './map-context-demo.ts';
import DemoResult from './DemoResult.vue';
const technicalExpanded = ref<(string | number)[]>([]);
const sdkKey = ref('');
const demo = createMapContextDemo(mz, value => { state.value = value; });
const state = ref(demo.snapshot());
function hide() { sdkKey.value = ''; demo.hide(); }
onShow(() => demo.show()); onHide(hide); onUnload(() => { hide(); demo.dispose(); }); onUnmounted(() => { hide(); demo.dispose(); });
</script>
<template>
  <MzView class="map-context-panel">
    <MzText class="map-context-panel__title">地图交互</MzText>
    <MzText class="map-context-panel__note">打开示例地图后，可拖动、缩放或点击地点。不读取真实位置，只用固定公开坐标。需填写自己的天地图浏览器 SDK Key（不保存）；未填写不会加载。</MzText>
    <MzInput class="map-context-panel__key" v-model="sdkKey" placeholder="天地图浏览器 SDK Key（仅本次使用）" accessibility-label="本次地图示例的浏览器 SDK Key" :disabled="state.busy" />
    <MzView class="map-context-panel__actions">
      <MzButton class="map-context-panel__open" :disabled="state.busy || state.retired || state.hasContext" @tap="demo.open(sdkKey)">打开示例地图</MzButton>
      <MzButton class="map-context-panel__view" variant="outline" :disabled="state.busy || state.retired || state.hasContext" @tap="demo.openWithView(sdkKey)">试用指定视角</MzButton>
      <MzButton class="map-context-panel__markers" variant="outline" :disabled="state.busy || state.retired || state.hasContext" @tap="demo.openWithMarkers(sdkKey)">显示两个地点</MzButton>
      <MzButton variant="outline" :disabled="state.busy || state.retired || state.hasContext" @tap="demo.openWithReadback(sdkKey)">查看地图视角</MzButton>
      <MzButton class="map-context-panel__close" variant="text" :disabled="state.busy || !state.hasContext" @tap="demo.close()">关闭地图</MzButton>
    </MzView>
    <MzText class="map-context-panel__note">先选择一种打开方式；地图打开后，用地图内的返回按钮关闭，再体验另一种方式。小程序不支持此独立地图窗口。</MzText>
    <DemoResult class="map-context-panel__state" :value="{ state: state.state, busy: state.busy, capabilities: state.capabilities }" title="地图状态" :summary="state.busy ? '正在处理，请稍候。' : ({ idle: '尚未打开地图。', opening: '正在打开地图。', ready: '地图窗口已就绪。', working: '正在调整地图。', closing: '正在关闭地图。', closed: '地图已关闭。', error: state.hasContext ? '这次操作未完成；已有地图窗口仍待关闭。' : '这次操作没有完成，请查看下方结果。' })[state.state]" />
    <DemoResult v-if="state.output" class="map-context-panel__result" :value="state.output" title="本次操作" />
    <DemoResult v-if="state.event" class="map-context-panel__event" :value="state.event" title="地图交互记录" summary="这是地图窗口发回的实际事件；地点、视角和事件类型可在开发详情查看。" />
    <MzCollapse v-model="technicalExpanded" :items="[{ value: 'map', title: '地图配置与实现说明', content: '仅使用当前应用的同一个本地封闭地图窗口，不是新的底图服务。地图实际就绪后才设置视角或标记；当前中心、范围和缩放来自地图实例，未提供的旋转／倾斜仍明确不支持。全屏地图内可拖图、缩放、点击标记；父页面按钮不能穿透窗口。授权瓦片与真机效果需使用应用自己的 Key 单独验收。离开本页仅关闭本面板持有的地图，关闭未确认时不当作完成。' }]" />
  </MzView>
</template>
<style lang="scss">@use '@mizar/ui/theme' as theme;.map-context-panel{display:flex;flex-direction:column;gap:20rpx;margin-top:32rpx;padding-top:32rpx;border-top:2rpx solid theme.$color-border;}.map-context-panel__title{font-size:32rpx;font-weight:600;color:theme.$color-text;}.map-context-panel__note,.map-context-panel__state,.map-context-panel__result,.map-context-panel__event{font-size:24rpx;line-height:38rpx;color:theme.$color-text-secondary;}.map-context-panel__actions{display:flex;flex-direction:column;gap:16rpx;}</style>
