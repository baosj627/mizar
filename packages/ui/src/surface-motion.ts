import { FLUID_MOTION } from './motion-profile.ts';

/** 可逆过渡以目标状态选时长。调用者指定的 0 必须保留，不能被默认值覆盖。 */
export function popupMotion(open: boolean, instant: boolean, override?: string | number) {
  const custom = Number(override);
  const duration = instant ? 0 : Number.isFinite(custom) && custom >= 0
    ? custom : open ? FLUID_MOTION.sheetIn : FLUID_MOTION.sheetOut;
  return {
    duration,
    easing: open ? FLUID_MOTION.settle : FLUID_MOTION.exit,
    maskDuration: Math.min(duration, open ? 165 : 140),
  };
}

/** 仅交给渲染器的 :active 状态，按下和抬起不需要 JS 触摸回调。 */
export const pressMotionVars = Object.freeze({
  '--mz-press-in': FLUID_MOTION.pressIn + 'ms',
  '--mz-press-out': FLUID_MOTION.pressOut + 'ms',
  '--mz-press-transform': 'scale(' + FLUID_MOTION.pressScale + ')',
  '--mz-press-curve': FLUID_MOTION.settle,
});
