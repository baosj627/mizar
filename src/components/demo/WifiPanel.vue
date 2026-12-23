<script setup lang="ts">
import DemoResult from './DemoResult.vue';
const busy=ref(false),result=ref<unknown>(null),target=ref('');
const detailsOpen=ref(false);
const tasks=mz.createTaskQueue({concurrency:1,maxPending:0});
let revision=0;
async function run(operation:'getWifiCapabilities'|'getWifiJoinCapabilities'|'getConnectedWifi'|'verifyWifiConnection'|'getWifiList'|'scanWifi'){
  if(busy.value)return;const own=++revision;busy.value=true;result.value=null;
  const ssid=target.value;
  try{const value=await tasks.submit<unknown>(task=>operation==='getWifiCapabilities'?mz.getWifiCapabilities():operation==='getWifiJoinCapabilities'?mz.getWifiJoinCapabilities():operation==='verifyWifiConnection'?mz.verifyWifiConnection({ssid,timeout:10000,signal:task.signal}):mz[operation]({timeout:10000,signal:task.signal}),{owner:'wifi-demo'}).result;if(own===revision)result.value=value;}
  catch(error){if(own===revision)result.value={code:(error as {code?:string}).code??'NETWORK_ERROR',message:'本次 Wi-Fi 操作未完成；不会自动申请权限或切换连接。'};}
  finally{if(own===revision)busy.value=false;}
}
function retire(){revision++;tasks.releaseOwner('wifi-demo');busy.value=false;result.value=null;target.value='';}
function dispose(){retire();tasks.dispose();}
onHide(retire);onUnload(dispose);onUnmounted(dispose);
</script>
<template>
  <MzView class="wifi-panel">
    <MzText class="wifi-panel__title">Wi-Fi 信息</MzText>
    <MzText class="wifi-panel__note">只查询，不加入或切换 Wi-Fi，也不会自动申请权限。</MzText>
    <MzView class="wifi-panel__primary"><MzButton :disabled="busy" @tap="run('getConnectedWifi')">当前 Wi-Fi</MzButton></MzView>
    <MzText class="wifi-panel__section-title">附近的网络</MzText>
    <MzText class="wifi-panel__note">先查看系统记录的网络。刷新会请求系统扫描，不保证得到新的列表；未授权时只提示，不代为申请。</MzText>
    <MzView class="wifi-panel__actions">
      <MzButton :disabled="busy" variant="text" @tap="run('getWifiList')">最近发现</MzButton>
      <MzButton :disabled="busy" variant="text" @tap="run('scanWifi')">刷新附近</MzButton>
    </MzView>
    <MzText class="wifi-panel__section-title">核对一个 Wi-Fi</MzText>
    <MzText class="wifi-panel__note">输入名称，查看当前是否连接到它。不加入该网络，也不探测互联网。</MzText>
    <MzInput v-model="target" class="wifi-panel__target" :disabled="busy" :maxlength="32" placeholder="输入要核对的 Wi-Fi 名称" accessibility-label="要核对的 Wi-Fi 名称" />
    <MzView class="wifi-panel__verify-action"><MzButton class="wifi-panel__verify" :disabled="busy || !target" variant="text" @tap="run('verifyWifiConnection')">核对连接</MzButton></MzView>
    <DemoResult v-if="result" class="wifi-panel__result" :value="result" />
    <MzButton class="wifi-panel__details-toggle" variant="text" :aria-expanded="detailsOpen ? 'true' : 'false'" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起更多' : '更多工具' }}</MzButton>
    <MzView v-if="detailsOpen" class="wifi-panel__details">
      <MzView class="wifi-panel__actions">
        <MzButton :disabled="busy" variant="text" @tap="run('getWifiCapabilities')">可用功能</MzButton>
        <MzButton class="wifi-panel__join-capabilities" :disabled="busy" variant="text" @tap="run('getWifiJoinCapabilities')">连接方式</MzButton>
      </MzView>
      <MzText class="wifi-panel__note">查询连接方式会显示真实可用的模式与 WPA3 支持，不会启动连接流程。最近发现来自系统缓存，扫描结果由系统决定，不代表本应用独占的射频扫描。</MzText>
      <MzText class="wifi-panel__note">信息只在本页展示，离页清空。iOS 信息为空可能是系统隐私限制，不代表未联网。各平台只返回真实支持的信息；不支持会明确提示，不用空值冒充结果。</MzText>
    </MzView>
  </MzView>
</template>
<style lang="scss">
// Every selector stays in this panel's unique namespace. Taro's recursive
// templates do not forward Vue data-v scope attributes to these native nodes.
// Design lengths use Mizar's shared 750-unit rpx scale.
.wifi-panel { display: flex; flex-direction: column; width: 100%; min-width: 0; box-sizing: border-box; margin-top: 32rpx; padding: 24rpx; border: 2rpx solid #f0e9e7; border-radius: 24rpx; background: #fff; }
.wifi-panel__title { width: 100%; font-size: 32rpx; line-height: 48rpx; font-weight: 700; }
.wifi-panel__note { width: 100%; font-size: 26rpx; color: #77727e; margin-top: 16rpx; line-height: 44rpx; }
.wifi-panel__section-title { width: 100%; font-size: 26rpx; font-weight: 600; line-height: 44rpx; margin-top: 32rpx; color: #55505c; }
.wifi-panel__primary { display: flex; flex-direction: row; margin-top: 24rpx; }
.wifi-panel__primary > .mz-button { width: auto; min-height: 88rpx; font-size: 28rpx; padding: 20rpx 32rpx; }
.wifi-panel__actions { display: flex; flex-direction: row; flex-wrap: wrap; width: 100%; margin-top: 20rpx; gap: 16rpx; }
.wifi-panel__actions > .mz-button { width: auto; min-width: 0; max-width: 100%; flex-grow: 1; flex-basis: 224rpx; min-height: 88rpx; font-size: 28rpx; padding: 20rpx 16rpx; background-color: #f4f5f7; }
.wifi-panel__target { width: 100%; min-width: 0; max-width: 100%; margin-top: 24rpx; }
.wifi-panel__verify-action { display: flex; flex-direction: row; width: 256rpx; max-width: 100%; margin-top: 20rpx; }
.wifi-panel__verify { width: 100%; min-width: 0; max-width: 100%; min-height: 88rpx; border-radius: 24rpx; font-size: 28rpx; background-color: #f4f5f7; }
.wifi-panel__result { width: 100%; min-width: 0; font-size: 24rpx; line-height: 40rpx; white-space: pre-wrap; word-break: break-all; overflow-wrap: anywhere; margin-top: 24rpx; color: #55505c; }
.wifi-panel__details-toggle.mz-button { width: auto; min-height: 88rpx; font-size: 28rpx; align-self: flex-start; margin-top: 8rpx; }
.wifi-panel__details { display: flex; flex-direction: column; width: 100%; min-width: 0; }
</style>
