<script setup lang="ts">
import { createDiagnosticsDemo } from './diagnostics-demo.ts';
import type { DiagnosticsSnapshot } from './diagnostics-demo.ts';
import DemoResult from './DemoResult.vue';
const technicalExpanded = ref<(string | number)[]>([]);
const moreOpen = ref(false);
const props = defineProps<{ disabled?: boolean }>();
const state = ref<DiagnosticsSnapshot>(); let retired = false;
const controller = createDiagnosticsDemo(mz, value => { if (!retired) state.value = value; });
state.value = controller.snapshot();
const blocked = computed(() => !!props.disabled || !state.value || state.value.busy || state.value.hidden || state.value.retired);
function dispose() { retired = true; controller.dispose(); }
onShow(controller.show); onHide(controller.hide); onUnload(dispose); onUnmounted(dispose);
</script>
<template><MzCard v-if="state" class="diagnostics-panel">
  <MzText class="diagnostics-panel__title">内存提醒</MzText>
  <MzText class="diagnostics-panel__hint">只接收系统提醒，不主动制造告警。</MzText>
  <MzView class="diagnostics-panel__actions"><MzButton class="diagnostics-panel__capabilities" variant="outline" :disabled="blocked" @tap="controller.capabilities">检查支持</MzButton><MzButton class="diagnostics-panel__start" :disabled="blocked || state.subscribed || !state.capabilities?.subscribe" @tap="controller.start">开始监听</MzButton></MzView>
  <MzView class="diagnostics-panel__actions diagnostics-panel__tools"><MzButton class="diagnostics-panel__stop" variant="text" :disabled="blocked || !state.subscribed" @tap="controller.stop">停止监听</MzButton><MzButton class="diagnostics-panel__stop-receipt" variant="text" :disabled="!!disabled || state.hidden || state.retired || state.state !== 'unknown'" @tap="controller.inspectStopReceipt">停止结果</MzButton></MzView>
  <MzText class="diagnostics-panel__hint">{{ ({ idle: '尚未开始监听。', starting: '正在开始监听。', listening: '正在监听系统提醒。', stopping: '正在停止监听。', stopped: '监听已停止。', unknown: '停止是否生效尚未确认；保留原订阅，暂勿重复开启。' })[state.state] }} 已收到 {{ state.observedEvents }} 次提醒。</MzText>
  <MzText v-if="state.capabilities && !state.capabilities.subscribe" class="diagnostics-panel__hint">当前环境不支持这组内存提醒，不能开启监听。</MzText>
  <DemoResult class="diagnostics-panel__state" :value="{ state: state.state, busy: state.busy, source: state.source, observedEvents: state.observedEvents, capabilities: state.capabilities, lastEvent: state.lastEvent }" title="监听记录" summary="这里只记录本面板收到的系统事件，不估算内存用量。" />
  <MzButton class="diagnostics-panel__more-toggle" variant="text" :aria-expanded="moreOpen ? 'true' : 'false'" @tap="moreOpen = !moreOpen">{{ moreOpen ? '收起更多' : '更多工具' }}</MzButton>
  <MzView v-if="moreOpen" class="diagnostics-panel__more">
    <MzView class="diagnostics-panel__actions diagnostics-panel__tools"><MzButton class="diagnostics-panel__catalog" variant="text" :disabled="blocked" @tap="controller.catalog">注册模块</MzButton><MzButton class="diagnostics-panel__app-info" variant="text" :disabled="blocked" @tap="controller.appInfo">应用插件</MzButton></MzView>
    <MzText class="diagnostics-panel__hint">模块查询不执行插件动作。先检查是否支持，再开始监听；系统发出内存提醒时会更新次数。没有收到提醒不代表内存没有压力。</MzText>
  </MzView>
  <DemoResult v-if="state.output" class="diagnostics-panel__result" :value="state.output" title="本次操作" />
  <MzCollapse v-model="technicalExpanded" :items="[{ value: 'diagnostics', title: '平台差异与停止说明', content: '操作只由按钮触发，不自动订阅，不制造系统告警，也不伪造内存字节、FPS 或 CPU 数值。Android 34 及以上不再发送这组内存压力回调；进入后台不是告警。iOS 不提供数值等级时返回 null，不当作零。离开只解除本面板的原订阅；实际解除失败时保留来源和占用，状态仍为未确认。查看停止结果只检查原回执，不重复原生解除。模块信息来自当前运行实例的公开注册目录和 app-info 插件，不加载商业 SDK。' }]" />
</MzCard></template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.diagnostics-panel { margin-top: 36rpx; }
.diagnostics-panel__title { font-size: 32rpx; line-height: 50rpx; font-weight: 600; color: theme.$color-text; }
.diagnostics-panel__hint { margin-top: 16rpx; font-size: 24rpx; line-height: 42rpx; color: theme.$color-text-secondary; }
.diagnostics-panel__state, .diagnostics-panel__result { margin-top: 20rpx; font-size: 22rpx; line-height: 40rpx; white-space: pre-wrap; word-break: break-all; color: theme.$color-text-secondary; }
.diagnostics-panel__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; margin-top: 20rpx; }
.diagnostics-panel__actions > .mz-button { width: auto; min-width: 0; max-width: 100%; flex-grow: 1; flex-basis: 224rpx; min-height: 88rpx; padding: 20rpx 16rpx; font-size: 28rpx; }
.diagnostics-panel__tools > .mz-button { background-color: theme.$color-surface-muted; }
.diagnostics-panel__more-toggle.mz-button { width: auto; min-height: 88rpx; font-size: 28rpx; align-self: flex-start; margin-top: 8rpx; }
.diagnostics-panel__more { display: flex; flex-direction: column; min-width: 0; }
</style>
