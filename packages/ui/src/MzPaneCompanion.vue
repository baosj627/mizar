<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import type { PaneFrame } from './pane-layout.ts';

const props = withDefaults(defineProps<{ frame: PaneFrame; trailingBleed?: number; part?: 'background' | 'foreground'; title?: string; hint?: string }>(), {
  title: '内容预览', hint: '在左侧选择内容，即可在这里查看'
});
const bleed = computed(() => props.trailingBleed && Number.isFinite(props.trailingBleed) && props.trailingBleed > 0 ? props.trailingBleed : 0);
const backgroundBounds = computed(() => ({
  left: `${props.frame.left}px`, top: `${props.frame.top}px`,
  // 同一张预览底面一直画到屏幕末端，插画和说明仍居中于原分栏，不能跟着底面右移。
  width: `${props.frame.width + bleed.value}px`, height: `${props.frame.height}px`,
}));
const bounds = computed(() => ({
  ...backgroundBounds.value,
  ...(bleed.value ? { paddingRight: `${20 + bleed.value}px` } : {})
}));
</script>

<template>
  <MzView v-if="part !== 'foreground'" class="mz-pane-companion__background" :style="backgroundBounds"
    :event-through="true" :user-interaction-enabled="false" :accessibility-element="false" aria-hidden="true" />
  <MzView v-if="part !== 'background'" class="mz-pane-companion" :style="bounds" :event-through="true">
    <MzView class="mz-pane-companion__art" aria-hidden="true" :accessibility-element="false">
      <MzView class="mz-pane-companion__back" />
      <MzView class="mz-pane-companion__sheet">
        <MzView class="mz-pane-companion__sidebar"><MzView class="mz-pane-companion__selection" /></MzView>
        <MzView class="mz-pane-companion__copy">
          <MzView class="mz-pane-companion__line" />
          <MzView class="mz-pane-companion__line mz-pane-companion__line--short" />
        </MzView>
      </MzView>
    </MzView>
    <MzText v-if="title" class="mz-pane-companion__title">{{ title }}</MzText>
    <MzText v-if="hint" class="mz-pane-companion__hint">{{ hint }}</MzText>
  </MzView>
</template>

<style lang="scss">
.mz-pane-companion {
  position: absolute; display: flex; flex-direction: column; align-items: center; justify-content: center;
  box-sizing: border-box; padding: 0 20px; overflow: hidden; pointer-events: none;
}
.mz-pane-companion__background {
  position: absolute; pointer-events: none;
  /* #ifdef APP-ANDROID */
  // 将下方三色渐变预采样到 16×24，避免滑动左栏时重复计算整个右栏的渐变。
  background-image: url("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAYCAIAAAB8wupbAAAA2UlEQVR4AV3BuZHYMAAEMKyH/Xd6yUXO1hSpzwLy9/eHiCVuiVPckiFxiEfEErfEMohHxBK3xCkYThGX2BKPmGIQcYkt8YgpCIZYYks8YktcBrElHrElHsEwJR6xJR4xBRkSp9iCOMUUSzAcYgviFFMscRnEFMQppljiUochiFNMscRLLTWIQ2xBvNRS23CIKYiXWupWBhHESy11q9OQeKmlbvWf4VJL3eqrNVBL3eqrtY2ibvXVehtqq6/WR/ljqa/WRx1GfbU+6jG8tD7qpaZhaX3US011+Afc8DZhDRW6aQAAAABJRU5ErkJggg==");
  background-size: 100% 100%; background-repeat: no-repeat;
  /* #else */
  background-color: #f7f6f5; background-image: linear-gradient(155deg, #f8f2ed 0%, #f8f7f6 51%, #f3f4f6 100%);
  /* #endif */
}
.mz-pane-companion__art { position: relative; width: 106px; height: 83px; margin-bottom: 15px; }
.mz-pane-companion__back {
  position: absolute; left: 7px; top: 8px; width: 78px; height: 53px; transform: rotate(-10deg);
  border-radius: 10px; background-color: #e9ded8; border: 1px solid #e1d4ce;
}
.mz-pane-companion__sheet {
  position: absolute; left: 20px; top: 22px; width: 78px; height: 54px; display: flex; flex-direction: row;
  box-sizing: border-box; overflow: hidden; border-radius: 10px; border: 1px solid #d6cac3; background-color: #fffdfa;
}
.mz-pane-companion__sidebar {
  width: 24px; height: 100%; align-items: center; background-color: #f6efea; border-right: 1px solid #e7ddd6;
}
.mz-pane-companion__selection { width: 13px; height: 4px; margin-top: 13px; border-radius: 2px; background-color: #cfb3a5; }
.mz-pane-companion__copy { display: flex; flex-direction: column; padding: 13px 0 0 8px; }
.mz-pane-companion__line { width: 29px; height: 4px; border-radius: 2px; background-color: #dcd5cf; }
.mz-pane-companion__line--short { width: 19px; margin-top: 6px; background-color: #ebe6e1; }
.mz-pane-companion__title { text-align: center; font-size: 17px; line-height: 25px; font-weight: 600; color: #5d554f; }
.mz-pane-companion__hint { margin-top: 6px; text-align: center; font-size: 13px; line-height: 20px; color: #716b67; }
</style>
