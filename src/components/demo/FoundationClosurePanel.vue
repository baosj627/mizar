<script setup lang="ts">
import { describeDetailError } from '../../detail-result.ts';
import type { MizarError as MizarErrorType } from '@mizar/core';
import DemoResult from './DemoResult.vue';
const technicalExpanded = ref<(string | number)[]>([]);
const moreOpen = ref(false);
const page = usePageContext();
const lifetime = mz.createTaskQueue({ concurrency: 1, maxPending: 0 });
const nodeId = ('foundation-' + page.key).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 96);
const result = ref<unknown>(null), xmlResult = ref<unknown>(null), channelResult = ref<unknown>(null);
const capabilities = ref<Record<string, boolean>>({});
const events = ref(0), observed = ref(false), intercepting = ref(false);
let retired = false, generation = 0, stopNode: (() => void) | undefined, stopMedia: (() => void) | undefined, stopInterceptor: (() => void) | undefined;
let channel: ReturnType<typeof mz.getOpenerEventChannel>;
const owned = () => !retired && !lifetime.getStats().disposed;
const alive = () => owned() && page.visible;
function refresh() {
  if (!alive()) return;
  capabilities.value = Object.fromEntries(['parseXML', 'serializeXML', 'measureNode', 'observeNode', 'observeMediaQuery', 'getAppBaseInfo', 'openPage', 'getOpenerEventChannel', 'selectionFeedback', 'notificationFeedback'].map(name => [name, mz.canIUse(name)]));
}
function stopObservers() { generation++; stopNode?.(); stopMedia?.(); stopNode = stopMedia = undefined; observed.value = false; stopInterceptor?.(); stopInterceptor = undefined; intercepting.value = false; }
async function measure() {
  if (!alive()) return; const revision = generation;
  try { const value = await mz.measureNode({ nodeId }); if (alive() && revision === generation) result.value = value; }
  catch (error) { if (alive() && revision === generation) result.value = describeDetailError(error); }
  finally { refresh(); }
}
async function observe() {
  if (!alive() || observed.value) return; const revision = ++generation; events.value = 0;
  const onError = (error: MizarErrorType) => { if (alive() && revision === generation) { result.value = describeDetailError(error); observed.value = false; } };
  try {
    const stop = await mz.observeNode({ nodeId, thresholds: [0, .5, 1], onError }, value => { if (alive() && revision === generation) { result.value = value; events.value++; } });
    if (!alive() || revision !== generation) { stop(); return; } stopNode = stop; observed.value = true;
  } catch (error) { onError(error as MizarErrorType); }
}
async function media() {
  if (!alive()) return; stopMedia?.(); stopMedia = undefined; const revision = generation;
  try {
    const stop = await mz.observeMediaQuery({ nodeId, minWidth: 480, onError: error => { if (alive() && revision === generation) result.value = describeDetailError(error); } }, value => { if (alive() && revision === generation) result.value = value; });
    if (!alive() || revision !== generation) { stop(); return; } stopMedia = stop;
  } catch (error) { if (alive() && revision === generation) result.value = describeDetailError(error); }
}
function xml() {
  if (!alive()) return;
  try { const input = '<root xmlns="urn:mizar" label="开阳">before<item id="1"/><![CDATA[<星>]]><!--本地--></root>'; const parsed = mz.parseXML(input); xmlResult.value = { parsed, serialized: mz.serializeXML(parsed) }; }
  catch (error) { xmlResult.value = describeDetailError(error); }
}
function interceptor() {
  if (!alive()) return; stopInterceptor?.();
  stopInterceptor = mz.addInterceptor('getAppBaseInfo', { invoke: metadata => { if (owned()) result.value = { phase: 'invoke', metadata }; }, complete: metadata => { if (owned()) result.value = { phase: 'complete', metadata }; } }); intercepting.value = true;
}
async function observedApi() { if (!alive()) return; try { await mz.getAppBaseInfo(); } catch (error) { if (alive()) result.value = describeDetailError(error); } }
async function openChannel() {
  if (!alive()) return; channel?.close(); channel = null;
  try {
    const value = await mz.openPage({ url: '/pages/detail?id=device&channelSample=1', sourceKey: page.key, events: { reply: value => { if (owned()) channelResult.value = value; } } });
    if (!owned()) { value.eventChannel.close(); return; } channel = value.eventChannel;
  } catch (error) { if (owned()) channelResult.value = describeDetailError(error); }
}
async function reply() {
  if (!alive()) return;
  try { const current = mz.getOpenerEventChannel({ pageKey: page.key }); if (!current) { channelResult.value = { note: '当前页面没有 opener 通道' }; return; } channelResult.value = { deliveredToListeners: await current.emit('reply', { message: '页面专属回传', from: page.key }) }; }
  catch (error) { if (alive()) channelResult.value = describeDetailError(error); }
}
onShow(refresh);
onHide(stopObservers);
onBeforeUnmount(() => { retired = true; stopObservers(); channel?.close(); lifetime.dispose(); });
</script>
<template>
  <MzCard class="foundation-panel" title="页面测量与通信" description="测量下方区域，监听布局变化，或在两个页面之间回传内容。不联网、不自动申请权限、不上传结果。">
    <MzNode :node-id="nodeId" class="foundation-panel__node" @unavailable="error => result = describeDetailError(error)">
      <MzText class="foundation-panel__node-text">试着测量这块区域</MzText><MzText class="foundation-panel__node-text">滚动后可观察布局相交变化；这不是遮挡检测。</MzText>
    </MzNode>
    <MzView class="foundation-panel__actions">
      <MzButton class="foundation-panel__measure" size="small" @tap="measure">测量这块区域</MzButton>
      <MzButton class="foundation-panel__observe" size="small" variant="outline" :disabled="observed" @tap="observe">监听布局</MzButton>
      <MzButton class="foundation-panel__media" size="small" variant="outline" @tap="media">监听页面宽度</MzButton>
      <MzButton class="foundation-panel__stop" size="small" variant="text" @tap="stopObservers">停止监听与观察</MzButton>
    </MzView>
    <MzText class="foundation-panel__state">{{ observed ? '正在监听布局' : '尚未监听布局' }} · 已收到 {{ events }} 次布局通知</MzText>
    <MzText v-if="intercepting" class="foundation-panel__state">正在观察调用，可随时停止。</MzText>
    <DemoResult v-if="result" class="foundation-panel__result" :value="result" title="测量与观察结果" />
    <MzText class="foundation-panel__section-title">页面通信</MzText>
    <MzText class="foundation-panel__state">页面通信：打开另一个示例页，再从新页面回传一条内容。</MzText>
    <MzView class="foundation-panel__actions">
      <MzButton v-if="page.query.channelSample !== '1'" class="foundation-panel__open-channel" size="small" variant="outline" :disabled="!capabilities.openPage" @tap="openChannel">打开通信示例页</MzButton>
      <MzButton v-else class="foundation-panel__reply" size="small" variant="outline" :disabled="!capabilities.getOpenerEventChannel" @tap="reply">回传示例内容</MzButton>
    </MzView>
    <DemoResult v-if="channelResult" class="foundation-panel__channel-result" :value="channelResult" title="页面通信结果" />
    <MzButton class="foundation-panel__more" size="small" variant="text" :aria-expanded="moreOpen ? 'true' : 'false'" @tap="moreOpen = !moreOpen">{{ moreOpen ? '收起开发选项' : '更多开发选项' }}</MzButton>
    <MzView v-if="moreOpen" class="foundation-panel__details">
      <MzText class="foundation-panel__section-title">调用观察与文本转换</MzText>
      <MzText class="foundation-panel__state">先开始观察，再执行一次示例，查看调用过程。</MzText>
      <MzView class="foundation-panel__actions">
        <MzButton class="foundation-panel__interceptor" size="small" variant="outline" :disabled="intercepting" @tap="interceptor">开始观察调用</MzButton>
        <MzButton class="foundation-panel__api" size="small" variant="outline" @tap="observedApi">执行示例调用</MzButton>
        <MzButton class="foundation-panel__xml" size="small" variant="outline" @tap="xml">XML 转换</MzButton>
        <MzButton class="foundation-panel__refresh" size="small" variant="text" @tap="refresh">检查支持情况</MzButton>
      </MzView>
      <DemoResult class="foundation-panel__capabilities" :value="capabilities" title="当前支持情况" summary="按当前运行环境的能力声明展示；不支持的功能不会用模拟结果替代。" />
    </MzView>
    <DemoResult v-if="xmlResult" class="foundation-panel__xml-result" :value="xmlResult" title="XML 转换结果" />
    <MzCollapse v-model="technicalExpanded" :items="[{ value: 'foundation', title: '测量与通信说明', content: '测量针对上方实际节点；布局相交监听使用 0、50%、100% 阈值，不能判断其他视图是否遮挡。页面宽度监听比较所属页面是否达到 480 像素。调用观察只观察 getAppBaseInfo 的开始与结束；XML 示例使用固定本地文本。页面回传只走当前页面拥有的通道，返回监听器数量不等于业务处理完成；没有来源通道时不会伪造送达。隐藏页面时停止自己的观察，离开时关闭本页通道。' }]" />
  </MzCard>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.foundation-panel { margin-top: 36rpx; }
.foundation-panel .mz-button { width: auto; max-width: 100%; min-width: 0; min-height: 88rpx; padding: 20rpx 28rpx; align-self: flex-start; flex-shrink: 1; font-size: 28rpx; line-height: 44rpx; }
.foundation-panel .mz-button__label { font-size: 28rpx; line-height: 44rpx; }
.foundation-panel__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; margin-top: 20rpx; min-width: 0; }
.foundation-panel__section-title { font-size: 28rpx; line-height: 44rpx; font-weight: 600; color: theme.$color-text; margin-top: 28rpx; }
.foundation-panel__state { margin-top: 16rpx; color: theme.$color-text-secondary; }
.foundation-panel__more { margin-top: 16rpx; }
.foundation-panel__details { display: flex; flex-direction: column; min-width: 0; padding: 0 24rpx 24rpx; border-radius: 24rpx; background-color: theme.$color-surface-muted; }
.foundation-panel__node { padding: 36rpx; margin-top: 24rpx; background-color: theme.$color-primary-soft; border-radius: 24rpx; min-height: 200rpx; }
.foundation-panel__node-text, .foundation-panel__state { font-size: 24rpx; line-height: 42rpx; }
.foundation-panel__capabilities, .foundation-panel__result, .foundation-panel__xml-result, .foundation-panel__channel-result { margin-top: 16rpx; }
</style>
