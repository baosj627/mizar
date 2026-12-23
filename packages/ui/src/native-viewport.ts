import { computed, onUnmounted, ref, useOptionalPageContext, watch } from '@mizar/vue';
import { isAndroidHost, supportsAttachedViewport, usesViewportEventIdentity } from './native-viewport-capability.ts';

let sequence = 0;

/** 原生统一曝光队列负责测量；每个节点不另开定时器、不逐帧走 Bridge 查询。 */
export function useNativeViewport(active: () => boolean, options: { completed?(): boolean; resumeAtRetainedPosition?(): boolean } = {}) {
  const page = useOptionalPageContext();
  const attached = supportsAttachedViewport();
  const eventIdentity = usesViewportEventIdentity();
  const id = `mz-viewport-${++sequence}`;
  const visible = ref(false), shown = ref(page?.visible !== false), revision = ref(0);
  const alive = ref(!page?.unloaded);
  // Experimental hosts only: stable Android hosts do not advertise this capability.
  // The mounted-node empty-array setter works, but real unmount/create races remain unaccepted.
  const observing = computed(() => alive.value && shown.value && active() && !(attached && options.completed?.()));
  const stops: (() => void)[] = [];
  // Only retained motion owners can supply independent evidence of a preserved scroll
  // position. Images/lazy admission still require a fresh native event every time.
  const resume = options.resumeAtRetainedPosition ? ref(false) : undefined;
  let lastReportedVisible = false;
  const reset = () => {
    revision.value++;
    visible.value = false;
    if (resume) resume.value = observing.value && lastReportedVisible && options.resumeAtRetainedPosition!();
  };
  stops.push(watch(observing, reset, { flush: 'sync' }));
  if (page) {
    stops.push(page.on('hide', () => { shown.value = false; }));
    stops.push(page.on('show', () => { if (!page.unloaded) shown.value = true; }));
    stops.push(page.on('unload', dispose));
  }
  function dispose() {
    if (!alive.value) return;
    alive.value = false;
    reset();
    for (const stop of stops.splice(0)) stop();
  }
  onUnmounted(dispose);
  let observedOnce = false;
  let scene = 'mizar-viewport';
  function buildAttrs() {
    // 从未观察的本地图/立即加载图不发送 scene：Android 会把非空 scene 也视为
    // non-flatten 属性。
    if (!observing.value && !observedOnce) return {};
    observedOnce = true;
    const version = revision.value;
    const change = (value: boolean) => {
      if (!observing.value || revision.value !== version) return;
      if (resume) { lastReportedVisible = value; resume.value = false; }
      visible.value = value;
    };
    if (attached) return {
      // An observed image already required a real View for exposure. Keep it so
      // after release: removing the observer must never replace the image node.
      flatten: false,
      'intersection-observers': observing.value ? [{ thresholds: [0], initialRatio: 0 }] : [],
      onIntersection: (event: unknown) => {
        const detail = (event as { detail?: { intersectionRatio?: unknown } })?.detail;
        const ratio = detail?.intersectionRatio;
        if (typeof ratio === 'number' && Number.isFinite(ratio)) change(ratio > 0);
      },
    };
    // Android 4.2 和 iOS LynxUIContext 已按 sign 观察 uiappear/uidisappear。再传 ID
    // 会注册第二份全局曝光，Android 清空时还会报错。隐藏时仅失效旧回调，恢复时换场景，
    // 让原生对同一位置的节点也重新派发首次曝光；其他端保留原来的 ID 协议。
    if (eventIdentity && observing.value) scene = `${id}-${version}`;
    return {
      ...(eventIdentity ? {} : { 'exposure-id': observing.value ? `${id}-${version}` : undefined }),
      'exposure-scene': scene,
      'exposure-area': '0%',
      onUiappear: () => change(true),
      onUidisappear: () => change(false),
    };
  }
  // Android 已准入图无需重发曝光；未准入图在隐藏时保留原绑定，显示时才换新场景。
  // 同步 reset 仍递增 revision、取消排队，因此旧回调不能重新准入。
  const retain = !attached && isAndroidHost() && options.completed;
  const attrs = computed<ReturnType<typeof buildAttrs>>(previous =>
    previous && observedOnce && retain && active() && (retain() || !shown.value) ? previous : buildAttrs());
  return { visible: resume ? computed(() => visible.value || (resume.value && options.resumeAtRetainedPosition!())) : visible, attrs };
}
