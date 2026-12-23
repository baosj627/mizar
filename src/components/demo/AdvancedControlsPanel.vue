<script setup lang="ts">
import ContentControlsPanel from './ContentControlsPanel.vue';
import LayoutControlsPanel from './LayoutControlsPanel.vue';
import GestureControlsPanel from './GestureControlsPanel.vue';
const props = withDefaults(defineProps<{ active?: boolean; example?: string }>(), { active: true });
const section = ref<string | number>('choice');
const sections = [{ value: 'choice', label: '选择' }, { value: 'gesture', label: '手势' }, { value: 'flow', label: '流程' }, { value: 'loading', label: '加载' }, { value: 'content', label: '内容' }, { value: 'layout', label: '布局' }];
const exampleSections: Record<string, string> = { choice: 'choice', rate: 'choice', tabs: 'choice', slider: 'choice', swiper: 'choice', flow: 'flow', collapse: 'flow', pagination: 'flow', loading: 'loading', 'circle-progress': 'loading', skeleton: 'loading', 'no-network': 'loading', transition: 'loading', content: 'content', layout: 'layout', gesture: 'gesture' };
const selectedSection = computed(() => props.example === undefined ? section.value : Object.prototype.hasOwnProperty.call(exampleSections, props.example) ? exampleSections[props.example] : '');
function showCard(id: string) { return props.example === undefined || props.example === id; }
const platforms = ref<(string | number)[]>(['app']);
const platformOptions = [{ value: 'app', label: 'App' }, { value: 'h5', label: 'H5' }, { value: 'mini', label: '小程序' }, { value: 'future', label: '待开放', disabled: true }];
const rating = ref(3.5);
const ratingResult = ref(3.5);
const ratingReadonly = ref(false);
const disabledRating = ref(4);
const compactRating = ref(2.5);
const compactRatingResult = ref(2.5);
const slider = ref(25);
const sliderResult = ref(25);
const sliderDisabled = ref(false);
const rangeSlider = ref(40);
const rangeSliderResult = ref(40);
const disabledSlider = ref(60);
const slide = ref(0);
const manualSlide = ref(0);
const slides = [{ value: 'ui', label: '共享组件' }, { value: 'api', label: '统一 mz API' }, { value: 'plugin', label: '按需接入插件' }];
const activeTab = ref<string | number>('overview');
const tabs = [{ value: 'overview', label: '概览' }, { value: 'activity', label: '动态', badge: 3 }, { value: 'closed', label: '暂未开放', disabled: true }];
const step = ref(1);
const steps = [{ title: '提交订单', description: '确认收货信息' }, { title: '商家接单', description: '好物正在准备' }, { title: '配送完成', description: '期待再次相遇' }];
const expanded = ref<(string | number)[]>(['shared']);
const panels = [{ value: 'shared', title: '配送说明', content: '下单后 48 小时内发货，周末与节假日顺延。' }, { value: 'verified', title: '退换服务', content: '保留商品包装，联系客服了解退换流程。' }];
const currentPage = ref(1);
const progress = ref(35);
const skeleton = ref(true);
const skeletonAnimated = ref(true);
const demoConnected = ref(false);
const transitionVisible = ref(true);
const transitionState = ref('静止');
const transitionName = ref<'fade' | 'slide-up' | 'zoom-in'>('slide-up');
const selectedLabel = computed(() => platformOptions.filter(item => platforms.value.includes(item.value)).map(item => item.label).join(' / '));
</script>
<template>
  <!-- Keep controlled refs in this component, but unmount every hidden native
       subtree. display:none alone can retain painted descendants on Lynx. -->
  <MzView v-if="active" class="advanced-controls" :class="{ 'advanced-controls--focused': example !== undefined }">
    <MzSubsection v-if="example === undefined" v-model="section" :items="sections" />
    <MzText v-if="example === undefined" class="advanced-controls__hint">选择分组，体验不同的组件状态。</MzText>
    <GestureControlsPanel v-if="active && selectedSection === 'gesture'" />
    <ContentControlsPanel v-if="active && selectedSection === 'content'" />
    <LayoutControlsPanel v-if="active && selectedSection === 'layout'" />
    <MzView v-if="selectedSection === 'choice'" class="advanced-controls__group">
      <MzCard v-if="showCard('choice')"><MzText class="advanced-controls__title">多选平台</MzText><MzText class="advanced-controls__hint">最多两项；禁用项不会被选择</MzText><MzCheckboxGroup v-model="platforms" :options="platformOptions" :min="1" :max="2" /><MzText class="advanced-controls__value">{{ selectedLabel }}</MzText></MzCard>
      <MzCard v-if="showCard('rate')" class="advanced-controls__rate-basic"><MzText class="advanced-controls__title">体验评分</MzText><MzText class="advanced-controls__hint">支持半星，再次点按当前评分即可清空。</MzText><MzRate v-model="rating" allow-half allow-clear :readonly="ratingReadonly" label="体验评分" @change="ratingResult = $event" /><MzView class="advanced-controls__toolbar"><MzText class="advanced-controls__value">{{ rating }} / 5</MzText><MzButton size="small" variant="text" @tap="ratingReadonly = !ratingReadonly">{{ ratingReadonly ? '恢复评分' : '切换只读' }}</MzButton></MzView><MzText class="advanced-controls__hint">{{ ratingReadonly ? '只读展示，暂不接受评分' : '最近选择 ' + ratingResult + ' 星' }}</MzText></MzCard>
      <MzCard v-if="showCard('rate')" class="advanced-controls__rate-count"><MzText class="advanced-controls__title">自定义数量</MzText><MzText class="advanced-controls__hint">四颗星，也可以选择半星。</MzText><MzRate v-model="compactRating" :count="4" allow-half label="四星评分" @change="compactRatingResult = $event" /><MzText class="advanced-controls__value">{{ compactRating }} / 4</MzText><MzText class="advanced-controls__hint">最近选择 {{ compactRatingResult }} 星</MzText></MzCard>
      <MzCard v-if="showCard('rate')" class="advanced-controls__rate-disabled"><MzText class="advanced-controls__title">禁用状态</MzText><MzRate v-model="disabledRating" disabled label="禁用评分" /><MzText class="advanced-controls__hint">固定展示 {{ disabledRating }} / 5，不可点按修改。</MzText></MzCard>
      <MzCard v-if="showCard('tabs')"><MzText class="advanced-controls__title">内容页签</MzText><MzTabs v-model="activeTab" :items="tabs"><MzView class="advanced-controls__tabs-panel"><MzText class="advanced-controls__value">{{ activeTab === 'overview' ? '当前展示概览内容' : '当前展示动态内容' }}</MzText><MzText class="advanced-controls__tabs-hint">点击页签切换，App 也可左右滑动</MzText></MzView></MzTabs></MzCard>
      <MzCard v-if="showCard('slider')" class="advanced-controls__slider-basic"><MzText class="advanced-controls__title">滑动选择</MzText><MzText class="advanced-controls__hint">0–100，步长为 5；拖动或点按按钮调整。</MzText><MzSlider v-model="slider" :min="0" :max="100" :step="5" :disabled="sliderDisabled" show-value show-buttons label="演示比例" @change="sliderResult = $event" /><MzView class="advanced-controls__toolbar"><MzText class="advanced-controls__value">完成值 {{ sliderResult }}</MzText><MzButton size="small" variant="text" @tap="sliderDisabled = !sliderDisabled">{{ sliderDisabled ? '恢复滑动' : '切换禁用' }}</MzButton></MzView></MzCard>
      <MzCard v-if="showCard('slider')" class="advanced-controls__slider-range"><MzText class="advanced-controls__title">范围与步长</MzText><MzText class="advanced-controls__hint">只在 20–80 之间选择，每次调整 10。</MzText><MzSlider v-model="rangeSlider" :min="20" :max="80" :step="10" show-value label="范围与步长" @change="rangeSliderResult = $event" /><MzView class="advanced-controls__range"><MzText class="advanced-controls__hint">20</MzText><MzText class="advanced-controls__hint">80</MzText></MzView><MzText class="advanced-controls__value">完成值 {{ rangeSliderResult }}</MzText></MzCard>
      <MzCard v-if="showCard('slider')" class="advanced-controls__slider-disabled"><MzText class="advanced-controls__title">禁用状态</MzText><MzSlider v-model="disabledSlider" :min="0" :max="100" :step="5" disabled show-value label="禁用滑块" /><MzText class="advanced-controls__hint">固定值 {{ disabledSlider }}，不响应拖动或点按。</MzText></MzCard>
      <MzCard v-if="showCard('swiper')" class="advanced-controls__swiper-auto"><MzText class="advanced-controls__title">自动轮播</MzText><MzText class="advanced-controls__hint">自动切换，也可以左右滑动查看。</MzText><MzSwiper v-model="slide" :items="slides" :height="152" autoplay :interval="2600" label="自动轮播"><template #item="{ item, index }"><MzView class="advanced-controls__slide" :class="'advanced-controls__slide--' + index"><MzText class="advanced-controls__slide-number">0{{ index + 1 }}</MzText><MzText class="advanced-controls__slide-title">{{ item.label }}</MzText><MzText class="advanced-controls__slide-copy">一份页面，连接更多可能</MzText></MzView></template></MzSwiper><MzText class="advanced-controls__hint">第 {{ slide + 1 }} / {{ slides.length }} 页 · 拖动暂停，松手继续</MzText></MzCard>
      <MzCard v-if="showCard('swiper')" class="advanced-controls__swiper-manual"><MzText class="advanced-controls__title">手动切换</MzText><MzText class="advanced-controls__hint">关闭自动播放，左右滑动或点按页码切换。</MzText><MzSwiper v-model="manualSlide" :items="slides" :height="128" :autoplay="false" label="手动轮播"><template #item="{ item, index }"><MzView class="advanced-controls__slide" :class="'advanced-controls__slide--' + ((index + 1) % slides.length)"><MzText class="advanced-controls__slide-number">0{{ index + 1 }}</MzText><MzText class="advanced-controls__slide-title">{{ item.label }}</MzText></MzView></template></MzSwiper><MzText class="advanced-controls__hint">当前第 {{ manualSlide + 1 }} / {{ slides.length }} 页</MzText></MzCard>
    </MzView>
    <MzView v-if="selectedSection === 'flow'" class="advanced-controls__group">
      <MzCard v-if="showCard('flow')"><MzText class="advanced-controls__title">步骤状态</MzText><MzSteps :current="step" :items="steps" /><MzButton variant="outline" @tap="step = (step + 1) % 3">切换步骤</MzButton></MzCard>
      <MzCard v-if="showCard('collapse')"><MzText class="advanced-controls__title">展开说明</MzText><MzCollapse v-model="expanded" :items="panels" accordion /></MzCard>
      <MzCard v-if="showCard('pagination')"><MzText class="advanced-controls__title">分页</MzText><MzPagination v-model="currentPage" :total="42" :page-size="10" /><MzText class="advanced-controls__hint">当前第 {{ currentPage }} 页，共 5 页</MzText></MzCard>
    </MzView>
    <MzView v-if="selectedSection === 'loading'" class="advanced-controls__group">
      <MzCard v-if="showCard('loading')"><MzText class="advanced-controls__title">进度条</MzText><MzText class="advanced-controls__hint">点按按钮，查看进行中与完成状态。</MzText><MzProgress :percentage="progress" :status="progress === 100 ? 'success' : 'normal'" /><MzButton variant="outline" @tap="progress = progress === 100 ? 0 : Math.min(100, progress + 25)">改变演示进度</MzButton></MzCard>
      <MzCard v-if="showCard('circle-progress')"><MzText class="advanced-controls__title">圆环进度</MzText><MzView class="advanced-controls__circles"><MzCircleProgress :percentage="progress" label="演示进度" /><MzCircleProgress :percentage="100" status="success" label="完成示例" /></MzView></MzCard>
      <MzCard v-if="showCard('skeleton')"><MzText class="advanced-controls__title">骨架加载</MzText><MzText class="advanced-controls__hint">头像与文字占位，内容就绪后自然切换。</MzText><MzSkeleton :loading="skeleton" :rows="3" avatar :animated="skeletonAnimated"><MzView class="advanced-controls__profile"><MzAvatar text="开阳" size="88rpx" /><MzView class="advanced-controls__profile-copy"><MzText class="advanced-controls__profile-title">周末灵感手记</MzText><MzText class="advanced-controls__hint">收藏生活里的每一份美好。</MzText></MzView></MzView></MzSkeleton><MzView class="advanced-controls__toolbar"><MzButton size="small" variant="outline" @tap="skeleton = !skeleton">{{ skeleton ? '显示演示内容' : '显示骨架' }}</MzButton><MzButton size="small" variant="text" @tap="skeletonAnimated = !skeletonAnimated">{{ skeletonAnimated ? '关闭动画' : '开启动画' }}</MzButton></MzView></MzCard>
      <MzCard v-if="showCard('no-network')"><MzText class="advanced-controls__title">离线提示</MzText><MzText class="advanced-controls__hint">点击重试，切换示例的内容状态。</MzText><MzNoNetwork :is-connected="demoConnected" tips="网络开小差了" @retry="demoConnected = true"><MzText class="advanced-controls__value">欢迎回来，内容已准备</MzText></MzNoNetwork><MzButton v-if="demoConnected" variant="outline" @tap="demoConnected = false">恢复离线示例</MzButton></MzCard>
      <MzCard v-if="showCard('transition')"><MzText class="advanced-controls__title">进入 / 退出过渡</MzText><MzView class="advanced-controls__effects"><MzButton size="small" :variant="transitionName === 'fade' ? 'primary' : 'outline'" @tap="transitionName = 'fade'">淡入</MzButton><MzButton size="small" :variant="transitionName === 'slide-up' ? 'primary' : 'outline'" @tap="transitionName = 'slide-up'">上移</MzButton><MzButton size="small" :variant="transitionName === 'zoom-in' ? 'primary' : 'outline'" @tap="transitionName = 'zoom-in'">缩放</MzButton></MzView><MzView class="advanced-controls__transition-stage"><MzTransition :show="transitionVisible" :name="transitionName" @after-enter="transitionState = '进入结束'" @after-leave="transitionState = '退出结束'"><MzView class="advanced-controls__transition-content"><MzIcon name="star" size="48rpx" /><MzText class="advanced-controls__profile-title">发现生活的小美好</MzText></MzView></MzTransition></MzView><MzButton variant="outline" @tap="transitionVisible = !transitionVisible">{{ transitionVisible ? '隐藏演示内容' : '显示演示内容' }}</MzButton><MzText class="advanced-controls__hint">{{ transitionState }}</MzText></MzCard>
    </MzView>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
@use './demo-surface' as demo;
.advanced-controls, .advanced-controls__group { display: flex; flex-direction: column; gap: demo.$section-gap; min-width: 0; }
.advanced-controls__group > .mz-card { @include demo.card; }
.advanced-controls__title { @include demo.title; margin-bottom: 24rpx; }
.advanced-controls__hint { @include demo.hint; margin-top: 16rpx; margin-bottom: 16rpx; }
.advanced-controls__value { color: theme.$color-text; font-size: 26rpx; line-height: 40rpx; margin-top: 20rpx; }
.advanced-controls__group .mz-button { margin-top: 24rpx; }
.advanced-controls__toolbar, .advanced-controls__effects { display: flex; flex-direction: row; flex-wrap: wrap; align-items: center; gap: 16rpx; margin-top: 24rpx; }
.advanced-controls__toolbar { justify-content: space-between; }
.advanced-controls__toolbar > .mz-button, .advanced-controls__effects > .mz-button { width: auto; margin-top: 0; }
.advanced-controls__toolbar > .advanced-controls__value { margin-top: 0; }
.advanced-controls__range { display: flex; flex-direction: row; justify-content: space-between; }
.advanced-controls__tabs-panel { display: flex; flex-direction: column; justify-content: center; min-height: 220rpx; margin-top: 20rpx; padding: 28rpx; box-sizing: border-box; border-radius: 24rpx; background-color: theme.$color-surface-muted; }
.advanced-controls__tabs-hint { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 36rpx; margin-top: 12rpx; }
.advanced-controls__range > .advanced-controls__hint { margin: 0; }
.advanced-controls__profile { display: flex; flex-direction: row; align-items: center; gap: 20rpx; min-height: 160rpx; }
.advanced-controls__profile-copy { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.advanced-controls__profile-title { color: theme.$color-text; font-size: 28rpx; line-height: 40rpx; font-weight: 600; }
.advanced-controls__circles { display: flex; flex-direction: row; justify-content: space-around; }
.advanced-controls__slide { display: flex; flex-direction: column; justify-content: center; align-items: flex-start; width: 100%; height: 100%; padding: 32rpx; box-sizing: border-box; border-radius: 20rpx; background-color: theme.$color-primary-soft; }
.advanced-controls__slide--1 { background-color: #eef3ff; }
.advanced-controls__slide--2 { background-color: #fff5e8; }
.advanced-controls__slide-number { color: theme.$color-primary; font-size: 24rpx; line-height: 36rpx; margin-bottom: 12rpx; }
.advanced-controls__slide-title { color: theme.$color-text; font-size: 32rpx; line-height: 46rpx; font-weight: 600; }
.advanced-controls__slide-copy { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 36rpx; margin-top: 8rpx; }
.advanced-controls__transition-stage { min-height: 180rpx; margin-top: 24rpx; display: flex; align-items: center; justify-content: center; }
.advanced-controls__transition-content { display: flex; flex-direction: row; align-items: center; gap: 16rpx; padding: 28rpx; border-radius: 20rpx; background-color: theme.$color-primary-soft; }
</style>
