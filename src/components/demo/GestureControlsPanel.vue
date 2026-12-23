<script setup lang="ts">
import type { MzSelectionValue, MzSwipeActionItem, MzTabsItem } from '@mizar/ui';

interface DemoMessage { id: string; title: string; description: string; read: boolean; open: boolean }
function initialMessages(): DemoMessage[] {
  return [
    { id: 'welcome', title: '周末活动通知', description: '来一场说走就走的城市漫游', read: false, open: false },
    { id: 'shared', title: '订单物流提醒', description: '你的包裹已出发，期待好物抵达', read: false, open: false },
  ];
}
const messages = ref<DemoMessage[]>(initialMessages());
const messageActions: MzSwipeActionItem[] = [
  { value: 'read', label: '已读', tone: 'primary' },
  { value: 'delete', label: '删除', tone: 'danger' },
];
const messageFeedback = ref('向左滑动消息，或点击“展开操作”。');
function operateMessage(id: string, action: MzSwipeActionItem) {
  const message = messages.value.find(item => item.id === id);
  if (!message) return;
  if (action.value === 'read') {
    message.read = true;
    messageFeedback.value = '已将“' + message.title + '”标为已读';
  } else if (action.value === 'delete') {
    messages.value = messages.value.filter(item => item.id !== id);
    messageFeedback.value = '已移除“' + message.title + '”，重置可恢复';
  }
}
function resetMessages() {
  messages.value = initialMessages();
  messageFeedback.value = '已恢复两条示例消息';
}
function closeOtherMessages(id: string) {
  messages.value.forEach(item => { if (item.id !== id) item.open = false; });
}

const selectedTab = ref<MzSelectionValue>('shared');
const tabItems: MzTabsItem[] = [
  { value: 'shared', label: '共享页面' },
  { value: 'pending', label: '待开放', disabled: true },
  { value: 'api', label: '统一 API' },
];
const selectedTabLabel = computed(() => tabItems.find(item => item.value === selectedTab.value)?.label ?? '');

const lazyResetKey = ref(0);
const lazyVisible = ref(false);
const exposureCount = ref(0);
const loadCount = ref(0);
const observationUnavailable = ref(false);
const visibilityLabel = computed(() => observationUnavailable.value
  ? '当前环境暂不支持可见区域观察，可重置后重试'
  : lazyVisible.value ? '内容已进入可视区域'
    : exposureCount.value > 0 ? '内容已离开可视区域' : '向下滚动，让内容进入可视区域');
function recordVisibility(visible: boolean) {
  lazyVisible.value = visible;
  observationUnavailable.value = false;
  if (visible) exposureCount.value++;
}
function resetExposure() {
  lazyVisible.value = false;
  exposureCount.value = 0;
  loadCount.value = 0;
  observationUnavailable.value = false;
  lazyResetKey.value++;
}
</script>

<template>
  <MzView class="gesture-controls">
    <MzCard>
      <MzText class="gesture-controls__title">侧滑操作</MzText>
      <MzText class="gesture-controls__hint">向左侧滑体验已读与删除，重置可恢复消息。</MzText>
      <MzView v-for="message in messages" :key="message.id" class="gesture-controls__message">
        <MzSwipeAction v-model="message.open" :actions="messageActions" :height="86" :action-width="68" :label="message.title + '操作'" @open="closeOtherMessages(message.id)" @action="operateMessage(message.id, $event)" @content-tap="messageFeedback = '已选择：' + message.title">
          <MzView class="gesture-controls__message-content" :class="{ 'gesture-controls__message-content--read': message.read }">
            <MzView class="gesture-controls__message-heading">
              <MzText class="gesture-controls__message-title">{{ message.title }}</MzText>
              <MzText class="gesture-controls__message-state">{{ message.read ? '已读' : '未读' }}</MzText>
            </MzView>
            <MzText class="gesture-controls__copy">{{ message.description }}</MzText>
          </MzView>
        </MzSwipeAction>
      </MzView>
      <MzView v-if="messages.length === 0" class="gesture-controls__empty"><MzText class="gesture-controls__copy">演示消息已清空，点击下方按钮即可恢复。</MzText></MzView>
      <MzText class="gesture-controls__feedback" role="status">{{ messageFeedback }}</MzText>
      <MzButton variant="outline" @tap="resetMessages">重置演示消息</MzButton>
    </MzCard>

    <MzCard>
      <MzText class="gesture-controls__title">页签与滑动联动</MzText>
      <MzText class="gesture-controls__hint">点击页签或左右滑动，禁用项自动跳过。</MzText>
      <MzTabsSwiper v-model="selectedTab" :items="tabItems" :height="190" label="共享能力演示">
        <template #item="{ item }">
          <MzView class="gesture-controls__tab-content">
            <MzText class="gesture-controls__tab-title">{{ item.label }}</MzText>
            <MzText class="gesture-controls__copy">{{ item.value === 'shared' ? '一份 Vue 页面，使用 Mz 组件组合交互。' : '业务能力通过 mz.xxx 调用，平台差异由框架处理。' }}</MzText>
            <MzText class="gesture-controls__tab-caption">{{ item.value === 'shared' ? '向左滑动，直接进入“统一 API”' : '向右滑动，直接回到“共享页面”' }}</MzText>
          </MzView>
        </template>
      </MzTabsSwiper>
      <MzText class="gesture-controls__feedback" role="status">当前页签：{{ selectedTabLabel }} · 2 个可用内容页</MzText>
    </MzCard>

    <MzCard>
      <MzText class="gesture-controls__title">曝光与懒加载</MzText>
      <MzText class="gesture-controls__hint">内容进入视区后显示，离开时恢复占位。</MzText>
      <MzText class="gesture-controls__feedback" role="status">{{ visibilityLabel }}</MzText>
      <MzText class="gesture-controls__counter">进入视区 {{ exposureCount }} 次 · 首次加载回调 {{ loadCount }} 次</MzText>
      <MzButton variant="outline" @tap="resetExposure">重置曝光观察</MzButton>
      <MzText class="gesture-controls__hint">重置后重新计数；每轮只触发一次首次加载。</MzText>
      <MzView class="gesture-controls__approach"><MzText class="gesture-controls__copy">继续向下，观察下方区域的曝光状态</MzText></MzView>
      <MzLazyLoad :height="160" :once="false" :reset-key="lazyResetKey" @change="recordVisibility" @load="loadCount++" @unavailable="observationUnavailable = true">
        <template #placeholder><MzView class="gesture-controls__lazy-placeholder"><MzText class="gesture-controls__copy">等待内容进入视区</MzText></MzView></template>
        <MzView class="gesture-controls__lazy-content">
          <MzText class="gesture-controls__tab-title">看见新的风景</MzText>
          <MzText class="gesture-controls__copy">进入视区，开启一段新的灵感旅程。</MzText>
          <MzText class="gesture-controls__tab-caption">本轮已确认 {{ exposureCount }} 次进入视区</MzText>
        </MzView>
      </MzLazyLoad>
      <MzText class="gesture-controls__hint">上下滚动，观察显示状态和计数变化。</MzText>
    </MzCard>
  </MzView>
</template>

<style lang="scss">
@use '@mizar/ui/theme' as theme;
@use './demo-surface' as demo;
.gesture-controls { display: flex; flex-direction: column; gap: demo.$section-gap; min-width: 0; }
.gesture-controls > .mz-card { @include demo.card; }
.gesture-controls__title { @include demo.title; }
.gesture-controls__hint, .gesture-controls__feedback { @include demo.hint; margin-top: 16rpx; margin-bottom: 20rpx; }
.gesture-controls__copy { color: theme.$color-text-secondary; font-size: 26rpx; line-height: 40rpx; }
.gesture-controls__message { margin-top: 24rpx; }
.gesture-controls__message-content { display: flex; flex-direction: column; justify-content: center; width: 100%; height: 100%; padding: 24rpx; box-sizing: border-box; border-radius: 20rpx; background-color: theme.$color-primary-soft; }
.gesture-controls__message-content--read { background-color: theme.$color-surface-muted; }
.gesture-controls__message-heading { display: flex; flex-direction: row; align-items: center; margin-bottom: 8rpx; }
.gesture-controls__message-title { flex: 1; min-width: 0; color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; font-weight: 600; }
.gesture-controls__message-state { flex-shrink: 0; margin-left: 16rpx; color: theme.$color-primary; font-size: 24rpx; line-height: 40rpx; }
.gesture-controls__empty { padding: 40rpx 24rpx; background-color: theme.$color-surface-muted; border-radius: 24rpx; }
.gesture-controls__tab-content, .gesture-controls__lazy-content, .gesture-controls__lazy-placeholder { display: flex; flex-direction: column; justify-content: center; width: 100%; height: 100%; padding: 32rpx; box-sizing: border-box; border-radius: 24rpx; background-color: theme.$color-primary-soft; }
.gesture-controls__tab-title { color: theme.$color-text; font-size: 30rpx; line-height: 44rpx; font-weight: 600; margin-bottom: 16rpx; }
.gesture-controls__tab-caption, .gesture-controls__counter { color: theme.$color-primary; font-size: 24rpx; line-height: 36rpx; margin-top: 16rpx; }
.gesture-controls__counter { margin-bottom: 24rpx; }
.gesture-controls__approach { display: flex; flex-direction: column; justify-content: center; align-items: center; min-height: 160rpx; padding: 28rpx; box-sizing: border-box; }
.gesture-controls__lazy-placeholder { background-color: theme.$color-surface-muted; }
</style>
