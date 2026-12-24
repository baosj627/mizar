<script setup lang="ts">
import CapabilityIcon from '../components/CapabilityIcon.vue';
import { findCapability } from '../capability-catalog.ts';
import { getExperienceSections } from '../experience-sections.ts';
import { getExperienceIcon } from '../experience-icons.ts';
// #ifdef MP-WEIXIN
import featureAtlas from '../assets/icons/demo-atlas.png?features';
// #endif
function featureSource(name: string) {
  // #ifdef MP-WEIXIN
  if (name.startsWith('demo-') && name !== 'demo-video') return featureAtlas;
  // #endif
  return undefined;
}
const page = usePageContext();
const capabilityId = ref('storage');
const capability = computed(() => findCapability(capabilityId.value));
const items = computed(() => getExperienceSections(capability.value.id).map(item => ({ ...item, icon: getExperienceIcon(capability.value.id, item.id) })));
const opening = ref(false);
const notice = ref('');
onLoad(query => { capabilityId.value = findCapability(query.id).id; });
onShow(() => { opening.value = false; });
async function openExperience(id: string) {
  if (opening.value || !page.visible || !items.value.some(item => item.id === id)) return;
  opening.value = true; notice.value = '';
  try { await mz.navigateTo({ url: '/pages/detail?id=' + encodeURIComponent(capability.value.id) + '&demo=' + encodeURIComponent(id), sourceKey: page.key }); }
  catch (error) { notice.value = error instanceof Error ? error.message : '暂时无法打开，请重试。'; }
  finally { opening.value = false; }
}
async function back() {
  if (opening.value || !page.visible) return;
  try {
    const pages = mz.getCurrentPages(), index = pages.findIndex(item => item.key === page.key);
    if (index > 0) await mz.navigateBack({ delta: pages.length - index });
    else await mz.switchTab({ url: '/pages/index', tabId: 'capabilities' });
  } catch (error) { notice.value = error instanceof Error ? error.message : '暂时无法返回。'; }
}
</script>

<template>
  <MzPage id="mizar-feature-list">
    <MzNavbar navigation :title="capability.title" :safe-area="false" class="feature-list__nav">
      <template #back><MzView class="feature-list__back" role="button" aria-label="返回功能目录" :accessibility-element="true" accessibility-trait="button" accessibility-label="返回功能目录" @tap="back"><CapabilityIcon name="back" :size="22" /></MzView></template>
    </MzNavbar>
    <MzScroll class="feature-list__scroll">
      <MzView class="feature-list__wrap"><MzView class="feature-list__content">
        <MzView class="feature-list__heading"><MzText class="feature-list__eyebrow">选择功能</MzText><MzText class="feature-list__count">{{ items.length }} 项</MzText></MzView>
        <MzView class="feature-list__card">
          <MzView v-for="(item, index) in items" :key="item.id" class="feature-list__row" :class="{ 'feature-list__row--last': index === items.length - 1 }" role="button" :aria-label="item.label" :aria-disabled="opening ? 'true' : undefined" :accessibility-element="true" accessibility-trait="button" :accessibility-label="item.label" @tap="openExperience(item.id)">
            <MzView class="feature-list__icon" :class="'feature-list__icon--' + item.icon.tone"><CapabilityIcon :name="item.icon.name" :atlas-source="featureSource(item.icon.name)" :size="24" /></MzView>
            <MzText class="feature-list__label">{{ item.label }}</MzText>
            <CapabilityIcon name="chevron" :size="16" />
          </MzView>
        </MzView>
        <MzText v-if="notice" class="feature-list__notice" role="status" aria-live="polite">{{ notice }}</MzText>
        <MzView v-if="!items.length" class="feature-list__empty"><MzText>这个功能没有子目录</MzText><MzButton variant="text" @tap="back">返回功能目录</MzButton></MzView>
      </MzView></MzView>
    </MzScroll>
  </MzPage>
</template>

<style lang="scss">
@use '@mizar/ui/theme' as theme;
.feature-list__nav { flex-shrink: 0; background-color: theme.$color-surface; }
.feature-list__back { display: flex; align-items: center; justify-content: center; min-width: 72rpx; min-height: 80rpx; }
.feature-list__scroll { flex: 1; min-height: 0; width: 100%; background-color: #f6f7f9; }
.feature-list__wrap { display: flex; flex-direction: column; align-items: center; width: 100%; }
.feature-list__content { display: flex; flex-direction: column; width: 100%; max-width: 1100rpx; padding: 28rpx 32rpx 56rpx; box-sizing: border-box; }
.feature-list__heading { display: flex; flex-direction: row; align-items: center; justify-content: space-between; margin-bottom: 24rpx; }
.feature-list__eyebrow { color: theme.$color-text-secondary; font-size: 26rpx; line-height: 40rpx; }
.feature-list__count { color: theme.$color-text-muted; font-size: 24rpx; line-height: 40rpx; }
.feature-list__card { display: flex; flex-direction: column; min-width: 0; padding: 0 28rpx; border-radius: 28rpx; background-color: theme.$color-surface; }
.feature-list__row { display: flex; flex-direction: row; align-items: center; min-width: 0; min-height: 128rpx; padding: 24rpx 0; box-sizing: border-box; border-bottom: 2rpx solid theme.$color-surface-border-soft; }
.feature-list__row--last { border-bottom: none; }
.feature-list__row:active { opacity: .7; }
.feature-list__back:active { opacity: .55; }
.feature-list__icon { display: flex; align-items: center; justify-content: center; width: 76rpx; height: 76rpx; flex-shrink: 0; border-radius: 24rpx; margin-right: 24rpx; background-color: #fff1ef; }
.feature-list__icon--blue { background-color: #eef5ff; }
.feature-list__icon--violet { background-color: #f5f0ff; }
.feature-list__icon--amber { background-color: #fff7e9; }
.feature-list__icon--green { background-color: #ecfaf4; }
.feature-list__icon--neutral { background-color: #f1f3f6; }
.feature-list__label { flex: 1; min-width: 0; color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; font-weight: 500; margin-right: 16rpx; }
.feature-list__notice { margin-top: 24rpx; color: theme.$color-primary; font-size: 24rpx; line-height: 40rpx; }
.feature-list__empty { display: flex; flex-direction: column; align-items: center; padding: 48rpx 0; }
</style>
