<script setup lang="ts">
import type { GestureEvent, MotionContext } from '@mizar/core';
import { createInputKeyboardDemo } from './input-keyboard-demo.ts';
const page = usePageContext(), gestureOutput = ref(''), focusOutput = ref(''), motionOutput = ref(''), gestureListening = ref(false), motionBusy = ref(false), fontScale = ref<number | undefined>(), text = ref('大字号输入不提交数据');
let stopGesture: (() => void) | undefined, motion: MotionContext | undefined, alive = true;
const inputDemo = createInputKeyboardDemo(mz, 'demo-focus-field', value => {
  inputState.value = value;
  const receipt = value.output as { operation?: string; result?: unknown; code?: string } | null;
  if (receipt?.operation === 'input.focus' || receipt?.operation === 'input.blur') focusOutput.value = JSON.stringify(receipt.code ? { code: receipt.code } : receipt.result);
});
const inputState = ref(inputDemo.snapshot());
function record(error: unknown) { return JSON.stringify({ code: (error as { code?: string })?.code ?? 'SYSTEM_ERROR' }); }
function cleanup() { stopGesture?.(); stopGesture = undefined; gestureListening.value = false; motion?.dispose(); motion = undefined; inputDemo.hide(); }
onHide(cleanup); onShow(() => inputDemo.show()); onUnload(() => { alive = false; cleanup(); inputDemo.dispose(); }); onUnmounted(() => { alive = false; cleanup(); inputDemo.dispose(); });
function preview(value: GestureEvent) { if (alive && page.visible) gestureOutput.value = JSON.stringify(value); }
async function observeGesture() { if (stopGesture) { stopGesture(); stopGesture = undefined; gestureListening.value = false; return; } try { stopGesture = await mz.observeGesture({ gestureId: 'demo-normalized-gesture', onError(error) { if (alive && page.visible) gestureOutput.value = record(error); stopGesture = undefined; gestureListening.value = false; } }, preview); gestureListening.value = true; } catch (error) { gestureOutput.value = record(error); } }
async function focus(focused: boolean) { if (!page.visible || !alive) return; focusOutput.value = ''; await inputDemo.focus(focused); }
async function playMotion(direction: 'normal' | 'reverse') { if (motionBusy.value || !page.visible || !alive) return; motionBusy.value = true; motionOutput.value = ''; try { motion ??= mz.createMotionContext({ motionId: 'demo-motion' }); const receipt = await motion.play({ keyframes: [{ opacity: 1, translateX: 0, scale: 1 }, { opacity: .4, translateX: 80, scale: .8 }, { opacity: 1, translateX: 0, scale: 1 }], duration: 1600, direction, easing: 'ease-in-out' }); if (alive && page.visible) motionOutput.value = JSON.stringify(receipt); } catch (error) { if (alive && page.visible) motionOutput.value = record(error); } finally { if (alive) motionBusy.value = false; } }
async function cancelMotion() { try { const receipt = await motion?.cancel(); if (alive && page.visible) motionOutput.value = JSON.stringify(receipt ?? { cancelled: false, phase: 'idle' }); } catch (error) { if (alive && page.visible) motionOutput.value = record(error); } }
async function playAxisMotion() {
  if (motionBusy.value || !page.visible || !alive) return; motionBusy.value = true;
  try {
    motion ??= mz.createMotionContext({ motionId: 'demo-motion' });
    const color = motion.getCapabilities().properties?.includes('backgroundColor');
    const keyframes = [{ scaleX: 1, scaleY: 1, ...(color ? { backgroundColor: '#ffb6a9' } : {}) }, { scaleX: 1.4, scaleY: .7, ...(color ? { backgroundColor: '#b264d4' } : {}) }, { scaleX: 1, scaleY: 1, ...(color ? { backgroundColor: '#ffb6a9' } : {}) }];
    const receipt = await motion.play({ keyframes, duration: 1600, easing: 'ease-in-out' });
    if (alive && page.visible) motionOutput.value = JSON.stringify({ ...receipt, color: !!color });
  } catch (error) { if (alive && page.visible) motionOutput.value = record(error); }
  finally { if (alive) motionBusy.value = false; }
}
async function playTransformMotion(kind: 'rotation' | 'skew') {
  if (motionBusy.value || !page.visible || !alive) return;
  motionBusy.value = true; motionOutput.value = '';
  try {
    motion ??= mz.createMotionContext({ motionId: 'demo-motion' });
    const needed = kind === 'skew' ? ['skewX', 'skewY'] as const : ['rotateX', 'rotateY'] as const;
    const supported = motion.getCapabilities().properties;
    if (!needed.every(property => supported?.includes(property))) throw new MizarError('UNSUPPORTED', 'The actual renderer does not declare these transform axes');
    const keyframes = kind === 'skew'
      ? [{ skewX: 0, skewY: 0 }, { skewX: 20, skewY: -10 }, { skewX: 0, skewY: 0 }]
      : [{ rotateX: 0, rotateY: 0 }, { rotateX: 35, rotateY: -30 }, { rotateX: 0, rotateY: 0 }];
    const receipt = await motion.play({ keyframes, duration: 1600, easing: 'ease-in-out' });
    if (alive && page.visible) motionOutput.value = JSON.stringify({ ...receipt, properties: [...needed], fullCSS3D: false });
  } catch (error) { if (alive && page.visible) motionOutput.value = record(error); }
  finally { if (alive) motionBusy.value = false; }
}
</script>
<template><MzCard class="interaction-controls"><MzText class="interaction-controls__title">手势 · 原生动画 · 可访问输入</MzText><MzText class="interaction-controls__hint">只操作本地 UI。手势来自真实触点和尺寸，长按只认原生回调；动画完成只认原生结束事件。</MzText>
<MzButton class="interaction-controls__gesture-observe" variant="outline" @tap="observeGesture">{{ gestureListening ? '停止 SDK 手势观察' : '开启 SDK 手势观察' }}</MzButton>
<MzGesture gesture-id="demo-normalized-gesture" class="interaction-controls__touchpad"><MzText :font-size="16" :line-height="24">在此轻点、双击、长按或拖动</MzText><MzText :font-size="13" :line-height="20">触屏设备可双指缩放 / 旋转</MzText></MzGesture>
<MzText v-if="gestureOutput" class="interaction-controls__gesture-result" :selectable="true">{{ gestureOutput }}</MzText>
<MzText class="interaction-controls__subtitle">App 原生确认动画</MzText><MzText class="interaction-controls__hint">以当前宿主真实能力为准；完成只认匹配的原生动画事件。H5、小程序不支持。初始 reverse 不代表可反转正在播放的动画。</MzText>
<MzMotion motion-id="demo-motion" class="interaction-controls__motion"><MzText :font-size="18">Mizar</MzText></MzMotion>
<MzView class="interaction-controls__buttons"><MzButton class="interaction-controls__motion-play" variant="outline" :disabled="motionBusy" @tap="playMotion('normal')">启动并等真实完成</MzButton><MzButton class="interaction-controls__motion-reverse" variant="outline" :disabled="motionBusy" @tap="playMotion('reverse')">初始反向播放</MzButton><MzButton class="interaction-controls__motion-cancel" variant="text" @tap="cancelMotion">取消并等原生回调</MzButton></MzView><MzText v-if="motionOutput" class="interaction-controls__motion-result" :selectable="true">{{ motionOutput }}</MzText>
<MzButton class="interaction-controls__motion-axis" variant="outline" :disabled="motionBusy" @tap="playAxisMotion">独立 XY 缩放 · 按能力变色</MzButton>
<MzButton class="interaction-controls__motion-rotation" variant="outline" :disabled="motionBusy" @tap="playTransformMotion('rotation')">独立 XY 旋转 · 原生完成确认</MzButton>
<MzButton class="interaction-controls__motion-skew" variant="outline" :disabled="motionBusy" @tap="playTransformMotion('skew')">iOS 倾斜 · 能力确认后播放</MzButton>
<MzText class="interaction-controls__subtitle">明确字号与真实焦点</MzText><MzText class="interaction-controls__hint">fontScale 是应用显式覆盖，不是系统字号监听。未声明字号的任意 CSS 不推断；输入焦点不等于键盘已展示或读屏已移焦。</MzText><MzView class="interaction-controls__buttons"><MzButton class="interaction-controls__font-default" variant="outline" @tap="fontScale = undefined">恢复原默认字号</MzButton><MzButton class="interaction-controls__font-large" variant="outline" @tap="fontScale = 2">显式 2 倍字号</MzButton></MzView>
<MzConfigProvider class="interaction-controls__fonts" :font-scale="fontScale"><MzText class="interaction-controls__sized-text" :font-size="18" :line-height="28">清晰阅读，控件随明确字号伸展</MzText><MzInput input-id="demo-focus-field" class="interaction-controls__input" v-model="text" aria-label="本地可访问输入" accessibility-label="本地可访问输入" /><MzTextarea class="interaction-controls__textarea" v-model="text" :height="80" aria-label="本地多行输入" accessibility-label="本地多行输入" /><MzButton class="interaction-controls__large-button" accessibility-label="本地演示按钮">字号变化时保持可读与触达，不提交</MzButton></MzConfigProvider>
<MzView class="interaction-controls__buttons"><MzButton class="interaction-controls__focus" variant="outline" :disabled="inputState.busy || inputState.retired" @tap="focus(true)">等待真实聚焦事件</MzButton><MzButton class="interaction-controls__blur" variant="outline" :disabled="inputState.busy || inputState.retired" @tap="focus(false)">等待真实失焦事件</MzButton></MzView><MzText v-if="focusOutput" class="interaction-controls__focus-result" :selectable="true">{{ focusOutput }}</MzText>
<MzText class="interaction-controls__hint">选区按钮先等待这个输入的真实聚焦，再读实际位置；不会打印输入文本。0..1 为 UTF-16 位置，实际长度不足或未知时拒绝设置。H5 键盘只表示 VisualViewport 避让测量，不是硬件键盘证明。</MzText>
<MzView class="interaction-controls__buttons"><MzButton class="interaction-controls__selection-read" variant="outline" :disabled="inputState.busy || inputState.retired" @tap="inputDemo.getSelection()">读取实际输入选区</MzButton><MzButton class="interaction-controls__selection-first" variant="outline" :disabled="inputState.busy || inputState.retired" @tap="inputDemo.selectFirst()">选中 0..1 · 实际回读确认</MzButton><MzButton class="interaction-controls__keyboard-start" variant="outline" :disabled="inputState.busy || inputState.retired || inputState.keyboard.listening" @tap="inputDemo.startKeyboard()">开始观察键盘高度</MzButton><MzButton class="interaction-controls__keyboard-stop" variant="text" :disabled="inputState.busy || inputState.retired" @tap="inputDemo.stopKeyboard()">停止观察键盘高度</MzButton></MzView>
<MzText class="interaction-controls__hint">{{ inputState.keyboard.listening ? '正在监听' : '未监听' }} · {{ inputState.keyboard.events }} 个真实快照</MzText><MzText v-if="inputState.output" class="interaction-controls__selection-result" :selectable="true">{{ JSON.stringify(inputState.output, null, 2) }}</MzText>
<MzText v-if="inputState.keyboard.latest" class="interaction-controls__keyboard-result" :selectable="true">{{ JSON.stringify({ operation: 'onKeyboardHeightChange.event', seq: inputState.keyboard.seq, events: inputState.keyboard.events, result: inputState.keyboard.latest }, null, 2) }}</MzText>
</MzCard></template>
<style lang="scss">@use '@mizar/ui/theme' as theme;.interaction-controls { margin-bottom: 32rpx; }.interaction-controls__title { font-size: 34rpx; line-height: 50rpx; font-weight: 600; color: theme.$color-text; }.interaction-controls__subtitle { margin-top: 36rpx; font-size: 32rpx; line-height: 48rpx; font-weight: 600; }.interaction-controls__hint { margin-top: 16rpx; margin-bottom: 24rpx; font-size: 24rpx; line-height: 40rpx; color: theme.$color-text-secondary; }.interaction-controls__touchpad { height: 360rpx; width: 100%; margin-top: 24rpx; display: flex; flex-direction: column; align-items: center; justify-content: center; background: #fff2f0; border: 2rpx solid #ffc3bc; border-radius: 32rpx; }.interaction-controls__motion { width: 216rpx; height: 128rpx; margin-top: 20rpx; display: flex; align-items: center; justify-content: center; background: #ffb6a9; border-radius: 36rpx; }.interaction-controls__buttons { display: flex; flex-direction: column; gap: 16rpx; margin-top: 20rpx; }.interaction-controls__fonts { gap: 24rpx; margin-top: 28rpx; }.interaction-controls__gesture-result,.interaction-controls__motion-result,.interaction-controls__focus-result,.interaction-controls__selection-result,.interaction-controls__keyboard-result { margin-top: 24rpx; font-size: 24rpx; line-height: 40rpx; color: theme.$color-text-secondary; }</style>
