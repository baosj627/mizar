<script setup lang="ts">
import mark from '../../assets/brand/mizar-mark.png';
import sculpture from '../../assets/brand/mizar-sculpture.png';
const emit = defineEmits<{ result: [value: unknown]; failure: [error: unknown] }>();
const busy = ref(false);
const clearing = ref(false);
const shownToday = ref<boolean | null>(null);
let visible = true;
let retired = false;
let revision = 0;
let statusRevision = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
function clearUpdate() { if (timer !== undefined) clearTimeout(timer); timer = undefined; }
async function refreshToday() {
  const token = ++statusRevision;
  try {
    const shown = await mz.hasShownLaunchScreenToday();
    if (!retired && visible && token === statusRevision) shownToday.value = shown;
  } catch { if (!retired && visible && token === statusRevision) shownToday.value = null; }
}
async function open(mode: 'image' | 'dynamic' | 'daily') {
  if (busy.value || clearing.value || !visible || retired) return;
  const token = ++revision;
  busy.value = true;
  const current = () => !retired && visible && token === revision;
  try {
    const options = mode === 'dynamic'
      ? { presentation: 'content' as const, title: '文案准备更新', description: '2 秒后通过 mz.updateLaunchScreen 更新文案，倒计时不会重置。', image: mark, actionText: '继续', skipText: '稍后', duration: 8000, skipAfter: 1000 }
      : { presentation: 'image' as const, image: sculpture, logo: mark, brandFallback: true, backgroundColor: '#fff5f4', title: '开阳，向新的可能出发', description: '竖屏展示图片，宽屏用品牌 Logo 兜底。', actionText: '进入演示', duration: 8000, skipAfter: 1000 };
    const pending = mode === 'daily' ? mz.showDailyLaunchScreen(options) : mz.showLaunchScreen(options);
    if (mode === 'dynamic') timer = setTimeout(() => {
      timer = undefined;
      if (!current()) return;
      void mz.updateLaunchScreen({ title: '文案已经更新', description: '这是更新后的内容；原有 8 秒期限与跳过门槛保持不变。', skipText: '跳过', actionText: '查看结果' })
        .then(updated => { if (current() && !updated) emit('result', { updated: false }); })
        .catch(error => { if (current()) emit('failure', error); });
    }, 2000);
    const value = await pending;
    if (current()) { emit('result', value); void refreshToday(); }
  } catch (error) { if (current()) emit('failure', error); }
  finally { if (token === revision) { clearUpdate(); busy.value = false; } }
}
async function resetToday() {
  if (busy.value || clearing.value || !visible || retired) return;
  const token = ++revision;
  clearing.value = true;
  try {
    await mz.resetLaunchScreenShownToday();
    if (!retired && visible && token === revision) { emit('result', { reset: true }); void refreshToday(); }
  } catch (error) { if (!retired && visible && token === revision) emit('failure', error); }
  finally { if (token === revision) clearing.value = false; }
}
function close() {
  visible = false;
  revision += 1;
  statusRevision += 1;
  clearUpdate();
  if (busy.value) void mz.hideLaunchScreen().catch(() => {});
  busy.value = clearing.value = false;
}
onMounted(refreshToday);
onHide(close);
onShow(() => { if (!retired) { visible = true; void refreshToday(); } });
onUnload(() => { close(); retired = true; });
onUnmounted(() => { close(); retired = true; });
</script>
<template>
  <MzView class="launch-screen-panel">
    <MzText class="launch-screen-panel__title">可跳过的启动展示层</MzText>
    <MzText class="launch-screen-panel__note">8 秒后自动关闭，1 秒后可跳过；进入按钮只关闭展示并返回原因。图片模式使用当前窗口尺寸适配宽屏。</MzText>
    <MzView class="launch-screen-panel__actions">
      <MzButton class="launch-screen-panel__open" :disabled="busy || clearing" @tap="open('image')">普通展示</MzButton>
      <MzButton class="launch-screen-panel__open" variant="outline" :disabled="busy || clearing" @tap="open('dynamic')">动态改文案</MzButton>
      <MzButton class="launch-screen-panel__open" variant="outline" :disabled="busy || clearing" @tap="open('daily')">每天一次</MzButton>
      <MzButton class="launch-screen-panel__open" variant="outline" :disabled="busy || clearing" @tap="resetToday">重置今天</MzButton>
    </MzView>
    <MzText class="launch-screen-panel__note">{{ shownToday === null ? '每日记录暂不可用' : shownToday ? '今天已展示；再点每天一次将返回 already-shown。' : '今天还没有每日展示记录。' }}</MzText>
    <MzText class="launch-screen-panel__note">这是运行时页面层，不替代系统冷启动图，也不包含广告 SDK。</MzText>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.launch-screen-panel { display: flex; flex-direction: column; margin-top: 36rpx; }
.launch-screen-panel__title { color: theme.$color-text; font-size: 32rpx; line-height: 48rpx; font-weight: 600; }
.launch-screen-panel__note { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 42rpx; margin-top: 16rpx; }
.launch-screen-panel__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; margin-top: 24rpx; }
.launch-screen-panel__open { flex: 1; min-width: 240rpx; }
</style>
