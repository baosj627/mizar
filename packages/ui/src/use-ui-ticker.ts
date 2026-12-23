import { onMounted, onUnmounted, useOptionalPageContext, watch } from '@mizar/vue';
/** Page-aware UI scheduling. No timer survives unmount or runs in a hidden page. */
export function useUiTicker(tick: () => void, interval: () => number, enabled: () => boolean, resume?: () => void) {
  const page = useOptionalPageContext();
  // 预建/保留页可在第一次 show 之前挂载；它不会补发 hide，必须读取初始可见态。
  let mounted = false; let hidden = page?.visible === false; let timer: ReturnType<typeof setTimeout> | undefined;
  function stop() { if (timer !== undefined) clearTimeout(timer); timer = undefined; }
  function schedule() {
    stop();
    if (!mounted || hidden || !enabled()) return;
    timer = setTimeout(() => { timer = undefined; if (!mounted || hidden || !enabled()) return; tick(); schedule(); }, Math.max(16, interval()));
  }
  watch(() => [interval(), enabled()], schedule);
  onMounted(() => { mounted = true; schedule(); });
  const stopHide = page?.on('hide', () => { hidden = true; stop(); });
  const stopShow = page?.on('show', () => { hidden = false; if (mounted) { resume?.(); schedule(); } });
  onUnmounted(() => { mounted = false; stop(); stopHide?.(); stopShow?.(); });
  return { restart: schedule, stop };
}
