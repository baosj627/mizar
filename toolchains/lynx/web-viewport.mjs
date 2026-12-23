// 浏览器工具栏、刘海安全区、键盘和捏合缩放是不同的几何量。
// 宿主只裁到真实可见窗口；剩余安全区通过桥给页面，绝不再给宿主加一遍 padding。
const positive = value => Number.isFinite(value) && value > 0;
const px = value => Math.max(0, parseFloat(value) || 0);
const clamp = (value, max) => Math.max(0, Math.min(value, max));

// 导航的设计留白，不是系统状态栏尺寸。背景、视频、宿主矩形及 WindowInfo 都不使用这个值。
const fullscreenNavTopMinPx = 28; // 手机竖屏全屏导航的最小避让距离；更大的真实安全区保持不变
const fills = (a, b) => positive(a) && positive(b) && Math.abs(a - b) <= 1;

function editingField(document) {
  let node = document.activeElement;
  while (node?.shadowRoot?.activeElement) node = node.shadowRoot.activeElement;
  return node && !node.disabled && !node.readOnly && (node.isContentEditable || node.tagName === 'TEXTAREA'
    || (node.tagName === 'INPUT' && !['button','checkbox','color','file','hidden','image','radio','range','reset','submit'].includes(node.type))) ? node : null;
}

function fitsVisibleViewport(field) {
  // Web Core 的 x-input 与页面分属不同 shadow root；沿宿主查找显式选择窗口避让的面板。
  for (let node = field; node; node = node.getRootNode?.()?.host) {
    if (node.closest?.('.mz-h5-fit-visible-viewport')) return true;
  }
  return false;
}

export function installH5Viewport(browser, view, probe, changed) {
  const doc = browser.document, visual = browser.visualViewport;
  const fullscreen = browser.matchMedia?.('(display-mode: fullscreen)');
  const touch = browser.matchMedia?.('(pointer: coarse)');
  let disposed = false, pending = null, lastRest, frame, info, revision;
  let lastGap;
  const removals = [];
  function measure() {
    if (disposed) return;
    const visualScale = visual?.scale ?? 1;
    // 用户缩放页面时由浏览器原生放大/平移；跟随缩放矩形重新排版会抵消缩放并裁掉内容。
    if (frame && Math.abs(visualScale - 1) > .01) return;
    const bounds = probe.getBoundingClientRect();
    const width = doc.documentElement.clientWidth || browser.innerWidth || bounds.width;
    const height = doc.documentElement.clientHeight || browser.innerHeight || bounds.height;
    if (!positive(width) || !positive(height)) return;
    let x = 0, y = 0, w = width, h = height;
    const editable = editingField(doc);
    const fit = fitsVisibleViewport(editable);
    if (editable && !fit && lastRest && Math.abs(width - lastRest.layoutWidth) < 2) {
      // 保持未被键盘覆盖前的矩形，让现有键盘桥报告 overlap；布局窗口本身收缩时则自然截短。
      x = clamp(lastRest.x, width); y = clamp(lastRest.y, height);
      w = Math.min(lastRest.w, width - x); h = Math.min(lastRest.h, height - y);
    } else {
      if ((!editable || fit) && positive(visual?.width) && positive(visual.height) && Math.abs(visualScale - 1) <= .01) {
        x = clamp(px(visual.offsetLeft), width); y = clamp(px(visual.offsetTop), height);
        w = Math.min(visual.width, width - x); h = Math.min(visual.height, height - y);
      }
      // 兼容没有 VisualViewport 或只通过动态 CSS 视口更新高度的内核。
      if (positive(bounds.height)) h = Math.min(h, bounds.height);
    }
    if (!positive(w) || !positive(h)) return;
    const padding = browser.getComputedStyle(probe);
    const measuredTop = px(padding.paddingTop);
    const safeAreaInsets = {
      top: clamp(measuredTop - y, h),
      right: clamp(px(padding.paddingRight) - (width - x - w), w),
      bottom: clamp(px(padding.paddingBottom) - (height - y - h), h),
      left: clamp(px(padding.paddingLeft) - x, w),
    };
    // 有些移动浏览器自己的“全屏”不触发 Fullscreen API：只在屏幕与可见窗口两轴
    // 都吻合时推断。普通窗口、嵌入页和视频元素全屏不补导航间距。
    let element = doc.fullscreenElement || doc.webkitFullscreenElement;
    while (element?.shadowRoot?.fullscreenElement) element = element.shadowRoot.fullscreenElement;
    const pageFullscreen = element ? element === doc.documentElement || element === doc.body || element === view : fullscreen?.matches;
    const edgeToEdge = !element && fills(browser.screen?.width, w) && fills(browser.screen?.height, h)
      && fills(width, w) && fills(height, h);
    const mobile = touch ? touch.matches : browser.navigator?.maxTouchPoints > 0;
    const restingEdgeToEdge = editable && lastRest?.layoutWidth === width && lastRest.edgeToEdge;
    if (!editable && Math.abs(visualScale - 1) <= .01) lastRest = { x, y, w, h, layoutWidth: width, edgeToEdge };
    // y 是宿主已下移的距离；剩余物理 inset 由页面/导航消费。只补到最低线，不重复预留刘海高度。
    const gap = mobile && (!browser.top || browser.top === browser) && width < height
      && (pageFullscreen || (!element && (edgeToEdge || restingEdgeToEdge)))
      ? Math.max(0, fullscreenNavTopMinPx - y - safeAreaInsets.top) : 0;
    if (gap !== lastGap) {
      view.style.setProperty('--mizar-h5-nav-edge-gap', gap + 'px');
      lastGap = gap;
    }
    const geometry = [x, y, w, h].join(':');
    if (frame !== geometry) {
      frame = geometry;
      Object.assign(view.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
      view.style.setProperty('--vh-unit', (h / 100) + 'px');
    }
    const pixelRatio = browser.devicePixelRatio || 1;
    const key = [geometry, pixelRatio, ...Object.values(safeAreaInsets)].join(':');
    if (revision === key) return;
    const notify = revision !== undefined;
    info = { windowWidth: w, windowHeight: h, pixelRatio, safeAreaInsets };
    revision = key;
    if (notify) changed();
  }
  function queue() {
    if (!disposed && pending === null) pending = browser.requestAnimationFrame(() => { pending = null; measure(); });
  }
  // 与原生 ignore-focus 一致：仅保留正在编辑的输入框；click 仍由 Web Core 转为 tap。
  function keepEditorFocus(event) {
    if (event.button !== 0 || !event.cancelable || !view.matches(':focus-within') || !editingField(doc)) return;
    for (const node of event.composedPath()) {
      if (node === view || node.isContentEditable || node.tagName === 'INPUT' || node.tagName === 'TEXTAREA') return;
      const flag = node.getAttribute?.('ignore-focus');
      if (flag == null) continue;
      if (flag === 'true' || flag === '') event.preventDefault();
      return;
    }
  }
  function listen(source, event, handler = queue, options) {
    if (!source?.addEventListener) return;
    source.addEventListener(event, handler, options);
    removals.push(() => source.removeEventListener(event, handler, options));
  }
  measure();
  listen(view, 'mousedown', keepEditorFocus, { capture: true });
  for (const type of ['resize','orientationchange','pageshow']) listen(browser, type);
  for (const type of ['resize','scroll']) listen(visual, type);
  for (const type of ['fullscreenchange','webkitfullscreenchange','focusin','focusout']) listen(doc, type);
  listen(fullscreen, 'change'); listen(touch, 'change');
  const observer = browser.ResizeObserver ? new browser.ResizeObserver(queue) : null;
  observer?.observe(probe);
  return {
    read() { if (!info) measure(); return info; },
    dispose() {
      disposed = true; observer?.disconnect(); removals.forEach(remove => remove());
      if (pending !== null) browser.cancelAnimationFrame(pending);
    },
  };
}
