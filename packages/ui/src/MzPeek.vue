<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzImage } from '@mizar/ui-platform';
import { usePeekHost } from './peek-host.ts';
import { FLUID_MOTION } from './motion-profile.ts';
import { usePeekSource, type PeekItem } from './peek-source.ts';
import { useWindowInfo } from './use-window-info.ts';
import MzPeekLayer from './MzPeekLayer.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps<{
  host?: ReturnType<typeof usePeekHost<PeekItem>>;
  item?: PeekItem;
  label?: string;
}>();
const emit = defineEmits<{ open: [item: PeekItem] }>();
function localHost() {
  const info = useWindowInfo();
  return usePeekHost({
    screen() {
      const win = info.value, safe = win?.safeAreaInsets;
      return { width: win?.windowWidth ?? 0, height: win?.windowHeight ?? 0,
        safeTop: safe?.top, safeBottom: safe?.bottom, safeLeft: safe?.left, safeRight: safe?.right };
    }
  });
}
// 普通卡片可直接使用 #trigger。虚拟列表传入列表外唯一的 host，行中不创建实例。
const controller = props.host ?? localHost();
const { entry, motion, geometry, moving, shown, opening, dismiss, open, close } = controller;
const { flight } = motion;
const source = usePeekSource(controller.port, item => emit('open', item));
function press() { if (props.item) source.preview(props.item); }
function tap() { if (props.item) source.tap(props.item); }
const imageStyle = computed(() => {
  const { left, top, width, height } = geometry.value.imageFrame;
  return { left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px' };
});
</script>

<template>
  <MzView v-if="item && $slots.trigger" :id="source.imageId(item.id)" v-bind="$attrs" @longpress="press" @tap="tap">
    <slot name="trigger" />
  </MzView>
  <MzPeekLayer v-if="entry || flight" :local="!host" :passthrough="!entry">
    <MzView v-if="entry" class="mz-peek mz-press-overlay" :class="{ 'mz-peek--motion': motion.enabled() }"
      :style="{ opacity: shown ? 1 : 0 }" :flatten="false" :event-through="false"
      role="dialog" aria-modal="true" :aria-label="label || '快速预览'">
      <MzView class="mz-peek__mask" @tap="dismiss" />
      <slot name="preview" :item="entry.item" :geometry="geometry" :shown="shown" :opening="opening" :moving="moving" :open="open" :close="close">
        <MzView class="mz-peek__image" :style="imageStyle">
          <MzImage v-if="entry.item.image" class="mz-peek__photo" :style="{ opacity: moving ? 0 : 1 }" :src="entry.item.image"
            mode="aspectFill" :fade="false" :lazy-load="false" @tap="open()" />
          <MzView class="mz-peek__close" aria-label="关闭预览" accessibility-label="关闭预览" role="button" @tap="dismiss">
            <MzView class="mz-peek__stroke" /><MzView class="mz-peek__stroke mz-peek__stroke--reverse" />
          </MzView>
        </MzView>
      </slot>
    </MzView>
    <MzView v-if="flight" :key="flight.key" class="mz-peek__flight" :style="[flight.style, { transitionTimingFunction: FLUID_MOTION.settle }]"
      :flatten="false" :event-through="true" :user-interaction-enabled="false" aria-hidden="true">
      <slot name="flight" :content="flight.content" :sequence="flight.key" :stop="motion.stop">
        <MzImage class="mz-peek__photo" :src="flight.content.image" mode="aspectFill" :fade="false" :lazy-load="false" @error="motion.stop" />
      </slot>
    </MzView>
  </MzPeekLayer>
</template>

<style lang="scss">
.mz-peek, .mz-peek__mask { position: absolute; top: 0; left: 0; right: 0; bottom: 0; }
.mz-peek { z-index: 810; }
.mz-peek--motion { transition: opacity 145ms ease-out; }
.mz-peek__mask { background-color: rgba(12, 16, 25, .47); }
.mz-peek__image { position: absolute; border-radius: 44rpx; overflow: hidden; background-color: #fff; }
.mz-peek__photo { width: 100%; height: 100%; }
.mz-peek__close { position: absolute; top: 12rpx; right: 12rpx; width: 88rpx; height: 88rpx; border-radius: 44rpx; background-color: rgba(16,19,27,.76); }
.mz-peek__stroke { position: absolute; top: 42rpx; left: 26rpx; width: 36rpx; height: 4rpx; background-color: #fff; transform: rotate(45deg); }
.mz-peek__stroke--reverse { transform: rotate(-45deg); }
.mz-peek__flight {
  position: absolute;
  z-index: 811;
  pointer-events: none;
  overflow: hidden;
  transition-property: transform, opacity;
}
</style>
