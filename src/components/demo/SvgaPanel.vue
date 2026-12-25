<script setup lang="ts">
import type { SvgaContext, SvgaSnapshot, WindowGreyController } from '@mizar/core';
// Self-generated, self-contained SVGA2 vector fixture: 128px, 30fps, 30 real frames.
const fixture = 'eJzjYjXSM9AzEOLjZWBgcBYFERJyCnJKCyS4eHIzqxKL9MpSk0vyi4RSgQoa7IW4ZEFKVEGEFD9YSBVE6DIwMDBoOXIwSknyMjAccBQFEbIMDAucVEGELgPDAscgMS4R3lkzI+1F5Vuz7WQ1Y/rtwHqjuBDmELJGaq28Ax2sua4/hx7WLNn6kB7W8K3nc6SDNQ/d1OhhTcgsM3pYs/eT3TCyhk6BRqckQKcETafsSafChk5F56mTl9Xo45sD9IkbelgDTGn0sAaYbw7SpxSghzXAMo0e1gBL6GFkDZ0CjU5JgE4Jmk7Zk06FDZWKTgBYxGJu';
const page = usePageContext(), animationId = `demo-svga:${page.key}`;
const emit = defineEmits<{ result: [value: unknown]; failure: [error: unknown] }>();
const snapshot = ref<SvgaSnapshot>({ state: 'idle' }), message = ref('');
const busy = computed(() => snapshot.value.state === 'loading');
const playable = computed(() => !!snapshot.value.info && !busy.value && snapshot.value.state !== 'error');
const states: Record<string, string> = { idle: '待加载', loading: '加载中', ready: '已就绪', playing: '播放中', paused: '已暂停', stopped: '已停止', finished: '播放结束', error: '播放失败' };
const playback = computed(() => {
  const { state, frame, info } = snapshot.value;
  const label = states[state] ?? state;
  if (!playable.value || !info) return label;
  return label + ' · ' + (frame === undefined ? '共 ' + info.frames + ' 帧' : '第 ' + (frame + 1) + ' / ' + info.frames + ' 帧') + ' · 素材 ' + info.fps + ' fps';
});
let context: SvgaContext | undefined, grey: WindowGreyController | undefined, retired = false;
const animation = () => context ??= mz.createSvgaContext({ animationId });
function failed(error: unknown) { if (!retired && page.visible) { message.value = String((error as { message?: unknown })?.message ?? error); emit('failure', error); } }
async function run(work: () => Promise<unknown>) { if (retired || !page.visible) return; message.value = ''; try { const value = await work(); if (!retired && page.visible) emit('result', value ?? { state: animation().getState() }); } catch (error) { failed(error); } }
async function load() { await run(() => animation().load({ base64: fixture, loops: 1 })); }
async function choose() {
  let id: string | undefined;
  try { const selection = await mz.chooseFile({ count: 1, extensions: ['svga'] }); id = selection.files[0]?.id; if (id) await run(() => animation().load({ fileId: id!, loops: 1 })); }
  catch (error) { failed(error); } finally { if (id) { try { await mz.releaseFiles({ ids: [id] }); } catch (error) { failed(error); } } }
}
async function enableGrey(enabled: boolean) { await run(() => (grey ??= mz.createWindowGreyController()).setEnabled(enabled)); }
function hide() { void context?.stop().catch(failed); if (grey) { const owner = grey; grey = undefined; void owner.dispose().catch(failed); } }
function dispose() { if (retired) return; retired = true; hide(); }
onHide(hide); onUnload(dispose); onUnmounted(dispose);
</script>
<template><MzView class="svga-panel">
  <MzText class="svga-panel__title">SVGA 动画与窗口灰度</MzText>
  <MzText class="svga-panel__note">首次加载无声示例，之后点「直接重播」即可从头播放当前动画，无需再次加载。素材帧率不是设备实测帧率。</MzText>
  <MzSvga :animation-id="animationId" :height="190" @change="snapshot = $event" @error="failed" />
  <MzText class="svga-panel__note">{{ playback }}</MzText>
  <MzView class="svga-panel__actions">
    <MzButton size="small" :variant="playable ? 'outline' : 'primary'" :disabled="busy" @tap="load">{{ playable ? '重载示例' : '加载示例' }}</MzButton>
    <MzButton size="small" :disabled="!playable" @tap="run(() => animation().play())">直接重播</MzButton>
    <MzButton size="small" variant="outline" :disabled="busy" @tap="choose">选择 SVGA 文件</MzButton>
  </MzView>
  <MzView class="svga-panel__actions">
    <MzButton size="small" variant="text" :disabled="!playable" @tap="run(() => animation().play({ reverse: true }))">倒序播放</MzButton>
    <MzButton size="small" variant="text" :disabled="snapshot.state !== 'playing'" @tap="run(() => animation().pause())">暂停</MzButton>
    <MzButton size="small" variant="text" :disabled="!playable" @tap="run(() => animation().seek({ frame: Math.floor((snapshot.info?.frames ?? 1) / 2) }))">中间帧</MzButton>
    <MzButton size="small" variant="text" :disabled="!playable && !busy" @tap="run(() => animation().stop())">停止</MzButton>
  </MzView>
  <MzView class="svga-panel__swatches"><MzView class="svga-panel__swatch svga-panel__swatch--coral" /><MzView class="svga-panel__swatch svga-panel__swatch--blue" /><MzView class="svga-panel__swatch svga-panel__swatch--violet" /></MzView>
  <MzView class="svga-panel__actions"><MzButton variant="outline" @tap="enableGrey(true)">开启宿主灰度</MzButton><MzButton variant="text" @tap="enableGrey(false)">恢复本入口颜色</MzButton></MzView>
  <MzText class="svga-panel__note">离页后停止播放并恢复颜色。灰度不覆盖系统栏或独立视频表面；H5 体验不代表原生 App 性能。</MzText>
  <MzText v-if="message" class="svga-panel__note" role="alert">{{ message }}</MzText>
</MzView></template>
<style lang="scss">@use '@mizar/ui/theme' as theme;
.svga-panel { display: flex; flex-direction: column; gap: 20rpx; width: 100%; min-width: 0; margin-top: 24rpx; padding-top: 32rpx; border-top: 2rpx solid theme.$color-border;
  &__title { font-size: 32rpx; font-weight: 600; color: theme.$color-text; }
  &__note { font-size: 24rpx; line-height: 38rpx; color: theme.$color-text-secondary; }
  &__actions, &__swatches { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; }
  &__actions .mz-button { width: auto; min-width: 0; }
  &__swatch { width: 88rpx; height: 44rpx; border-radius: 12rpx; &--coral { background: #D83A48; } &--blue { background: #387AF5; } &--violet { background: #9A60D8; } }
}
</style>
