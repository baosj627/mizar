<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatSwiper from '../../../primitives/MzCompatSwiper.vue';
import MzCompatSwiperItem from '../../../primitives/MzCompatSwiperItem.vue';
import MzCompatImage from '../../../primitives/MzCompatImage.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';
import MzCompatViewPager from '../../../primitives/MzCompatViewPager.vue';
import MzCompatViewPagerItem from '../../../primitives/MzCompatViewPagerItem.vue';

/**
 * Swiper 轮播图（Lynx 原生分页容器实现）。
 *
 * 对外保持 uView 的 list/current/change/click/indicator API；Native 使用 Lynx XElement
 * 的 viewpager/viewpager-item，Web 使用 x-swiper/x-swiper-item。Native 的自动播放通过
 * selectTab 驱动原生分页，循环通过首尾哨兵归位，避免在 scroll-view/list 中用
 * transform 搬运 image 合成层造成图片丢失或手势冲突。
 * 微信小程序独立使用原生 swiper 的 current/autoplay/circular，不复用 Lynx 的
 * 哨兵页和 selectTab 指令缓存，手势翻页后仍由微信维护自动播放节奏。
 *
 * Web（公众号 H5）：x-swiper 的 circular 模式用 JS 模拟拖动，松手只按距离吸附到最近一页，
 * 手机上正常的快速轻扫一律弹回（「手势滑动不了」）。所以 Web 分支用非 circular 的 x-swiper，
 * 即浏览器原生横向滚动 + scroll-snap（每页 scroll-snap-stop: always，一次轻扫翻一页），
 * 循环由本组件在首尾各放 WEB_LOOP_PAD 个克隆页（按下标取模，与图片张数无关），滚动停稳时瞬间归位到对应真实页，
 * 自动播放也由本组件的定时器驱动（手指按下暂停、停稳后恢复）。x-swiper 自带的
 * current / autoplay / circular 行为一律不启用，免得与手势打架。
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from '@mizar/vue';

import { $u } from "../../runtime";
import { useOptionalPageContext } from '@mizar/vue';
// #ifdef APP-ANDROID
import { useOptionalWorkBudget } from '@mizar/ui/internal/optional-work';
// #endif
import UIcon from "../u-icon/u-icon.vue";
import { SwiperProps } from "./types";



const props = defineProps(SwiperProps);

const emit = defineEmits<{
  (e: "click", index: number): void;
  (e: "change", index: number): void;
}>();

const swiperRef = ref<any>(null);
const activeIndex = ref(0);
const nativePageIndex = ref(0);

interface NativeSlide {
  item: any;
  key: string;
  logicalIndex: number;
}

let componentMounted = false;
let autoplayRunId = 0;
let autoplayTimer: ReturnType<typeof setTimeout> | undefined;
let nativeRecenterTimer: ReturnType<typeof setTimeout> | undefined;
let nativePagerRetired = false;
let suppressTapUntil = 0;

function detectWebRuntime(): boolean {
  const globals = globalThis as any;
  const platform = String(
    globals.lynx?.SystemInfo?.platform ?? globals.SystemInfo?.platform ?? "",
  ).toLowerCase();
  return platform === "web" || platform === "web-ssr";
}

const isWebRuntime =
  typeof __MIZAR_TARGET__ !== 'undefined' ? __MIZAR_TARGET__ === 'web' : detectWebRuntime();
const isMiniProgramRuntime =
  typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'taro';

// A retained native page stays mounted when covered. Stop only the autoplay
// clock: preserve its pager, current index and any manual paging commands.
const autoplayPage = !isMiniProgramRuntime ? useOptionalPageContext() : undefined;
// #ifdef APP-ANDROID
const scrollBusy = useOptionalWorkBudget()?.scrollBusy;
// #endif
const stopHide = autoplayPage?.on('hide', pauseAutoplay);
const stopUnload = autoplayPage?.on('unload', () => { retireNativePager(); pauseAutoplay(); });
const stopShow = autoplayPage?.on('show', () => { if (componentMounted) restartAutoplay(); });

const listLen = computed(() => props.list.length);

function normalizeIndex(value: number | string): number {
  const length = listLen.value;
  if (length <= 0) return 0;
  const raw = Math.floor(Number(value));
  const index = isFinite(raw) ? raw : 0;
  return Math.min(Math.max(0, index), length - 1);
}

activeIndex.value = normalizeIndex(props.current);
const miniProgramCurrent = ref(activeIndex.value);
const miniProgramSmooth = ref(true);
const miniProgramInterval = computed(() => {
  const value = Number(props.interval);
  return Math.max(500, Number.isFinite(value) ? value : 3000);
});
const miniProgramDuration = computed(() => {
  if (!miniProgramSmooth.value) return 0;
  const value = Number(props.duration);
  return Math.max(0, Number.isFinite(value) ? value : 500);
});

function getStableItemKey(item: any, index: number): string {
  if (item && typeof item === "object" && item.id != null)
    return String(item.id);
  return String(index);
}

const nativeLoopEnabled = computed(() => props.circular && listLen.value > 1);

// 保留分页容器以维持原生下标/手势，仅让可见页与相邻物理页持有图片。
// 到达首尾时也预备哨兵对应的真实页，瞬时归位不用重新创建当前图片。
const nativeImageTarget = ref<number | null>(null);
const nativeTeleportFrom = ref<number | null>(null);
const nativeImageTraversing = ref(false);
// 只约束初次挂图。分页器、实体页与循环哨兵仍使用原来的 key 和位置。
const nativeFirstImageOnly = ref(!isWebRuntime && !isMiniProgramRuntime && props.deferNeighbors);
let nativeSelectTicket = 0;
function inNativeImageWindow(index: number, center: number) {
  if (Math.abs(index - center) <= 1) return true;
  if (!nativeLoopEnabled.value) return false;
  const last = listLen.value;
  if (center === 1 && index === last || center === last && index === 1) return true;
  return center === 0 && Math.abs(index - last) <= 1 ||
    center === last + 1 && Math.abs(index - 1) <= 1;
}
function admitsNativeImage(index: number) {
  if (nativeFirstImageOnly.value) return index === nativePageIndex.value;
  const center = nativePageIndex.value, target = nativeImageTarget.value;
  if (index === nativeTeleportFrom.value || inNativeImageWindow(index, center)) return true;
  if (target === null) return false;
  return inNativeImageWindow(index, target) || nativeImageTraversing.value &&
    index >= Math.min(center, target) && index <= Math.max(center, target);
}

const nativeSlides = computed<NativeSlide[]>(() => {
  const slides = props.list.map((item: any, index: number) => ({
    item,
    key: `item-${getStableItemKey(item, index)}`,
    logicalIndex: index,
  }));
  if (!nativeLoopEnabled.value) return slides;
  const lastIndex = slides.length - 1;
  return [
    { ...slides[lastIndex], key: `clone-head-${slides[lastIndex].key}` },
    ...slides,
    { ...slides[0], key: `clone-tail-${slides[0].key}` },
  ];
});

function logicalToPhysical(index: number): number {
  return nativeLoopEnabled.value ? index + 1 : index;
}

function physicalToLogical(index: number): number {
  const length = listLen.value;
  if (length <= 0) return 0;
  if (!nativeLoopEnabled.value) return normalizeIndex(index);
  if (index <= 0) return length - 1;
  if (index >= length + 1) return 0;
  return index - 1;
}

nativePageIndex.value = logicalToPhysical(activeIndex.value);

// ==================== Web：原生横向滚动 + 克隆页循环 ====================

/**
 * Web 每侧克隆页数：连续快速翻页（手指按着时不归位）最多能越过这么多页才碰到滚动尽头。
 * 按下标取模生成，与图片张数无关：2 张图、或刚被自动播放带到尾部克隆页时，也有同样的余量
 */
const WEB_LOOP_PAD = 5;
/** 手指离开后，没有滚动（点按、竖向滑页面、刚好停在吸附点）时等这么久再归位 */
const WEB_SETTLE_GRACE_MS = 180;
/** 丢了 touchend / scrollend 时的兜底：超过这么久的按下 / 滚动状态不再当真 */
const WEB_TOUCH_STALE_MS = 10000;
const WEB_SCROLL_STALE_MS = 1500;

const webLoopPad = computed(() => (nativeLoopEnabled.value ? WEB_LOOP_PAD : 0));

const webSlides = computed<NativeSlide[]>(() => {
  const slides = props.list.map((item: any, index: number) => ({
    item,
    key: `item-${getStableItemKey(item, index)}`,
    logicalIndex: index,
  }));
  const pad = webLoopPad.value;
  const length = slides.length;
  if (!pad) return slides;
  const result: NativeSlide[] = [];
  for (let offset = -pad; offset < length + pad; offset += 1) {
    const slide = slides[((offset % length) + length) % length];
    result.push(
      offset >= 0 && offset < length
        ? slide
        : { ...slide, key: `clone${offset}-${slide.key}` },
    );
  }
  return result;
});

function webLogicalToPhysical(index: number): number {
  return webLoopPad.value + index;
}

function webPhysicalToLogical(index: number): number {
  const length = listLen.value;
  if (length <= 0) return 0;
  const pad = webLoopPad.value;
  if (!pad) return normalizeIndex(index);
  return (((index - pad) % length) + length) % length;
}

/** 克隆页换成同一张的真实页；不循环时原样返回 */
function webCanonicalPhysical(index: number): number {
  return webLogicalToPhysical(webPhysicalToLogical(index));
}

function readWebPhysical(event: any): number | null {
  const detail = event?.detail || event || {};
  const raw = Math.floor(
    Number(detail.current ?? detail.index ?? detail.position),
  );
  if (!isFinite(raw)) return null;
  return Math.min(Math.max(0, raw), Math.max(0, webSlides.value.length - 1));
}

let webPageIndex = webLogicalToPhysical(activeIndex.value);
let webMountKey = "";
let webMountIndex = webPageIndex;
let webTouching = false;
let webTouchAt = 0;
let webScrolling = false;
let webScrollAt = 0;
let webDragScroll = false;
let webProgrammaticScroll = false;
let webRealignOnSettle = false;
let webSettleTimer: ReturnType<typeof setTimeout> | undefined;

function clearWebSettleTimer() {
  if (webSettleTimer !== undefined) {
    clearTimeout(webSettleTimer);
    webSettleTimer = undefined;
  }
}

function resetWebGesture() {
  clearWebSettleTimer();
  webTouching = false;
  webScrolling = false;
  webDragScroll = false;
  webProgrammaticScroll = false;
  webRealignOnSettle = false;
}

/**
 * x-swiper 的起始页，按渲染 key 记一次：current 属性只在元素重建时变化。
 * 绑到会变的索引上，属性更新晚到主线程时 x-swiper 会把页面从手指下拽走。
 */
function webStartIndexFor(key: string): number {
  if (key !== webMountKey) {
    webMountKey = key;
    webMountIndex = webLogicalToPhysical(normalizeIndex(activeIndex.value));
    webPageIndex = webMountIndex;
    resetWebGesture();
  }
  return webMountIndex;
}

function isWebScrollingFresh(): boolean {
  return webScrolling && Date.now() - webScrollAt < WEB_SCROLL_STALE_MS;
}

function isWebGestureBusy(): boolean {
  return (
    (webTouching && Date.now() - webTouchAt < WEB_TOUCH_STALE_MS) ||
    isWebScrollingFresh()
  );
}

function markWebScrolling() {
  webScrolling = true;
  webScrollAt = Date.now();
}

function syncWebActive(physicalIndex: number) {
  const index = webPhysicalToLogical(physicalIndex);
  if (index === activeIndex.value) return;
  activeIndex.value = index;
  emit("change", index);
}

const swiperRenderKey = computed(() => {
  const contentKey = props.list.map(getStableItemKey).join("|");
  if (isMiniProgramRuntime) return `mp-${contentKey}`;
  // Web 不把 autoplay 放进 key：开关自动播放（商品详情、门店页切 tab）不用重建元素
  if (isWebRuntime)
    return `web-${nativeLoopEnabled.value ? "loop" : "plain"}-${contentKey}`;
  // 原生自动播放由定时器驱动；离页停播/返回续播不应重建 pager 和已加载图片。
  return `native-${nativeLoopEnabled.value ? "loop" : "plain"}-${contentKey}`;
});

const rootStyle = computed(() => {
  const base: Record<string, any> = {
    position: "relative",
    display: "flex",
    flexDirection: "row",
    overflow: "hidden",
    boxSizing: "border-box",
    width: "100%",
    height: $u.addUnit(props.height),
    borderRadius: $u.addUnit(props.borderRadius),
    backgroundColor: props.bgColor,
  };
  return $u.toStyle([base, props.customStyle]);
});

const nativeSwiperStyle = computed(() => ({
  width: "100%",
  height: "100%",
  borderRadius: $u.addUnit(props.borderRadius),
  ...(isMiniProgramRuntime ? { flexShrink: 0 } : {}),
}));

const nativeMode = computed(() => (props.effect3d ? "coverflow" : "normal"));
const nativeMargin = computed(() =>
  props.effect3d ? $u.addUnit(props.effect3dPreviousMargin) : "0rpx",
);

const justifyContent = computed(() => {
  if (props.indicatorPos === "topLeft" || props.indicatorPos === "bottomLeft")
    return "flex-start";
  if (props.indicatorPos === "topRight" || props.indicatorPos === "bottomRight")
    return "flex-end";
  return "center";
});

const indicatorStyle = computed(() => {
  const isTop =
    props.indicatorPos === "topLeft" ||
    props.indicatorPos === "topCenter" ||
    props.indicatorPos === "topRight";
  const style: Record<string, any> = {
    ...(isMiniProgramRuntime ? {
      display: "flex", flexDirection: "row", alignItems: "center",
      position: "absolute", left: "0px", width: "100%", boxSizing: "border-box", zIndex: 2,
    } : {}),
    justifyContent: justifyContent.value,
    paddingLeft: $u.addUnit(props.effect3d ? 74 : 24),
    paddingRight: $u.addUnit(props.effect3d ? 74 : 24),
  };
  if (isTop) style.top = $u.addUnit(12);
  else style.bottom = $u.addUnit(12);
  return style;
});

const titlePaddingBottom = computed(() => {
  if (props.mode === "none") return 12;
  const atBottom =
    props.indicatorPos === "bottomLeft" ||
    props.indicatorPos === "bottomCenter" ||
    props.indicatorPos === "bottomRight";
  if (atBottom && props.mode === "number") return 60;
  return atBottom ? 40 : 12;
});

const titleWrapStyle = computed(() =>
  $u.toStyle([
    { paddingBottom: $u.addUnit(titlePaddingBottom.value) },
    props.titleStyle,
  ]),
);

const titleTextStyle = computed(() => {
  const source = $u.toStyle(props.titleStyle);
  const keys = [
    "color",
    "fontSize",
    "font-size",
    "fontWeight",
    "font-weight",
    "fontFamily",
    "font-family",
    "letterSpacing",
    "letter-spacing",
    "textAlign",
    "text-align",
    "lineHeight",
    "line-height",
  ];
  const result: Record<string, any> = {};
  for (const key of keys) {
    if (source[key] !== undefined) result[key] = source[key];
  }
  return result;
});

function getImage(item: any): string {
  if (item === null || item === undefined) return "";
  if (typeof item === "string") return item;
  const value = item[props.name];
  return value === undefined || value === null ? "" : String(value);
}

function getTitle(item: any): string {
  if (!item || typeof item === "string") return "";
  return item.title === undefined || item.title === null
    ? ""
    : String(item.title);
}

function indicatorItemClass(index: number): string {
  const base = `u-indicator-item-${props.mode}`;
  return index === activeIndex.value ? `${base} ${base}-active` : base;
}

function miniProgramIndicatorItemStyle(index: number) {
  if (!isMiniProgramRuntime) return undefined;
  const active = index === activeIndex.value;
  return {
    flexShrink: 0, marginLeft: $u.addUnit(6), marginRight: $u.addUnit(6),
    backgroundColor: active ? "rgba(255, 255, 255, 0.8)" : "rgba(0, 0, 0, 0.3)",
    width: $u.addUnit(props.mode === "rect" ? 26 : props.mode === "round" && active ? 34 : 14),
    height: $u.addUnit(props.mode === "rect" ? 8 : 14),
    ...(props.mode === "rect" ? {} : { borderRadius: $u.addUnit(20) }),
  };
}

const miniProgramNumberStyle = computed(() => !isMiniProgramRuntime ? undefined : {
  display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "center",
  padding: `${$u.addUnit(6)} ${$u.addUnit(16)}`, borderRadius: $u.addUnit(100),
});
const miniProgramNumberTextStyle = computed(() => !isMiniProgramRuntime ? undefined : {
  fontSize: $u.addUnit(26), color: "rgba(255, 255, 255, 0.8)",
});

function handleWebChange(event: any) {
  const physicalIndex = readWebPhysical(event);
  if (physicalIndex === null) return;
  markWebScrolling();
  webPageIndex = physicalIndex;
  syncWebActive(physicalIndex);
}

function handleWebScrollStart(event: any) {
  markWebScrolling();
  clearWebSettleTimer();
  // x-swiper 的 isDragged 只表示「手指按在上面」，程序滚动（自动播放）中按住也是 true；
  // 只有手指按下后才开始、且不是程序发起的滚动才算拖动，否则会吞掉自动播放途中的点按
  const detail = event?.detail || event || {};
  if (Boolean(detail.isDragged) && webTouching && !webProgrammaticScroll)
    webDragScroll = true;
}

function handleWebScrollEnd(event: any) {
  webScrolling = false;
  const physicalIndex = readWebPhysical(event);
  if (physicalIndex !== null) {
    webPageIndex = physicalIndex;
    syncWebActive(physicalIndex);
  }
  // 不支持 scrollend 的浏览器（Safari 26 以前）靠 100ms 防抖模拟，手指按住不动时也会来一次，这时不归位
  if (!webTouching) settleWeb();
}

function handleWebTouchStart() {
  webTouching = true;
  webTouchAt = Date.now();
  clearWebSettleTimer();
  pauseAutoplay();
  // 手指打断了程序滚动（自动播放 / goto）：浏览器会停在半路且不再吸附，停稳后要对齐一次
  if (webProgrammaticScroll || isWebScrollingFresh()) webRealignOnSettle = true;
}

function handleWebTouchEnd() {
  webTouching = false;
  clearWebSettleTimer();
  // 点按、竖着滑页面、刚好停在吸附点：没有 scrollend，过一会儿自己归位并恢复自动播放
  webSettleTimer = setTimeout(() => {
    webSettleTimer = undefined;
    if (!webTouching && !isWebScrollingFresh()) settleWeb();
  }, WEB_SETTLE_GRACE_MS);
}

/** 滚动停稳：停在克隆页就瞬间换到同一张的真实页；恢复自动播放 */
function settleWeb() {
  if (webTouching) return;
  clearWebSettleTimer();
  const target = webCanonicalPhysical(webPageIndex);
  if (target !== webPageIndex || webRealignOnSettle) {
    webPageIndex = target;
    invokeWebScrollTo(target, false);
  }
  webRealignOnSettle = false;
  webProgrammaticScroll = false;
  webDragScroll = false;
  if (autoplayTimer === undefined) restartAutoplay();
}

/** 程序翻页（自动播放、prev/next）：先从克隆页归位，再平滑滚到相邻页 */
function stepWeb(delta: number) {
  const last = webSlides.value.length - 1;
  if (last < 1) return;
  let from = webPageIndex;
  const canonical = webCanonicalPhysical(from);
  if (canonical !== from) {
    from = canonical;
    webPageIndex = canonical;
    invokeWebScrollTo(canonical, false);
  }
  const target = Math.min(Math.max(from + delta, 0), last);
  if (target === from) return;
  webPageIndex = target;
  webProgrammaticScroll = true;
  invokeWebScrollTo(target, true);
}

function invokeWebScrollTo(index: number, smooth = true) {
  const element = swiperRef.value;
  if (!element || typeof element.invoke !== "function") return;
  try {
    const query = element.invoke({
      method: "scrollTo",
      params: { index, smooth },
      success: () => {},
      fail: () => {},
    });
    if (query && typeof query.exec === "function") query.exec();
  } catch {
    // current 属性仍会驱动支持响应式属性更新的宿主。
  }
}

function invokeNativeSelectTab(index: number, smooth = true) {
  if (nativePagerRetired) return;
  const element = swiperRef.value;
  if (!element || typeof element.invoke !== "function") return;
  const ticket = ++nativeSelectTicket;
  const firstImageOnly = nativeFirstImageOnly.value;
  nativeFirstImageOnly.value = false;
  const distant = Math.abs(index - nativePageIndex.value) > 1;
  nativeImageTraversing.value = smooth && distant;
  nativeImageTarget.value = index;
  const send = () => {
    if (ticket !== nativeSelectTicket || swiperRef.value !== element) return;
    try {
      const query = element.invoke({
        method: "selectTab",
        params: { index, smooth },
        success: () => {},
        fail: () => { if (ticket === nativeSelectTicket) nativeImageTarget.value = null; },
      });
      if (query && typeof query.exec === "function") query.exec();
    } catch {
      if (ticket === nativeSelectTicket) nativeImageTarget.value = null;
      // initial-select-index 仍能保证首次挂载位置；失败时不乐观更新指示器。
    }
  };
  // 普通邻页已预挂；跨页或首次提前切换时，等本轮图片节点提交再派发。
  if (distant || firstImageOnly) void nextTick(send); else send();
}

function restartAutoplay() {
  pauseAutoplay();
  if (isMiniProgramRuntime || !componentMounted || autoplayPage?.visible === false || autoplayPage?.unloaded || !props.autoplay || listLen.value <= 1) {
    return;
  }

  const runId = autoplayRunId;
  const intervalMs = Math.max(500, Number(props.interval) || 3000);
  const schedule = () => {
    autoplayTimer = setTimeout(() => {
      if (runId !== autoplayRunId) return;
      // 仅在自动播放节拍读取，跨栏滚动不重排计时器，也不阻止手势或外部 goto。
      if (
        // #ifdef APP-ANDROID
        !scrollBusy?.value &&
        // #endif
        (!isWebRuntime || !isWebGestureBusy())
      ) next();
      if (runId === autoplayRunId) schedule();
    }, intervalMs);
  };
  schedule();
}

function pauseAutoplay() {
  autoplayRunId += 1;
  if (autoplayTimer !== undefined) {
    clearTimeout(autoplayTimer);
    autoplayTimer = undefined;
  }
}

function handleMiniProgramChange(event: any) {
  const index = normalizeIndex(event?.detail?.current ?? 0);
  miniProgramCurrent.value = index;
  miniProgramSmooth.value = true;
  if (event?.detail?.source === 'touch') suppressTapUntil = Date.now() + 500;
  if (index === activeIndex.value) return;
  activeIndex.value = index;
  emit("change", index);
}

function cancelNativeRecenter() {
  if (nativeRecenterTimer !== undefined) clearTimeout(nativeRecenterTimer);
  nativeRecenterTimer = undefined;
}
function retireNativePager() {
  nativePagerRetired = true;
  nativeSelectTicket++;
  cancelNativeRecenter();
}
function handlePagerChange(event: any) {
  if (nativePagerRetired) return;
  // 每次确认只保留最新的归位任务，连续哨兵回执不会重复派发原生命令。
  cancelNativeRecenter();
  const detail = event?.detail || event || {};
  if (Boolean(detail.isDragged)) suppressTapUntil = Date.now() + 500;
  const raw = Math.floor(
    Number(detail.index ?? detail.current ?? detail.position),
  );
  const maxIndex = Math.max(0, nativeSlides.value.length - 1);
  const physicalIndex = Math.min(
    Math.max(0, isFinite(raw) ? raw : 0),
    maxIndex,
  );
  if (physicalIndex !== nativePageIndex.value || detail.isDragged) nativeFirstImageOnly.value = false;
  nativePageIndex.value = physicalIndex;
  nativeTeleportFrom.value = null;
  if (nativeImageTarget.value === physicalIndex || Boolean(detail.isDragged)) nativeImageTarget.value = null;

  const logicalIndex = physicalToLogical(physicalIndex);
  if (logicalIndex !== activeIndex.value) {
    activeIndex.value = logicalIndex;
    emit("change", logicalIndex);
  }

  if (nativeLoopEnabled.value) {
    const canonicalIndex =
      physicalIndex === 0
        ? listLen.value
        : physicalIndex === listLen.value + 1
          ? 1
          : physicalIndex;
    if (canonicalIndex !== physicalIndex) {
      const timer = setTimeout(() => {
        if (nativeRecenterTimer !== timer) return;
        nativeRecenterTimer = undefined;
        if (nativePageIndex.value !== physicalIndex) return;
        // 原生尚未确认瞬时归位时，仍可见的哨兵不能提前撤图。
        nativeTeleportFrom.value = physicalIndex;
        nativePageIndex.value = canonicalIndex;
        invokeNativeSelectTab(canonicalIndex, false);
      }, 0);
      nativeRecenterTimer = timer;
    }
  }

  if (Boolean(detail.isDragged)) restartAutoplay();
}

function handlePagerWillChange(event: any) {
  const detail = event?.detail || event || {};
  const target = Number(detail.index ?? detail.current ?? detail.position);
  const validTarget = Number.isInteger(target) && target >= 0 && target < nativeSlides.value.length;
  if (detail.isDragged || (validTarget && target !== nativePageIndex.value)) nativeFirstImageOnly.value = false;
  if (Boolean(detail.isDragged)) {
    if (validTarget && target !== nativePageIndex.value) {
      nativeImageTraversing.value = true;
      nativeImageTarget.value = target;
    }
    // 原生可能在 touchend/cancel 后才派发 willchange，回弹到原页又不发 change。
    // 暂停和恢复由触摸事件配对处理，这里只准备图片并拦截拖动后的误点。
    suppressTapUntil = Date.now() + 500;
  }
}

function handlePagerTouchStart() {
  nativeFirstImageOnly.value = false;
  pauseAutoplay();
}

function handlePagerTouchEnd() {
  restartAutoplay();
}

function goto(value: number | string, smooth = true) {
  const index = normalizeIndex(value);
  if (listLen.value <= 0) return;
  // Web：activeIndex 要滚过半页的 change 才更新，和正在前往的目标页比，连点两个指示点不会被吞
  if (
    index ===
    (isWebRuntime ? webPhysicalToLogical(webPageIndex) : isMiniProgramRuntime ? miniProgramCurrent.value : activeIndex.value)
  )
    return;
  if (isMiniProgramRuntime) {
    miniProgramSmooth.value = smooth;
    miniProgramCurrent.value = index;
    return;
  }
  if (isWebRuntime) {
    // activeIndex 与 change 由滚动产生的 change 事件驱动
    const canonical = webCanonicalPhysical(webPageIndex);
    if (canonical !== webPageIndex) invokeWebScrollTo(canonical, false);
    webPageIndex = webLogicalToPhysical(index);
    webProgrammaticScroll = smooth;
    invokeWebScrollTo(webPageIndex, smooth);
    restartAutoplay();
    return;
  }
  invokeNativeSelectTab(logicalToPhysical(index), smooth);
  restartAutoplay();
}

function next() {
  if (listLen.value <= 1) return;
  if (isMiniProgramRuntime) {
    goto(props.circular ? (miniProgramCurrent.value + 1) % listLen.value : miniProgramCurrent.value + 1);
    return;
  }
  if (!isWebRuntime) {
    const target = nativeLoopEnabled.value
      ? Math.min(nativePageIndex.value + 1, listLen.value + 1)
      : Math.min(nativePageIndex.value + 1, listLen.value - 1);
    if (target !== nativePageIndex.value) invokeNativeSelectTab(target, true);
    return;
  }
  stepWeb(1);
}

function prev() {
  if (listLen.value <= 1) return;
  if (isMiniProgramRuntime) {
    goto(props.circular ? (miniProgramCurrent.value + listLen.value - 1) % listLen.value : miniProgramCurrent.value - 1);
    return;
  }
  if (!isWebRuntime) {
    const target = nativeLoopEnabled.value
      ? Math.max(nativePageIndex.value - 1, 0)
      : Math.max(nativePageIndex.value - 1, 0);
    if (target !== nativePageIndex.value) invokeNativeSelectTab(target, true);
    return;
  }
  stepWeb(-1);
}

function handleItemTap(index: number) {
  // Web：拖动产生的滚动还没停稳时不算点按（浏览器也会吞掉滚动手势后的 click）
  if (
    isWebRuntime
      ? webDragScroll && Date.now() - webScrollAt < WEB_SCROLL_STALE_MS
      : Date.now() < suppressTapUntil
  )
    return;
  emit("click", index);
}

watch(
  () => props.current,
  (value) => {
    const index = normalizeIndex(value);
    if (index === activeIndex.value) return;
    if (isMiniProgramRuntime) {
      miniProgramSmooth.value = false;
      miniProgramCurrent.value = index;
    } else if (isWebRuntime) {
      activeIndex.value = index;
      webPageIndex = webLogicalToPhysical(index);
      // 同一轮里循环方式也变了（商品详情选 SKU）：元素要重建，新元素从 webStartIndexFor 起步；
      // 这时 swiperRef 还是旧元素，按新布局的下标滚它会闪一帧错图
      if (swiperRenderKey.value === webMountKey)
        invokeWebScrollTo(webPageIndex, false);
      restartAutoplay();
    } else {
      invokeNativeSelectTab(logicalToPhysical(index), false);
      restartAutoplay();
    }
  },
);

if (nativeFirstImageOnly.value) {
  const stop = watch(() => props.deferNeighbors, defer => {
    if (defer) return;
    nativeFirstImageOnly.value = false;
    stop();
  });
}

watch([listLen, nativeLoopEnabled], (values, previousValues) => {
  cancelNativeRecenter();
  nativeSelectTicket++;
  nativeImageTarget.value = null;
  nativeTeleportFrom.value = null;
  const previousLength = Number(previousValues?.[0] ?? 0);
  const index = normalizeIndex(
    previousLength <= 0 ? props.current : activeIndex.value,
  );
  activeIndex.value = index;
  miniProgramCurrent.value = index;
  nativePageIndex.value = logicalToPhysical(index);
  // Web：内容或循环方式变了 key 就变，x-swiper 重建并从 webStartIndexFor 起步，不用再滚
  if (isWebRuntime) webPageIndex = webLogicalToPhysical(index);
  restartAutoplay();
});

watch(() => [props.autoplay, props.interval], restartAutoplay);

onMounted(() => {
  componentMounted = true;
  restartAutoplay();
});

onUnmounted(() => {
  retireNativePager();
  componentMounted = false;
  stopHide?.(); stopShow?.(); stopUnload?.();
  clearWebSettleTimer();
  pauseAutoplay();
});

defineExpose({ next, prev, goto });
</script>

<template>
  <MzCompatView class="u-swiper-wrap" :class="customClass" :style="rootStyle">
    <!-- #ifdef MP -->
    <!-- WeChat owns paging, autoplay and circularity; no Lynx sentinel pages or imperative current cache. -->
    <swiper
      :key="swiperRenderKey"
      class="u-swiper__native"
      :style="nativeSwiperStyle"
      :current="miniProgramCurrent"
      :autoplay="autoplay && listLen > 1"
      :interval="miniProgramInterval"
      :duration="miniProgramDuration"
      :circular="circular && listLen > 1"
      :indicator-dots="false"
      :previous-margin="nativeMargin"
      :next-margin="nativeMargin"
      @change="handleMiniProgramChange"
    >
      <swiper-item
        v-for="(item, index) in list"
        :key="getStableItemKey(item, index)"
        class="u-swiper__item"
        @tap="handleItemTap(index)"
      >
        <image
          class="u-swiper__image"
          style="display: block; width: 100%; height: 100%"
          :src="getImage(item)"
          :mode="imgMode"
        />
        <MzCompatView
          v-if="title && getTitle(item)"
          class="u-swiper__title"
          :style="titleWrapStyle"
        >
          <MzCompatText class="u-swiper__title-text" :style="titleTextStyle">{{ getTitle(item) }}</MzCompatText>
        </MzCompatView>
      </swiper-item>
    </swiper>
    <!-- #endif -->
    <!-- #ifndef MP -->
    <!-- Web：不设 circular / autoplay / interval / duration，x-swiper 只当原生横向滚动 + 吸附容器用 -->
    <MzCompatSwiper
      v-if="isWebRuntime"
      :key="swiperRenderKey"
      ref="swiperRef"
      class="u-swiper__native"
      :style="nativeSwiperStyle"
      :current="webStartIndexFor(swiperRenderKey)"
      smooth-scroll="false"
      :indicator-dots="false"
      :mode="nativeMode"
      :previous-margin="nativeMargin"
      :next-margin="nativeMargin"
      @change="handleWebChange"
      @scrollstart="handleWebScrollStart"
      @scrollend="handleWebScrollEnd"
      @touchstart="handleWebTouchStart"
      @touchend="handleWebTouchEnd"
      @touchcancel="handleWebTouchEnd"
    >
      <MzCompatSwiperItem
        v-for="slide in webSlides"
        :key="slide.key"
        class="u-swiper__item"
        style="scroll-snap-stop: always"
        @tap="handleItemTap(slide.logicalIndex)"
      >
        <MzCompatImage
          class="u-swiper__image"
          :src="getImage(slide.item)"
          :mode="imgMode"
        />
        <MzCompatView
          v-if="title && getTitle(slide.item)"
          class="u-swiper__title"
          :style="titleWrapStyle"
        >
          <MzCompatText class="u-swiper__title-text" :style="titleTextStyle">{{
            getTitle(slide.item)
          }}</MzCompatText>
        </MzCompatView>
      </MzCompatSwiperItem>
    </MzCompatSwiper>

    <MzCompatViewPager
      v-else
      :key="swiperRenderKey"
      ref="swiperRef"
      class="u-swiper__native"
      :style="nativeSwiperStyle"
      :initial-select-index="nativePageIndex"
      :enable-scroll="true"
      :bounces="false"
      :android-always-overscroll="false"
      :android-force-can-scroll="false"
      @touchstart="handlePagerTouchStart"
      @touchend="handlePagerTouchEnd"
      @touchcancel="handlePagerTouchEnd"
      @willchange="handlePagerWillChange"
      @change="handlePagerChange"
    >
      <MzCompatViewPagerItem
        v-for="(slide, physicalIndex) in nativeSlides"
        :key="slide.key"
        class="u-swiper__item"
        @tap="handleItemTap(slide.logicalIndex)"
      >
        <MzCompatImage
          v-if="admitsNativeImage(physicalIndex)"
          class="u-swiper__image"
          v-bind="imageHandoff && physicalIndex === nativePageIndex ? { onLoad: imageHandoff, onError: imageHandoff } : {}"
          :src="getImage(slide.item)"
          :mode="imgMode"
        />
        <MzCompatView
          v-if="title && getTitle(slide.item)"
          class="u-swiper__title"
          :style="titleWrapStyle"
        >
          <MzCompatText class="u-swiper__title-text" :style="titleTextStyle">{{
            getTitle(slide.item)
          }}</MzCompatText>
        </MzCompatView>
      </MzCompatViewPagerItem>
    </MzCompatViewPager>
    <!-- #endif -->

    <MzCompatView
      v-if="showNav && listLen > 1"
      class="u-swiper__nav u-swiper__nav--prev mz-glass-passive mz-glass-icon"
      @tap="prev"
    >
      <UIcon name="arrow-left" :size="26" color="#ffffff" />
    </MzCompatView>
    <MzCompatView
      v-if="showNav && listLen > 1"
      class="u-swiper__nav u-swiper__nav--next mz-glass-passive mz-glass-icon"
      @tap="next"
    >
      <UIcon name="arrow-right" :size="26" color="#ffffff" />
    </MzCompatView>

    <MzCompatView
      v-if="mode !== 'none' && listLen > 0"
      class="u-swiper-indicator"
      :style="indicatorStyle"
    >
      <MzCompatView v-if="mode === 'number'" class="u-indicator-item-number mz-glass-passive" :style="miniProgramNumberStyle">
        <MzCompatText class="u-indicator-item-number-text" :style="miniProgramNumberTextStyle"
          >{{ activeIndex + 1 }}/{{ listLen }}</MzCompatText
        >
      </MzCompatView>
      <template v-else>
        <MzCompatView
          v-for="(item, index) in list"
          :key="index"
          :class="indicatorItemClass(index)"
          :style="miniProgramIndicatorItemStyle(index)"
          @tap="goto(index)"
        />
      </template>
    </MzCompatView>
  </MzCompatView>
</template>

<style scoped>
.u-swiper__native,
.u-swiper__item,
.u-swiper__image {
  width: 100%;
  height: 100%;
}

.u-swiper__native {
  z-index: 0;
}

.u-swiper__item {
  display: flex;
  flex-direction: column;
  position: relative;
  flex-shrink: 0;
  overflow: hidden;
}

.u-swiper__title {
  display: flex;
  flex-direction: row;
  position: absolute;
  left: 0;
  bottom: 0;
  width: 100%;
  box-sizing: border-box;
  padding: 12rpx 24rpx;
  background-color: rgba(0, 0, 0, 0.3);
}

.u-swiper__title-text {
  flex: 1;
  font-size: 28rpx;
  color: rgba(255, 255, 255, 0.9);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.u-swiper__nav {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  position: absolute;
  top: 50%;
  width: 56rpx;
  height: 56rpx;
  margin-top: -28rpx;
  border-radius: 56rpx;
  z-index: 2;
}

.u-swiper__nav--prev {
  left: 16rpx;
}
.u-swiper__nav--next {
  right: 16rpx;
}

.u-swiper-indicator {
  display: flex;
  flex-direction: row;
  align-items: center;
  position: absolute;
  left: 0;
  width: 100%;
  box-sizing: border-box;
  z-index: 2;
}

.u-indicator-item-rect,
.u-indicator-item-dot,
.u-indicator-item-round {
  margin-left: 6rpx;
  margin-right: 6rpx;
  background-color: rgba(0, 0, 0, 0.3);
}

.u-indicator-item-rect {
  width: 26rpx;
  height: 8rpx;
}
.u-indicator-item-dot,
.u-indicator-item-round {
  width: 14rpx;
  height: 14rpx;
  border-radius: 20rpx;
}

.u-indicator-item-rect-active,
.u-indicator-item-dot-active,
.u-indicator-item-round-active {
  background-color: rgba(255, 255, 255, 0.8);
}

.u-indicator-item-round-active {
  width: 34rpx;
}

.u-indicator-item-number {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  padding: 6rpx 16rpx;
  border-radius: 100rpx;
}

.u-indicator-item-number-text {
  font-size: 26rpx;
  color: rgba(255, 255, 255, 0.8);
}
</style>
