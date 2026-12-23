<script setup lang="ts">
import type { SocketTask } from '@mizar/core';
import DemoResult from './DemoResult.vue';
const detailsOpen = ref(false);
const endpoint = ref('');
const message = ref('你好，Mizar');
const state = ref('未连接');
const result = ref<unknown>(null);
const available = ref(mz.getCapabilities().socket.connect);
const connecting = ref(false);
const sending = ref(false);
const hasSocket = ref(false);
const lifecycle = ref<unknown>(null);
const lifecycleListening = ref(false);
const lifecycleStarting = ref(false);
let lifecycleRevision = 0;
let stopLifecycle: (() => void) | undefined;
const keyboard = useKeyboardInset();
const page = usePageContext();
let socket: SocketTask | undefined;
let revision = 0;
let retired = false;
const entries = ref<unknown[]>([]);
function record(value: unknown) { entries.value = [...entries.value.slice(-19), value]; }
function failure(error: unknown) {
  const value = error as { code?: string };
  result.value = { error: { code: value?.code ?? 'NETWORK_ERROR', message: '连接或消息操作未完成，请检查地址与当前平台限制。' } };
}
function release() { revision++; socket?.dispose(); socket = undefined; hasSocket.value = false; connecting.value = false; sending.value = false; state.value = '已结束'; }
function stopAppEvents() { lifecycleRevision++; stopLifecycle?.(); stopLifecycle = undefined; lifecycleListening.value = false; lifecycleStarting.value = false; }
async function readAppState() {
  const generation = lifecycleRevision;
  try { const value = await mz.getAppState(); if (!retired && page.visible && generation === lifecycleRevision) lifecycle.value = value; }
  catch (error) { if (!retired && page.visible && generation === lifecycleRevision) lifecycle.value = { error: { code: (error as { code?: string })?.code ?? 'SYSTEM_ERROR' } }; }
}
async function listenAppState() {
  if (retired || !page.visible || lifecycleStarting.value || lifecycleListening.value) return;
  const generation = ++lifecycleRevision; lifecycleStarting.value = true;
  try {
    const stop = await mz.onAppStateChange(value => { if (!retired && page.visible && generation === lifecycleRevision) lifecycle.value = value; });
    if (retired || !page.visible || generation !== lifecycleRevision) { stop(); return; }
    stopLifecycle = stop; lifecycleListening.value = true;
  } catch (error) { if (!retired && page.visible && generation === lifecycleRevision) lifecycle.value = { error: { code: (error as { code?: string })?.code ?? 'SYSTEM_ERROR' } }; }
  finally { if (generation === lifecycleRevision) lifecycleStarting.value = false; }
}
function connect() {
  if (retired || !page.visible || connecting.value || socket) return;
  const generation = ++revision;
  connecting.value = true; entries.value = []; result.value = null; state.value = '正在连接';
  try {
    const task = mz.connectSocket({ url: endpoint.value, timeout: 15000 }); socket = task; hasSocket.value = true;
    const active = () => !retired && page.visible && revision === generation && socket === task;
    task.onOpen(value => { if (active()) { connecting.value = false; state.value = '已连接'; record({ type: 'open', protocol: value.protocol }); } });
    task.onMessage(value => {
      if (!active()) return;
      record(typeof value.data === 'string' ? { type: 'message', data: value.data.slice(0, 256) }
        : { type: 'message', bytes: value.data.byteLength, preview: Array.from(new Uint8Array(value.data).slice(0, 32)) });
    });
    task.onError(error => { if (active()) failure(error); });
    task.onClose(value => { if (active()) { socket = undefined; hasSocket.value = false; state.value = '已关闭'; connecting.value = false; sending.value = false; record({ type: 'close', ...value }); task.dispose(); } });
    void task.opened.catch(error => { if (active()) { connecting.value = false; failure(error); } });
  } catch (error) { connecting.value = false; state.value = '未连接'; failure(error); }
}
async function send(binary: boolean) {
  const task = socket, generation = revision;
  if (!task || task.state !== 'open' || retired || sending.value) return;
  sending.value = true;
  try {
    await task.send({ data: binary ? new Uint8Array([0, 1, 2, 255]).buffer : message.value });
    if (socket === task && revision === generation && !retired) result.value = { accepted: true, deliveryConfirmed: false, dataType: binary ? 'binary' : 'text' };
  } catch (error) { if (socket === task && revision === generation && !retired) failure(error); }
  finally { if (revision === generation) sending.value = false; }
}
async function close() {
  const task = socket, generation = revision; if (!task) return;
  try { await task.close({ code: 1000, reason: '用户关闭' }); if (socket === task && revision === generation) state.value = task.state === 'closed' ? '已关闭' : '正在关闭'; }
  catch (error) { if (socket === task && revision === generation && !retired) failure(error); }
}
onShow(() => { available.value = mz.getCapabilities().socket.connect; });
onHide(() => { release(); stopAppEvents(); });
onBeforeUnmount(() => { retired = true; release(); stopAppEvents(); });
</script>
<template>
  <MzCard class="socket-panel" title="与服务实时收发消息" description="输入自己的 WebSocket 服务地址，连接后发送文字或字节数据。">
    <MzText class="socket-panel__hint">点击连接才会联网，消息会发往您输入的服务。请勿发送密码等敏感内容；发送成功不代表对方已收到。</MzText>
    <MzText class="socket-panel__section">1. 连接服务</MzText>
    <MzInput v-model="endpoint" class="socket-panel__endpoint" placeholder="wss://你的服务地址" :disabled="hasSocket" @focus="keyboard.onFocus" @blur="keyboard.onBlur" />
    <MzView class="socket-panel__actions">
      <MzButton class="socket-panel__connect" size="small" :disabled="!available || !endpoint || hasSocket" :loading="connecting" @tap="connect">连接服务</MzButton>
      <MzButton class="socket-panel__close" size="small" variant="outline" :disabled="!hasSocket" @tap="close">正常断开</MzButton>
      <MzButton class="socket-panel__release" size="small" variant="text" :disabled="!hasSocket" @tap="release">结束本次连接</MzButton>
    </MzView>
    <MzText class="socket-panel__state" role="status">{{ available ? state : '当前平台暂不支持实时消息连接' }}</MzText>
    <MzText class="socket-panel__hint">离开页面会结束连接，不自动重连。</MzText>
    <MzText class="socket-panel__section">2. 发送与接收</MzText>
    <MzInput v-model="message" class="socket-panel__message" placeholder="待发送的文字" @focus="keyboard.onFocus" @blur="keyboard.onBlur" />
    <MzView class="socket-panel__actions">
      <MzButton class="socket-panel__send" size="small" :disabled="state !== '已连接' || sending" @tap="send(false)">发送文字</MzButton>
      <MzButton class="socket-panel__binary" size="small" variant="outline" :disabled="state !== '已连接' || sending" @tap="send(true)">发送字节示例</MzButton>
    </MzView>
    <DemoResult v-if="result" class="socket-panel__result" :value="result" title="发送结果" />
    <DemoResult class="socket-panel__events" :value="entries" title="连接与消息记录" :summary="entries.length ? `本次收到 ${entries.length} 条连接或消息记录，最多保留最近 20 条` : '连接服务后，这里显示消息与连接变化'" />
    <MzText class="socket-panel__section">3. 查看应用前后台状态</MzText>
    <MzText class="socket-panel__hint">可读取当前状态，或开始监听变化。切换应用内页面不等于退到后台。</MzText>
    <MzView class="socket-panel__actions">
      <MzButton class="socket-panel__app-read" size="small" variant="outline" @tap="readAppState">查看当前状态</MzButton>
      <MzButton class="socket-panel__app-listen" size="small" variant="outline" :disabled="lifecycleListening || lifecycleStarting" @tap="listenAppState">开始监听</MzButton>
      <MzButton class="socket-panel__app-stop" size="small" variant="text" :disabled="!lifecycleListening && !lifecycleStarting" @tap="stopAppEvents">停止监听</MzButton>
    </MzView>
    <DemoResult v-if="lifecycle" class="socket-panel__lifecycle" :value="lifecycle" title="应用状态" />
    <MzButton variant="text" :aria-expanded="detailsOpen ? 'true' : 'false'" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起连接说明' : '查看连接说明' }}</MzButton>
    <MzText v-if="detailsOpen" class="socket-panel__hint">正式版只允许加密的 wss 地址；开发版可用 ws 连接本机回环地址。微信还需配置合法 socket 域名。状态来自系统生命周期；H5 来源为 document，微信未观察到启动事件时可能返回 unknown。</MzText>
  </MzCard>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.socket-panel { margin-top: 32rpx; }
.socket-panel__hint { font-size: 24rpx; line-height: 40rpx; color: theme.$color-text-secondary; margin-bottom: 24rpx; }
.socket-panel__section { color: theme.$color-text; font-size: 28rpx; font-weight: 600; line-height: 46rpx; margin-top: 16rpx; margin-bottom: 16rpx; }
.socket-panel__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; margin-top: 20rpx; margin-bottom: 20rpx; }
.socket-panel__state { color: theme.$color-primary; font-size: 26rpx; line-height: 44rpx; margin-bottom: 20rpx; }
.socket-panel__result, .socket-panel__events, .socket-panel__lifecycle { margin-top: 20rpx; }
</style>
