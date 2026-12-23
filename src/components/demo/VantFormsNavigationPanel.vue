<script setup lang="ts">
defineProps<{ example: string }>();
const text = ref(''), code = ref(''), message = ref(''), number = ref('');
const fieldFeedback = ref('输入、清空和格式化都只修改本地示例。');
const password = ref('123'), verification = ref('26'), keyboard = ref<'password' | 'verification' | ''>('');
const pickerOpen = ref(false), groupOpen = ref(false), timeOpen = ref(false), rangeOpen = ref(false);
const groups = [{ title: '预约日期', options: [{ value: 'today', label: '今天' }, { value: 'tomorrow', label: '明天' }, { value: 'full', label: '后天（已约满）', disabled: true }, ...Array.from({ length: 32 }, (_, index) => ({ value: 'date-' + index, label: '可预约日 ' + String(index + 1).padStart(2, '0') }))] }, { title: '预约时段', options: [{ value: 'morning', label: '上午 09:00—12:00' }, { value: 'afternoon', label: '下午 14:00—18:00' }, ...Array.from({ length: 32 }, (_, index) => ({ value: 'slot-' + index, label: '预约时段 ' + String(index + 1).padStart(2, '0') }))] }];
const grouped = ref<(string | number | null)[]>(['today', 'morning']);
const groupedLabels = computed(() => groups.map((group, index) => group.options.find(option => option.value === grouped.value[index])?.label ?? '未选择'));
const activeTab = ref(0), start = ref(['09', '00']), end = ref(['18', '00']);
const time = ref(['12', '00']), range = ref(['09', '40', '10']);
const groupFeedback = ref('选择两个分组后确认，也可以取消草稿。');
const timeFeedback = ref('上下滑动时、分、秒，停下后自动选中并对齐。');
const actionFeedback = ref('按钮仅回显事件，不创建订单。');
const busy = ref(false);
const sidebar = ref(0), badgesSidebar = ref(0), treeMultipleCategory = ref(0);
const cities = ref<(string | number)[]>(['category-0-item-0', 'category-1-item-2']);
const treeOpen = ref(false), treeFeedback = ref('可在不同分类中继续选择');
const selectedTreeLabels = computed(() => tree.flatMap(category => category.children ?? []).filter(item => cities.value.includes(item.id)).map(item => item.text));
onHide(() => { treeOpen.value = false; keyboard.value = ''; pickerOpen.value = groupOpen.value = timeOpen.value = rangeOpen.value = false; });
const navigation = [{ title: '推荐' }, { title: '数码' }, { title: '家居' }];
const badgeNavigation = [{ title: '热门', dot: true }, { title: '新品', badge: 5 }, { title: '暂未开放', disabled: true }];
const categoryNames = ['居家生活', '轻装出行', '数码配件', '阅读文具', '香氛护理', '运动户外', '美食饮品', '创意礼物', '亲子时光', '园艺绿植', '宠物生活', '手作材料', '床品布艺', '收纳整理', '灯光照明', '影音娱乐', '厨房好物', '办公装备', '旅行用品', '节日装饰', '清洁护理', '艺术收藏', '健康生活', '趣味玩具'];
const tree = categoryNames.map((text, category) => ({ text, children: Array.from({ length: 32 }, (_, index) => ({ id: 'category-' + category + '-item-' + index, text: text + ' · ' + ['随心精选', '日常必备', '灵感新品', '人气推荐'][index % 4] + ' ' + String(index + 1).padStart(2, '0'), disabled: index === 5 })) }));
function timeFilter(type: string, options: { value: string; text: string }[]) { return type === 'minute' ? options.filter(option => Number(option.value) % 10 === 0) : options; }
function action(value: { name: string; kind: string }) { actionFeedback.value = value.kind + '：' + value.name; }
</script>
<template>
  <MzView class="vant-forms-navigation">
    <template v-if="example === 'space'">
      <MzCard class="vant-forms-navigation__card"><MzSection title="基础间距" description="默认 16rpx；统一控制一组控件之间的距离。"><MzSpace><MzButton size="small">按钮一</MzButton><MzButton size="small" variant="outline">按钮二</MzButton></MzSpace></MzSection></MzCard>
      <MzCard class="vant-forms-navigation__card"><MzSection title="垂直排列与自动换行" description="横纵间距分别设置；无需逐个给按钮写 margin。"><MzSpace direction="vertical" size="32rpx" fill><MzButton>纵向按钮</MzButton><MzSpace :size="['24rpx', '16rpx']" wrap><MzButton v-for="index in 5" :key="index" size="small" variant="outline">项目 {{ index }}</MzButton></MzSpace></MzSpace></MzSection></MzCard>
    </template>
    <template v-else-if="example === 'field'">
      <MzCard class="vant-forms-navigation__card"><MzSection title="标签、输入和清空"><MzField v-model="text" label="用户名" placeholder="请输入用户名" clearable required @clear="fieldFeedback = '用户名已清空'" /><MzField v-model="number" label="数字" type="digit" :formatter="value => value.replace(/\D/g, '')" placeholder="只保留数字" /><MzText class="vant-forms-navigation__hint">{{ fieldFeedback }}</MzText></MzSection></MzCard>
      <MzCard class="vant-forms-navigation__card"><MzSection title="错误提示、按钮和字数"><MzField model-value="只读内容" label="只读" readonly /><MzField model-value="不可编辑" label="禁用" disabled /><MzField v-model="code" label="验证码" :maxlength="6" error-message="演示错误提示，不发送真实短信"><template #button><MzButton size="small" variant="outline" @tap="fieldFeedback = '本地演示：验证码按钮已点击'">获取</MzButton></template></MzField></MzSection></MzCard>
      <MzCard class="vant-forms-navigation__card"><MzSection title="多行输入与字数统计"><MzField v-model="message" label="留言" label-align="top" type="textarea" :maxlength="30" show-word-limit placeholder="分享你的想法，最多 30 个字符" /></MzSection></MzCard>
    </template>
    <template v-else-if="example === 'password-input'">
      <MzCard class="vant-forms-navigation__card"><MzSection title="输入支付密码" description="独立输入格，清晰区分正在输入和已填写的状态。"><MzPasswordInput :value="password" :focused="keyboard === 'password'" info="密码为 6 位数字" @focus="keyboard = 'password'" /></MzSection></MzCard>
      <MzCard class="vant-forms-navigation__card"><MzSection title="明文验证码与格子间距"><MzPasswordInput :value="verification" :length="4" gutter="20rpx" :mask="false" :focused="keyboard === 'verification'" :error-info="verification.length === 4 ? '这是本地错误提示示例' : ''" info="输入短信验证码，点击继续填写" @focus="keyboard = 'verification'" /></MzSection></MzCard>
    </template>
    <template v-else-if="example === 'picker-group'">
      <MzCard class="vant-forms-navigation__card"><MzSection title="一次选择多个值" description="日期、时段依次选择，确认后一起保存。"><MzButton @tap="pickerOpen = true">选择预约日期与时段</MzButton><MzView class="vant-forms-navigation__summary"><MzText class="vant-forms-navigation__hint">当前预约</MzText><MzText class="vant-forms-navigation__value">{{ groupedLabels.join(' / ') }}</MzText></MzView></MzSection></MzCard>
      <MzCard class="vant-forms-navigation__card"><MzSection title="时间选择器组合" description="两个选择器共用一套取消、下一步与确认。"><MzButton variant="outline" @tap="groupOpen = true">组合两个时间选择器</MzButton><MzText class="vant-forms-navigation__hint" role="status" aria-live="polite">{{ groupFeedback }}</MzText></MzSection></MzCard>
    </template>
    <template v-else-if="example === 'time-picker'">
      <MzCard class="vant-forms-navigation__card"><MzSection title="小时和分钟"><MzButton @tap="timeOpen = true">选择时间 {{ time.join(':') }}</MzButton><MzText class="vant-forms-navigation__hint">确认后回显所选值，取消关闭选择器。</MzText></MzSection></MzCard>
      <MzCard class="vant-forms-navigation__card"><MzSection title="秒、整体范围与 10 分钟间隔" description="有效范围 09:40:10 至 20:20:50。"><MzButton variant="outline" @tap="rangeOpen = true">时间 {{ range.join(':') }}</MzButton><MzText class="vant-forms-navigation__hint">{{ timeFeedback }}</MzText></MzSection></MzCard>
    </template>
    <template v-else-if="example === 'action-bar'">
      <MzCard class="vant-forms-navigation__card"><MzSection title="基础商品操作栏"><MzActionBar :safe-area-inset-bottom="false" :icons="[{ name: 'service', text: '客服', icon: 'chat' }, { name: 'shop', text: '店铺', icon: 'home' }]" :buttons="[{ name: 'buy', text: '立即购买' }]" @select="action" /><MzText class="vant-forms-navigation__hint">{{ actionFeedback }}</MzText></MzSection></MzCard>
      <MzCard class="vant-forms-navigation__card"><MzSection title="徽标、双按钮和加载"><MzActionBar :safe-area-inset-bottom="false" :icons="[{ name: 'cart', text: '购物车', icon: 'shopping-cart', badge: 5 }]" :buttons="[{ name: 'add', text: '加入购物车', color: '#eb8551' }, { name: 'buy', text: '立即购买', loading: busy }]" @select="action" /><MzButton variant="text" @tap="busy = !busy">{{ busy ? '恢复购买按钮' : '切换加载状态' }}</MzButton></MzSection></MzCard>
      <MzCard class="vant-forms-navigation__card"><MzSection title="禁用状态" description="不可购买时保留操作位置，并明确显示禁用。"><MzActionBar :safe-area-inset-bottom="false" :icons="[{ name: 'shop', text: '店铺', icon: 'home' }]" :buttons="[{ name: 'buy', text: '暂不可购买', disabled: true }]" @select="action" /></MzSection></MzCard>
    </template>
    <template v-else-if="example === 'sidebar'">
      <MzCard class="vant-forms-navigation__card"><MzSection title="导航与内容联动"><MzView class="vant-forms-navigation__sidebar"><MzSidebar v-model="sidebar" :items="navigation" width="176rpx" /><MzView class="vant-forms-navigation__content"><MzText class="vant-forms-navigation__body">{{ navigation[sidebar].title }}分类</MzText><MzText class="vant-forms-navigation__hint">切换左侧标签，右侧内容同步更新。</MzText></MzView></MzView></MzSection></MzCard>
      <MzCard class="vant-forms-navigation__card"><MzSection title="徽标与禁用项"><MzSidebar v-model="badgesSidebar" :items="badgeNavigation" width="240rpx" /></MzSection></MzCard>
    </template>
    <template v-else-if="example === 'tree-select'"><MzCard class="vant-forms-navigation__card"><MzSection title="跨分类多选" description="左右两列独立滚动；切换分类后保留已选，最多 8 项。"><MzButton @tap="treeOpen = true">选择生活好物 · {{ cities.length }} 项</MzButton><MzSpace wrap size="12rpx"><MzTag v-for="label in selectedTreeLabels" :key="label" tone="primary">{{ label }}</MzTag></MzSpace></MzSection></MzCard></template>
    <MzRootPortal v-if="keyboard" :model-value="!!keyboard" @update:model-value="!$event && (keyboard = '')"><MzPopup class="vant-forms-navigation__keyboard-popup" :model-value="!!keyboard" placement="bottom" :show-close="false" @update:model-value="!$event && (keyboard = '')"><MzKeyboard v-if="keyboard === 'password'" v-model="password" :maxlength="6" label="支付密码键盘" @confirm="keyboard = ''" /><MzKeyboard v-else v-model="verification" :maxlength="4" label="验证码键盘" @confirm="keyboard = ''" /></MzPopup></MzRootPortal>
    <MzRootPortal v-if="treeOpen" v-model="treeOpen"><MzPopup v-model="treeOpen" title="选择生活好物" class="vant-forms-navigation__tree-popup"><MzTreeSelect v-model:main-active-index="treeMultipleCategory" v-model:active-id="cities" :items="tree" :max="8" height="640rpx" @limit="treeFeedback = '最多选择 8 项'" /><MzText class="vant-forms-navigation__hint">已选 {{ cities.length }} / 8 项 · {{ treeFeedback }}</MzText><MzButton @tap="treeOpen = false">完成选择</MzButton></MzPopup></MzRootPortal>
    <MzRootPortal v-if="pickerOpen" v-model="pickerOpen" @unavailable="groupFeedback = '弹层不可用：' + String($event)"><MzPopup v-model="pickerOpen" :show-close="false"><MzPickerGroup v-model="grouped" title="预约信息" :groups="groups" next-step-text="下一步" @confirm="pickerOpen = false; groupFeedback = '预约草稿已保存'" @cancel="pickerOpen = false; groupFeedback = '取消后保留原来的选择'" /></MzPopup></MzRootPortal>
    <MzRootPortal v-if="groupOpen" v-model="groupOpen" @unavailable="groupFeedback = '弹层不可用：' + String($event)"><MzPopup v-model="groupOpen" :show-close="false"><MzPickerGroup v-model:active-tab="activeTab" :tabs="['开始时间', '结束时间']" title="选择时间范围" next-step-text="下一步" @confirm="groupOpen = false; groupFeedback = start.join(':') + ' 至 ' + end.join(':')" @cancel="groupOpen = false"><template #default="{ activeTab: currentTab }"><MzTimePicker v-if="currentTab === 0" v-model="start" :show-toolbar="false" /><MzTimePicker v-else v-model="end" :show-toolbar="false" /></template></MzPickerGroup></MzPopup></MzRootPortal>
    <MzRootPortal v-if="timeOpen" v-model="timeOpen" @unavailable="timeFeedback = '弹层不可用：' + String($event)"><MzPopup v-model="timeOpen" :show-close="false"><MzTimePicker v-model="time" @confirm="timeOpen = false" @cancel="timeOpen = false" /></MzPopup></MzRootPortal>
    <MzRootPortal v-if="rangeOpen" v-model="rangeOpen" @unavailable="timeFeedback = '弹层不可用：' + String($event)"><MzPopup v-model="rangeOpen" :show-close="false"><MzTimePicker v-model="range" :columns-type="['hour', 'minute', 'second']" min-time="09:40:10" max-time="20:20:50" :filter="timeFilter" @change="timeFeedback = '当前：' + $event.selectedValues.join(':')" @confirm="rangeOpen = false" @cancel="rangeOpen = false" /></MzPopup></MzRootPortal>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
@use './demo-surface' as demo;
.vant-forms-navigation { display: flex; flex-direction: column; width: 100%; }
.vant-forms-navigation .vant-forms-navigation__card { @include demo.card; margin-bottom: demo.$section-gap; }
.vant-forms-navigation__card .mz-section__title { @include demo.title; }
.vant-forms-navigation__card .mz-section__description { @include demo.hint; margin-top: 8rpx; }
.vant-forms-navigation__hint { @include demo.hint; margin-top: 16rpx; }
.vant-forms-navigation__body { color: theme.$color-text; font-size: 26rpx; line-height: 40rpx; font-weight: 600; }
.vant-forms-navigation__sidebar { display: flex; flex-direction: row; min-width: 0; }
.vant-forms-navigation__content { flex: 1; min-width: 0; padding: 24rpx; box-sizing: border-box; background-color: theme.$color-surface; border: 2rpx solid theme.$color-surface-border-soft; border-radius: 0 16rpx 16rpx 0; }
.vant-forms-navigation__summary { display: flex; flex-direction: column; margin-top: 20rpx; padding: 20rpx 24rpx; background-color: theme.$color-surface-muted; border-radius: 16rpx; }
.vant-forms-navigation__summary .vant-forms-navigation__hint { margin-top: 0; }
.vant-forms-navigation__value { margin-top: 8rpx; color: theme.$color-primary; font-size: 26rpx; line-height: 40rpx; }
.vant-forms-navigation__card .mz-section > .mz-button { margin-top: 8rpx; }
.vant-forms-navigation__tree-popup .mz-popup__body > .mz-button { margin-top: 24rpx; }
.vant-forms-navigation__keyboard-popup .mz-popup__panel { padding-top: 24rpx; padding-left: 20rpx; padding-right: 20rpx; }
</style>
