/** Only renderer measurements enter this calculation; text length is irrelevant. */
export function noticeMarquee(viewportWidth: number, textWidth: number, speed: number, gap: number) {
  const valid = [viewportWidth, textWidth].every(value => Number.isFinite(value) && value > 0);
  const velocity = Number.isFinite(speed) ? Math.max(0, Math.min(speed, 1000)) : 40;
  const spacing = Number.isFinite(gap) ? Math.max(0, Math.min(gap, 1000)) : 32;
  const overflow = valid && textWidth > viewportWidth + .5;
  const stride = valid ? textWidth + spacing : 0;
  return { overflow, stride, duration: overflow && velocity > 0 ? stride / velocity : 0 };
}
