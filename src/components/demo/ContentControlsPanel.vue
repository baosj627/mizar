<script setup lang="ts">
import type { MzTableSort } from '@mizar/ui';
const notice = ref(true);
const marqueePaused = ref(false);
const marqueeShort = ref(false);
const marqueeState = ref('长通知可以暂停查看');
function measuredNotice(value: { viewportWidth: number; textWidth: number; overflow: boolean }) { marqueeState.value = value.overflow ? '长通知 · 可暂停查看' : '短通知 · 完整显示'; }
const countdown = ref<{ start(): void; pause(): void; reset(): void }>();
const counter = ref<{ start(): void; pause(): void; reset(): void }>();
const code = ref('');
const codeState = ref('请输入 6 位验证码');
const verification = ref<{ start(): void; reset(): void }>();
const verificationState = ref('体验 5 秒冷却倒计时');
const amount = ref('');
const amountState = ref('输入演示数字');
const readMore = ref(false);
const selected = ref('尚未选择');
const sort = ref<MzTableSort | null>(null);
const rowLabel = ref('点击列标题排序、点击行查看内容');
const loading = ref<'more' | 'loading' | 'finished' | 'error'>('more');
const tiles = [{ value: 'pages', label: '页面', description: '共享源码' }, { value: 'api', label: 'API', description: 'mz 统一入口' }, { value: 'sdk', label: 'SDK', description: '按需接入' }];
const columns = [{ key: 'name', title: '能力', sortable: true }, { key: 'count', title: '演示数量', sortable: true }];
const rows = [{ name: '组件', count: 8 }, { name: '页面', count: 2 }, { name: '主题', count: 3 }];
const events = [{ title: '整理行囊', content: '带上相机，记录沿途的美好。', time: '09:00', status: 'success' as const }, { title: '出发去海边', content: '下一站，迎着微风看日落。', time: '09:30', status: 'active' as const }];
</script>
<template>
  <MzView class="content-controls">
    <MzCard><MzView class="content-controls__profile"><MzAvatar text="开阳" alt="开阳文字头像" size="88rpx" /><MzView class="content-controls__profile-copy"><MzText class="content-controls__title">内容与数据</MzText><MzText class="content-controls__hint">把轻盈的组件组合成日常页面</MzText></MzView></MzView><MzGrid :items="tiles" @select="selected = $event.label" /><MzText class="content-controls__hint">{{ selected }}</MzText></MzCard>
    <MzCard><MzText class="content-controls__title">消息提示</MzText><MzNoticeBar v-model:show="notice" text="周末出游计划已准备好，记得带上好心情。" closable /><MzButton v-if="!notice" variant="text" @tap="notice = true">重新显示通知</MzButton><MzText class="content-controls__hint">滚动通知</MzText><MzNoticeBar mode="horizontal" :text="marqueeShort ? '今日天气晴朗' : '周末灵感清单：逛一场市集，喝一杯手冲咖啡，再去海边等日落。把每一个普通的日子，过成值得收藏的小美好。'" :paused="marqueePaused" :speed="40" @measure="measuredNotice" @unavailable="marqueeState = '暂时无法展示滚动通知'" /><MzView class="content-controls__actions"><MzButton size="small" variant="outline" @tap="marqueePaused = !marqueePaused">{{ marqueePaused ? '继续横向通知' : '暂停横向通知' }}</MzButton><MzButton size="small" variant="outline" @tap="marqueeShort = !marqueeShort">{{ marqueeShort ? '切换长通知' : '切换短通知' }}</MzButton></MzView><MzText class="content-controls__hint">{{ marqueeState }}</MzText></MzCard>
    <MzCard><MzText class="content-controls__title">长内容展开</MzText><MzReadMore v-model="readMore" :collapsed-height="66"><MzText class="content-controls__copy">清晨的街角有刚出炉的面包香，午后的微风吹过树叶，傍晚的海面映着温柔的橘色。生活不一定要赶路，偶尔停下来看看，会发现许多值得收藏的小美好。把这些片刻记录下来，让平凡的日子也充满期待。</MzText></MzReadMore></MzCard>
    <MzCard><MzText class="content-controls__title">事件时间线</MzText><MzTimeline :items="events" /></MzCard>
    <MzCard><MzText class="content-controls__title">数据表格</MzText><MzTable v-model:sort="sort" :columns="columns" :rows="rows" striped @row-tap="rowLabel = String($event.name) + '：' + String($event.count)" /><MzText class="content-controls__hint">{{ rowLabel }}</MzText></MzCard>
    <MzCard><MzText class="content-controls__title">列表尾部状态</MzText><MzLoadMore :status="loading" @load="loading = 'finished'" @retry="loading = 'more'" /><MzView class="content-controls__actions"><MzButton size="small" :variant="loading === 'more' ? 'primary' : 'outline'" @tap="loading = 'more'">可加载</MzButton><MzButton size="small" :variant="loading === 'loading' ? 'primary' : 'outline'" @tap="loading = 'loading'">加载中</MzButton><MzButton size="small" :variant="loading === 'finished' ? 'primary' : 'outline'" @tap="loading = 'finished'">已完成</MzButton><MzButton size="small" :variant="loading === 'error' ? 'primary' : 'outline'" @tap="loading = 'error'">失败状态</MzButton></MzView></MzCard>
    <MzCard><MzText class="content-controls__title">时间与数字动效</MzText><MzCountdown ref="countdown" :time="60000" :auto-start="false" /><MzCountTo ref="counter" :end-value="1280" :duration="1500" :autoplay="false" /><MzView class="content-controls__actions"><MzButton size="small" variant="outline" @tap="countdown?.start(); counter?.start()">开始</MzButton><MzButton size="small" variant="outline" @tap="countdown?.pause(); counter?.pause()">暂停</MzButton><MzButton size="small" variant="outline" @tap="countdown?.reset(); counter?.reset()">重置</MzButton></MzView></MzCard>
    <MzCard><MzText class="content-controls__title">验证码输入</MzText><MzCodeInput v-model="code" label="演示验证码" @complete="codeState = '已输入完整的 6 位演示值'" /><MzText class="content-controls__hint">{{ codeState }}</MzText></MzCard>
    <MzCard><MzText class="content-controls__title">验证码冷却</MzText><MzVerificationCode ref="verification" :seconds="5" start-text="开始 5 秒演示" end-text="重新演示" @request="verification?.start(); verificationState = '倒计时已开始'" @end="verificationState = '冷却结束，可以重新演示'" /><MzButton variant="text" @tap="verification?.reset(); verificationState = '已重置冷却状态'">重置冷却</MzButton><MzText class="content-controls__hint">{{ verificationState }}</MzText></MzCard>
    <MzCard><MzText class="content-controls__title">数字键盘</MzText><MzText class="content-controls__copy">{{ amount || '0' }}</MzText><MzKeyboard v-model="amount" decimal :maxlength="10" @confirm="amountState = '已确认演示值：' + $event" /><MzText class="content-controls__hint">{{ amountState }}</MzText></MzCard>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
@use './demo-surface' as demo;
.content-controls { display: flex; flex-direction: column; gap: demo.$section-gap; min-width: 0; }
.content-controls > .mz-card { @include demo.card; }
.content-controls__profile, .content-controls__actions { display: flex; flex-direction: row; align-items: center; }
.content-controls__profile { margin-bottom: 24rpx; }
.content-controls__profile-copy { flex: 1; min-width: 0; padding-left: 24rpx; }
.content-controls__title { @include demo.title; margin-bottom: 20rpx; }
.content-controls__hint { @include demo.hint; margin-top: 16rpx; margin-bottom: 16rpx; }
.content-controls__copy { font-size: 26rpx; line-height: 40rpx; color: theme.$color-text-secondary; }
.content-controls__actions { flex-wrap: wrap; gap: 16rpx; }
.content-controls__actions > .mz-button { width: auto; margin: 0; min-width: 0; }
</style>
