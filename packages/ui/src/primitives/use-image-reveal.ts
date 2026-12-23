import { computed, onUnmounted, ref, useAttrs, watch } from '@mizar/vue';
import type { MzImageProps } from '../image.ts';
import { imageRevealHistory } from '../image-reveal-history.ts';
import { useLightMotion, useReducedMotion } from '../motion-preference.ts';
import { FLUID_MOTION } from '../motion-profile.ts';
import { useOptionalWorkBudget } from '../optional-work.ts';
import { renderStyle } from '../render-style.ts';

const timing = {
  animationDuration: FLUID_MOTION.image + 'ms',
  animationTimingFunction: FLUID_MOTION.settle,
};

/** Web/小程序在 load 后淡入；App 在交付 src 前配置原生图片过渡，不动画图片绘制节点。 */
export function useImageReveal(
  props: Readonly<MzImageProps>,
  source: () => string,
  emitLoad: (event: unknown) => void,
  emitError: (event: unknown) => void,
  native = false,
) {
  const revealing = ref(false), candidate = ref(false), revision = ref(0);
  const reduced = useReducedMotion(), light = useLightMotion(), budget = useOptionalWorkBudget();
  const enabled = () => !reduced.value && !light.value;
  const attrs = useAttrs();
  const ownsMotion = () => Object.keys(renderStyle(attrs.style)).some(name =>
    name === 'opacity' || name.startsWith('animation') || name.startsWith('transition'));
  let alive = true;
  watch(() => [props.src, source(), props.fade] as const, () => {
    revision.value++;
    revealing.value = false;
    // 固定当前源的候选状态：load 登记历史后不能立刻关闭正在执行的原生过渡。
    // 只在换源与加载完成时取预算快照，避免整屏图片订阅滚动。缓存回显不播。
    candidate.value = source() === props.src && props.fade !== false && /^https?:\/\//i.test(props.src)
      && !imageRevealHistory.hasDisplayed(props.src) && !budget?.blocked.value && enabled() && !ownsMotion();
  }, { immediate: true, flush: 'sync' });
  onUnmounted(() => { alive = false; });

  const events = computed(() => {
    const generation = revision.value, original = props.src, rendered = source();
    let loaded = false;
    // 旧节点的迟到事件不能让新图提前淡入，也不能作为新图的加载结果上报。
    const current = () => alive && !!rendered && generation === revision.value
      && original === props.src && rendered === source();
    return {
      onLoad(event: unknown) {
        if (!current()) return;
        if (!loaded) {
          loaded = true;
          const first = imageRevealHistory.firstDisplay(original);
          if (!native && first && candidate.value && !budget?.blocked.value && enabled()) revealing.value = true;
        }
        emitLoad(event);
      },
      onError(event: unknown) {
        if (!current()) return;
        revealing.value = false;
        emitError(event);
      },
    };
  });
  // 调用方已有透明度或动画时让权；不覆盖页面定制效果。
  return {
    revealAttrs: () => revealing.value && enabled() && !ownsMotion()
      ? { class: [attrs.class, 'mz-image', 'mz-image--reveal'], style: [attrs.style, timing] } : {},
    nativeTransition: (): 'fadeIn' | 'none' => candidate.value && enabled() && !ownsMotion() ? 'fadeIn' : 'none',
    events,
  };
}
