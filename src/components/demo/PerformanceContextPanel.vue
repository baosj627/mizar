<script setup lang="ts">
import { createPerformanceContextDemo } from './performance-context-demo.ts';
import DemoResult from './DemoResult.vue';
const page = usePageContext();
const demo = createPerformanceContextDemo(mz, () => page.visible && !page.unloaded, value => { state.value = value; });
const state = ref(demo.snapshot());
const detailsOpen = ref(false);
const status = computed(() => state.value.cleanupUnknown ? '尚未确认结束，请暂勿重开' : state.value.busy ? '正在读取，请稍候' : state.value.contextState?.listening ? '正在持续观察' : state.value.hasContext ? '已准备好，可继续查看' : '选择一项开始体验');
const rate = computed(() => state.value.sample ? `${state.value.sample.callbackRate.toFixed(2)} 次/秒` : '尚无实际样本');
onShow(() => demo.show()); onHide(() => demo.hide()); onUnload(() => demo.dispose()); onUnmounted(() => demo.dispose());
</script>
<template>
  <MzView class="performance-panel">
    <MzText class="performance-panel__eyebrow">应用状态</MzText>
    <MzText class="performance-panel__title">应用性能</MzText>
    <MzText class="performance-panel__note">查看应用的 CPU 与内存使用情况，或持续观察系统显示节奏。这里的回调频率不是画面帧率。</MzText>
    <MzView class="performance-panel__status"><MzText>{{ status }}</MzText></MzView>
    <MzView class="performance-panel__metrics">
      <MzView class="performance-panel__metric"><MzText class="performance-panel__label">系统显示回调频率</MzText><MzText class="performance-panel__rate">{{ rate }}</MzText></MzView>
      <MzView class="performance-panel__metric"><MzText class="performance-panel__label">收到的观察次数</MzText><MzText class="performance-panel__count">{{ state.sampleCount }}</MzText></MzView>
    </MzView>
    <MzView class="performance-panel__actions">
      <MzText class="performance-panel__section-title">查看一次</MzText>
      <MzText class="performance-panel__note">先看看设备支持哪些指标，再查看当前占用；CPU 测量约需1秒。</MzText>
      <MzButton class="performance-panel__capabilities" variant="outline" :disabled="state.busy || state.retired" @tap="demo.readCapabilities()">查看可用指标</MzButton>
      <MzButton class="performance-panel__snapshot" variant="outline" :disabled="state.busy || state.retired" @tap="demo.readSnapshot()">查看 CPU 与内存</MzButton>
      <MzButton class="performance-panel__cpu" variant="outline" :disabled="state.busy || state.retired" @tap="demo.measureCpuUsage()">测量1秒 CPU</MzButton>
      <MzText class="performance-panel__section-title">持续观察</MzText>
      <MzText class="performance-panel__note">开始后，上方次数与回调频率会更新。暂停或离开页面即停止观察。</MzText>
      <MzButton class="performance-panel__start" :disabled="state.busy || state.retired || state.contextState?.listening" @tap="demo.start()">开始观察</MzButton>
      <MzButton class="performance-panel__stop" variant="outline" :disabled="state.busy || !state.contextState?.listening" @tap="demo.stop()">暂停观察</MzButton>
      <MzButton class="performance-panel__close" variant="text" :disabled="state.busy || !state.hasContext" @tap="demo.close()">结束本次体验</MzButton>
      <MzButton class="performance-panel__reset" variant="text" @tap="demo.resetReport()">清空显示结果</MzButton>
    </MzView>
    <MzButton class="performance-panel__details-toggle" variant="text" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起指标说明' : '了解这些指标' }}</MzButton>
    <MzView v-if="detailsOpen" class="performance-panel__details">
      <MzText class="performance-panel__ownership">系统显示回调频率不是 Lynx 渲染 FPS，也不能证明 GPU 已呈现帧。CPU 来自两次系统累计时间和单调时钟，按一个逻辑核归一，多核可超过100%；未知字段保留 null，不当作0。不支持的项目会明确返回 UNSUPPORTED。</MzText>
      <MzText class="performance-panel__ownership">这里只观察当前应用，不自动开始或重开。离页关闭本面板的观察；尚未确认停止时保持等待，不重复移除。清空显示结果不释放配额，也不会重新执行操作。</MzText>
    </MzView>
    <DemoResult v-if="state.capabilities" class="performance-panel__capabilities-result" :value="state.capabilities" title="可用指标" />
    <DemoResult v-if="state.snapshot" class="performance-panel__snapshot-result" :value="state.snapshot" title="当前应用占用" />
    <DemoResult v-if="state.sample" class="performance-panel__sample-result" :value="state.sample" title="显示节奏" />
    <DemoResult v-if="state.output" class="performance-panel__result" :value="state.output" />
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.performance-panel{display:flex;flex-direction:column;gap:24rpx;margin-top:36rpx;padding:40rpx;border-width:2rpx;border-style:solid;border-color:#e7e9ee;border-radius:36rpx;background:#fff;}
.performance-panel__eyebrow{font-size:20rpx;letter-spacing:2rpx;color:#d95765;}.performance-panel__title{font-size:38rpx;font-weight:700;color:theme.$color-text;}
.performance-panel__note,.performance-panel__ownership{font-size:24rpx;line-height:38rpx;color:theme.$color-text-secondary;}.performance-panel__status{padding:16rpx 24rpx;border-radius:20rpx;background:#fff2ee;color:#b8515e;font-size:24rpx;}
.performance-panel__metrics{display:flex;flex-direction:row;flex-wrap:wrap;gap:20rpx;}.performance-panel__metric{flex:1;min-width:240rpx;display:flex;flex-direction:column;gap:16rpx;padding:28rpx;border-radius:24rpx;background:#faf7f6;}.performance-panel__label{font-size:22rpx;color:theme.$color-text-secondary;}.performance-panel__rate,.performance-panel__count{font-size:34rpx;font-weight:600;color:theme.$color-text;}
.performance-panel__actions{display:flex;flex-direction:column;gap:16rpx;}.performance-panel__capabilities-result,.performance-panel__snapshot-result,.performance-panel__sample-result,.performance-panel__result{font-size:22rpx;line-height:36rpx;color:theme.$color-text-secondary;white-space:pre-wrap;overflow-wrap:anywhere;}
.performance-panel__section-title{font-size:26rpx;font-weight:600;line-height:44rpx;color:theme.$color-text;margin-top:12rpx;}.performance-panel__details{display:flex;flex-direction:column;gap:16rpx;}
</style>
