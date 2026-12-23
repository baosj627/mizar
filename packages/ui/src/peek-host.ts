import { computed, onScopeDispose, ref, shallowRef, useOptionalPageContext, watch } from '@mizar/vue';
import { mz } from '@mizar/core';
import { overlayBack } from './overlay-back.ts';
import { peekGeometry, type PeekWindow } from './peek-geometry.ts';
import { useSharedElement, type SharedElementRect } from './shared-element.ts';
import type { RouteMotion } from './route-motion.ts';
import { FLUID_MOTION } from './motion-profile.ts';
import type { PeekItem, PeekPort } from './peek-source.ts';

type Source = { id: string; origin: string; image: string; width: number };
type Session<T extends PeekItem> = {
  item: T; source: Source; open: Parameters<PeekPort<T>['preview']>[2]; originKey?: string;
};
type Intent = {
  source: Source; itemId: string; time: number; selected?: string;
  box?: SharedElementRect | null; measurement?: Promise<SharedElementRect | null>;
};
type Presentation = Pick<RouteMotion, 'kind' | 'fromKey' | 'toKey' | 'sequence' | 'frames' | 'backPose'>;
interface PeekOptions {
  screen(): PeekWindow;
  active?(): boolean;
  resolveOrigin?(pageKey?: string): string | undefined;
  interactive?(origin: string): boolean;
  registerBack?(dismiss: () => void): () => void;
  dismiss?(): void;
  runFrom?(origin: string, action: () => void | Promise<void>, pageKey?: string): void | Promise<void>;
  sequence?(): number | undefined;
  imageWidth?: number;
  /** 目标页延迟挂载时，由首图回执交接；不改变返回和关闭的时序。 */
  waitForImage?: boolean;
}

/** 一份预览、一道飞图。列表、目标页面可以分开挂载；应用只负责把真实路由回执交给 present。 */
export function usePeekHost<T extends PeekItem>(options: PeekOptions) {
  const page = useOptionalPageContext();
  const motion = useSharedElement<{ image: string; width: number; detailKey?: string; returning?: boolean }>(options.screen);
  const geometry = computed(() => peekGeometry(options.screen()));
  const painted = ref<number>();
  const moving = computed(() => {
    const flight = motion.flight.value;
    return flight?.style.opacity === 1 && (!options.waitForImage || !flight.content.returning || painted.value === flight.key);
  });
  // 返程图首次解码可能比路由慢一两帧。在它实际就绪前，让原图随原页面一起淡出。
  function flightReady(key: number) {
    if (options.waitForImage && motion.flight.value?.key === key && motion.flight.value.content.returning) painted.value = key;
  }
  const entry = shallowRef<Session<T> | null>(null);
  const shown = ref(false), opening = ref(false);
  const links = new Map<string, { source: Source; selected?: string }>();
  const readers = new Map<string, Parameters<PeekPort<T>['detail']>[1]>();
  const fullWidth = options.imageWidth ?? 0;
  let pending: Intent | undefined;
  let releaseBack: (() => void) | undefined;
  let exitTimer: ReturnType<typeof setTimeout> | undefined;
  let version = 0, disposed = false;
  function reset() {
    ++version;
    motion.stop();
    clearTimeout(exitTimer);
    releaseBack?.();
    releaseBack = undefined;
    pending = undefined;
    entry.value = null;
    shown.value = opening.value = false;
  }
  function active() {
    return !disposed && page?.visible !== false && options.active?.() !== false;
  }
  function sourceOf(image: string, id: string, width: number, key?: string): Source | undefined {
    const origin = options.resolveOrigin ? options.resolveOrigin(key) : (key ?? page?.key ?? '');
    if (active() && origin !== undefined && options.interactive?.(origin) !== false) return { id, image, width, origin };
  }
  function prepare(...[item, id, width, key]: Parameters<PeekPort<T>['prepare']>) {
    pending = undefined;
    const source = sourceOf(item.image, id, width, key);
    if (!source?.image || !motion.enabled()) return;
    const measurement = motion.measure(id);
    const intent: Intent = { source, itemId: item.id, time: Date.now(), measurement };
    pending = intent;
    // 测量与导航并行；不能为了转场推迟点击。
    void measurement.then(box => { intent.box = box; });
  }
  function dismiss() {
    if (options.dismiss) options.dismiss();
    else close();
  }
  function preview(...[item, id, open, width, key]: Parameters<PeekPort<T>['preview']>) {
    if (entry.value) return;
    const source = sourceOf(item.image, id, width, key);
    if (!source) return;
    reset();
    const session = { item, source, open, originKey: key };
    entry.value = session;
    shown.value = true;
    releaseBack = options.registerBack?.(dismiss) ?? overlayBack.register({ dismiss, priority: () => 810 });
    mz.uiHaptic?.('press');
    if (!motion.enabled() || !source.image) return;
    void motion.measure(id).then(box => {
      if (box && entry.value === session && shown.value && !opening.value)
        motion.play(box, geometry.value.imageFrame, source, 190, undefined, options.waitForImage);
    });
  }
  function close(image = entry.value?.source.image, animate = true) {
    const session = entry.value;
    if (!session || !shown.value) return;
    shown.value = false;
    pending = undefined;
    if (!motion.enabled()) { reset(); return; }
    motion.stop();
    exitTimer = setTimeout(reset, 155);
    if (!image || !animate) return;
    const start = geometry.value.imageFrame;
    void motion.measure(session.source.id).then(box => {
      if (entry.value !== session || !box) return;
      clearTimeout(exitTimer);
      motion.play(start, box, { image, width: fullWidth, returning: true }, 180);
      exitTimer = setTimeout(reset, 235);
    });
  }
  async function open(image = entry.value?.source.image, animate = true) {
    const session = entry.value;
    if (!session || opening.value || !shown.value) return;
    const { source, originKey, item } = session;
    if (!active() || options.interactive?.(source.origin) === false) { reset(); return; }
    opening.value = true;
    const intent: Intent = { source, itemId: item.id, time: Date.now(), selected: image,
      box: animate ? geometry.value.imageFrame : null };
    pending = intent;
    const current = () => active() && entry.value === session && shown.value && pending === intent;
    const action = () => session.open(current);
    try {
      if (options.runFrom) await options.runFrom(source.origin, action, originKey);
      else await action();
    } finally {
      if (entry.value === session) opening.value = false;
    }
  }
  const port: PeekPort<T> = {
    visible: () => !!entry.value, prepare, preview,
    detail(key, read) {
      readers.set(key, read);
      return () => { if (readers.get(key) === read) readers.delete(key); };
    },
    preferredImage: key => links.get(key)?.selected,
    movingHero: key => moving.value && motion.flight.value?.content.detailKey === key,
    imageHandoff(detailKey) {
      const current = motion.flight.value;
      if (!options.waitForImage || !current || current.content.returning || current.content.detailKey !== detailKey || !moving.value) return;
      const key = current.key;
      return () => motion.targetReady(key);
    }
  };

  // 只匹配本次操作、本次源页面、实际提交的目标页面。返回时必须重新量原节点；已回收行不飞。
  function present(route: Presentation, itemId: string, origin = route.fromKey, destination?: SharedElementRect) {
    if (!active() || !motion.enabled()) return false;
    const entering = route.kind === 'push';
    const detailKey = entering ? route.toKey : route.fromKey;
    const pane = route.frames[detailKey];
    if (!pane) return false;
    const hero = destination ?? { left: pane.left, top: pane.top, width: pane.width, height: pane.width };
    const valid = (token: number) => token === version && (!options.sequence || options.sequence() === route.sequence);
    if (entering) {
      const intent = pending;
      if (!intent || intent.itemId !== itemId || intent.source.origin !== origin || Date.now() - intent.time > 5000) return false;
      const { source, selected, box } = intent;
      reset();
      links.set(detailKey, { source, selected });
      if (box === null) return false;
      const content = { image: selected || source.image, width: selected ? fullWidth : source.width, detailKey };
      if (!content.image) return false;
      if (box) return motion.play(box, hero, content, FLUID_MOTION.sharedIn - 20, undefined, options.waitForImage);
      const token = version;
      void intent.measurement?.then(rect => {
        if (rect && valid(token)) motion.play(rect, hero, content, FLUID_MOTION.sharedIn - 50, undefined, options.waitForImage);
      });
      return true;
    }
    const link = links.get(detailKey);
    if (route.kind !== 'pop' || !link || link.source.origin !== route.toKey) return false;
    const item = readers.get(detailKey)?.();
    if (!item?.image || Math.abs(item.scrollTop) > 12) return false;
    reset();
    const token = version;
    void motion.measure(link.source.id).then(rect => {
      if (rect && valid(token)) motion.play({ ...hero, top: hero.top - item.scrollTop }, rect,
        { image: item.image, width: fullWidth, detailKey, returning: true }, FLUID_MOTION.sharedOut - 30, route.backPose && { ...route.backPose, pane });
    });
    return true;
  }
  function retain(keys: readonly string[]) {
    for (const key of links.keys()) if (!keys.includes(key)) links.delete(key);
  }
  watch([() => options.screen().width, () => options.screen().height, active], reset);
  const unbind = page?.on('hide', reset);
  onScopeDispose(() => { disposed = true; unbind?.(); reset(); readers.clear(); links.clear(); });
  return { port, entry, geometry, motion, moving, flightReady, shown, opening, open, close, dismiss, reset, present, retain };
}
