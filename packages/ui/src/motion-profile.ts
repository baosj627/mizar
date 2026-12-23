/** 时长以毫秒计。曲线保持单调、不越过终点；滑动跟踪本身不用补间。 */
export const FLUID_MOTION = Object.freeze({
  push: 400, pop: 330, reverse: 245, fade: 195, cancel: 205, cover: 170,
  settle: 'cubic-bezier(.22,.58,.32,1)',
  exit: 'cubic-bezier(.32,.08,.58,1)',
  sharedIn: 270, sharedOut: 220,
  sheetIn: 250, sheetOut: 190, tab: 155, tabContent: 120,
  image: 155, pressIn: 85, pressOut: 155, pressScale: .975,
});

/** 只接受宿主明确上报的轻量偏好。老基座不靠机型、屏幕大小猜测。 */
export function readLightMotion(info: unknown): boolean {
  if (!info || typeof info !== 'object') return false;
  return Object.getOwnPropertyDescriptor(info, 'lightMotion')?.value === true;
}
