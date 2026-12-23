<script setup lang="ts">
import type { MapSelection } from '@mizar/core';
const emit=defineEmits<{result:[value:unknown];failure:[error:unknown]}>();
const sdkKey=ref(''),point=ref<MapSelection|null>(null),busy=ref(false);let closed=false;
const tasks=mz.createTaskQueue({concurrency:1});
async function run(){if(busy.value||closed)return;busy.value=true;try{
  mz.configureMap({provider:'tianditu',sdkKey:sdkKey.value});
  const value=await tasks.submit(context=>mz.chooseLocation({title:'选择位置',timeout:180000,signal:context.signal}),{owner:'demo-map'}).result;
  if(!closed){point.value=value;emit('result',value);}
}catch(error){if(!closed)emit('failure',error);}finally{busy.value=false;}}
function openPoint(){if(!point.value)return;const value=point.value;void executeOpen(value);}
async function executeOpen(value:MapSelection){if(busy.value||closed)return;busy.value=true;try{const result=await tasks.submit(context=>mz.openLocation({latitude:value.latitude,longitude:value.longitude,coordinateSystem:value.coordinateSystem,name:value.name,address:value.address,signal:context.signal}),{owner:'demo-map'}).result;if(!closed)emit('result',result);}catch(error){if(!closed)emit('failure',error);}finally{busy.value=false;}}
function dispose(){if(closed)return;closed=true;sdkKey.value='';tasks.dispose();}onUnload(dispose);onUnmounted(dispose);
</script>
<template><MzView class="map-panel"><MzText class="map-panel__title">地图选点</MzText><MzText class="map-panel__note">App/H5 使用本地地图页与天地图；请填自己的浏览器 SDK Key，仅在内存使用。微信走官方选点，不需要这里的 Key。地图加载成功后才可确认。</MzText><MzInput v-model="sdkKey" placeholder="自己的天地图浏览器 SDK Key（不保存）" :disabled="busy" /><MzView class="map-panel__actions"><MzButton :disabled="busy" @tap="run()">打开地图选点</MzButton><MzButton variant="outline" :disabled="busy || !point" @tap="openPoint">查看选中的位置</MzButton><MzButton variant="text" :disabled="busy" @tap="emit('result',mz.getMapCapabilities())">地图能力</MzButton></MzView></MzView></template>
<style lang="scss">@use '@mizar/ui/theme' as theme;.map-panel{display:flex;flex-direction:column;gap:20rpx;margin-top:24rpx;padding-top:32rpx;border-top:2rpx solid theme.$color-border;}.map-panel__title{font-size:32rpx;font-weight:600;color:theme.$color-text;}.map-panel__note{font-size:24rpx;line-height:38rpx;color:theme.$color-text-secondary;}.map-panel__actions{display:flex;flex-direction:row;flex-wrap:wrap;gap:16rpx;}</style>
