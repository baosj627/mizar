<script setup lang="ts">
import type {WebViewContext} from '@mizar/core';
import DemoResult from './DemoResult.vue';
const busy=ref(false),result=ref<unknown>(null);
const detailsOpen=ref(false);
const tasks=mz.createTaskQueue({concurrency:1,maxPending:0});
let revision=0,context:WebViewContext|undefined,off:(()=>void)|undefined;
async function open(reload=false){
  if(busy.value)return;const own=++revision;busy.value=true;result.value=null;
  try{
    // Retire only this panel's previous exact session before opening another.
    // A full-screen native page legitimately hides its opener during startup.
    const previous=context;context=undefined;off?.();off=undefined;
    if(previous)await previous.close();
    const created=await tasks.submit(task=>mz.createWebViewContext({target:'demo-channel',timeout:30000,signal:task.signal}),{owner:'webview-demo'}).result;
    if(own!==revision){await created.close();return;}context=created;
    off=created.onMessage(message=>{if(own===revision)result.value={...((result.value as object|null)??{}),message};});
    const firstAck=await created.postMessage({channel:'demo.fixed',data:{fixture:'mizar:packaged-channel:v1',network:false}});
    const reloadReceipt=reload?await created.reload({timeout:30000}):undefined;
    const ack=reloadReceipt?await created.postMessage({channel:'demo.fixed',data:{fixture:'mizar:packaged-channel:reloaded',network:false}}):firstAck;
    if(own===revision)result.value={...((result.value as object|null)??{}),ack,...(reloadReceipt?{reload:reloadReceipt,previousAck:firstAck}:{}),source:created.getCapabilities().source};
  }catch(error){if(own===revision)result.value={code:(error as {code?:string}).code??'SYSTEM_ERROR',message:'实际应用内页面或消息通道未完成。'};}
  finally{if(own===revision)busy.value=false;}
}
function retire(){revision++;tasks.releaseOwner('webview-demo');off?.();off=undefined;const old=context;context=undefined;void old?.close().catch(()=>{});busy.value=false;result.value=null;}
function dispose(){retire();tasks.dispose();}
// OS-modal hide is not navigation/unload: closing here cancels our own WKWebView
// presentation before its handshake. Core retains the original page leave guard;
// native source handles real scene background and the user's close button.
onUnload(dispose);onUnmounted(dispose);
</script>
<template>
  <MzView class="webview-panel">
    <MzText class="webview-panel__title">应用内网页</MzText>
    <MzText class="webview-panel__note">打开本应用的示例网页，查看网页与应用之间的消息。点网页顶部的关闭按钮返回，再看接收结果；不会访问外部网址。</MzText>
    <MzButton class="webview-panel__open" :disabled="busy" :loading="busy" @tap="open()">打开示例网页</MzButton>
    <MzText class="webview-panel__note">也可以打开一个示例网页，刷新后再发送消息，查看刷新后的接收结果。</MzText>
    <MzButton class="webview-panel__reload" variant="outline" :disabled="busy" :loading="busy" @tap="open(true)">刷新并接收消息</MzButton>
    <DemoResult v-if="result" class="webview-panel__result" :value="result" />
    <MzButton class="webview-panel__details-toggle" variant="text" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起功能说明' : '了解网页消息' }}</MzButton>
    <MzView v-if="detailsOpen" class="webview-panel__details">
      <MzText class="webview-panel__note">每次点击只打开本应用打包的固定本地页面，发送固定示例消息。刷新只替换这个文档，等待新通道就绪，不打开远程页面。received 只代表通道收到消息，不代表其他业务已完成。</MzText>
      <MzText class="webview-panel__note">H5／微信尚未接入这个 App 消息通道，会明确提示不支持。关闭或离开时只清理本面板创建的网页和监听，不关闭其他页面。</MzText>
    </MzView>
  </MzView>
</template>
<style lang="scss">.webview-panel{display:flex;flex-direction:column;width:100%;box-sizing:border-box;padding:24rpx;border:2rpx solid #f0e9e7;border-radius:24rpx;background:#fff;}.webview-panel__title{width:100%;font-size:32rpx;font-weight:700;}.webview-panel__note{width:100%;font-size:26rpx;color:#77727e;margin-top:14rpx;line-height:40rpx;word-break:break-all;}.webview-panel__open,.webview-panel__reload{width:100%;margin-top:20rpx;}.webview-panel__result{width:100%;font-size:24rpx;line-height:38rpx;white-space:pre-wrap;word-break:break-all;overflow-wrap:anywhere;margin-top:16rpx;color:#55505c;}.webview-panel__details-toggle{margin-top:16rpx;}.webview-panel__details{width:100%;}</style>
