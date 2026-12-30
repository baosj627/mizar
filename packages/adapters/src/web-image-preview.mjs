const IMAGE_LIMIT = 32 * 1024 * 1024;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** 浏览器宿主的图片查看器；下载只承诺交给浏览器，不冒充系统相册写入。 */
export function openWebImagePreview(browser, { urls, current = 0, resolveFile, onClose }) {
  const doc = browser.document;
  const previousFocus = doc.activeElement;
  const previousOverflow = doc.body.style.overflow;
  const node = (tag, css) => { const value = doc.createElement(tag); value.style.cssText = css; return value; };
  // Appended last on body so even a maximum-z-index host dialog stays underneath.
  const root = node('div', 'position:fixed;inset:0;z-index:2147483647;background:#08090b;color:#fff;font:14px/1.5 system-ui,sans-serif;overflow:hidden;overscroll-behavior:contain;touch-action:none');
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', '图片预览');
  // 预览层是 document 中的 DOM，不在 Lynx 的 shadow 样式作用域内。
  const materialStyle = doc.createElement('style');
  materialStyle.textContent = `
    .mz-preview-material { background: rgba(24,27,32,.68); }
    @supports ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))) {
      .mz-preview-material { background: rgba(24,27,32,.58); -webkit-backdrop-filter:blur(8px); backdrop-filter:blur(8px); }
    }
    .mz-preview-material:active { background: #34373c; }
    .mz-preview-material:focus-visible { outline: 2px solid white; outline-offset: 2px; }
    @media (prefers-reduced-transparency:reduce), (prefers-contrast:more), (forced-colors:active) {
      .mz-preview-material { background: #25282e; -webkit-backdrop-filter:none; backdrop-filter:none; }
    }`;
  root.append(materialStyle);
  const stage = node('div', 'position:absolute;inset:0;overflow:hidden;touch-action:none;display:flex;align-items:center;justify-content:center');
  const image = node('img', 'display:block;width:100%;height:100%;object-fit:contain;user-select:none;-webkit-user-select:none;will-change:transform;transform-origin:center;pointer-events:none');
  image.alt = '预览图片'; image.draggable = false;
  stage.append(image);
  const header = node('div', 'position:absolute;top:0;left:0;right:0;display:flex;align-items:center;justify-content:space-between;padding:calc(12px + env(safe-area-inset-top,0px)) max(16px,env(safe-area-inset-right,0px)) 24px max(16px,env(safe-area-inset-left,0px));background:linear-gradient(#0008,transparent);pointer-events:none');
  const counter = node('span', 'font-size:14px;font-variant-numeric:tabular-nums;letter-spacing:1px;color:#f7f7f7');
  counter.setAttribute('aria-live', 'polite');
  const icons = {
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    previous: '<path d="m14 5-7 7 7 7"/>', next: '<path d="m10 5 7 7-7 7"/>',
    save: '<path d="M12 3v12m-5-5 5 5 5-5M5 17v4h14v-4"/>',
  };
  const icon = (title, kind, action) => {
    const value = node('button', 'display:flex;align-items:center;justify-content:center;width:44px;height:44px;flex-shrink:0;border:0;border-radius:50%;color:white;cursor:pointer;pointer-events:auto;-webkit-tap-highlight-color:transparent');
    value.className = 'mz-preview-material';
    value.type = 'button'; value.title = title; value.setAttribute('aria-label', title);
    value.innerHTML = `<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[kind]}</svg>`;
    value.onclick = action; return value;
  };
  let index = clamp(current, 0, urls.length - 1), closed = false, loading = true, saving = false;
  let scale = 1, x = 0, y = 0, drag, pinch, lastTap = 0, lastTapX = 0, lastTapY = 0, saveController;
  let holdTimer, menuOpen = false;
  const pointers = new Map();
  const clearHold = () => { clearTimeout(holdTimer); holdTimer = undefined; };
  const saveMenu = node('div', 'display:none;position:absolute;inset:0;z-index:2;background:#0005;align-items:flex-end;justify-content:center;padding:0 16px calc(16px + env(safe-area-inset-bottom,0px));box-sizing:border-box');
  saveMenu.setAttribute('role', 'dialog'); saveMenu.setAttribute('aria-label', '图片操作');
  const menuCard = node('div', 'display:flex;flex-direction:column;gap:8px;width:min(100%,420px);padding:8px;border-radius:20px;background:#202124');
  const menuAction = (label, action) => {
    const button = node('button', 'width:100%;min-height:48px;border:0;border-radius:14px;background:#ffffff12;color:#fff;font:16px system-ui,sans-serif;cursor:pointer');
    button.type = 'button'; button.textContent = label; button.onclick = action; return button;
  };
  const dismissSaveMenu = () => { menuOpen = false; saveMenu.style.display = 'none'; if (!closed) saveButton.focus(); };
  const showSaveMenu = () => {
    clearHold(); if (closed || loading || saving) return;
    lastTap = 0; if (drag) drag.multi = true;
    menuOpen = true; saveMenu.style.display = 'flex'; menuSave.focus();
  };
  saveMenu.onclick = event => { if (event.target === saveMenu) dismissSaveMenu(); };
  const status = node('div', 'position:absolute;bottom:calc(28px + env(safe-area-inset-bottom,0px));left:64px;right:64px;text-align:center;color:#d1d3d8;font-size:13px;pointer-events:none');
  status.setAttribute('role', 'status');
  const original = node('a', 'display:none;position:absolute;bottom:calc(64px + env(safe-area-inset-bottom,0px));left:50%;transform:translateX(-50%);padding:8px 16px;border-radius:18px;background:#ffffff1c;color:#fff;text-decoration:none');
  original.textContent = '打开原图'; original.target = '_blank'; original.rel = 'noopener noreferrer';
  const retry = node('button', 'display:none;position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);padding:10px 20px;border:1px solid #ffffff40;border-radius:22px;background:#202125;color:#fff;font:inherit;cursor:pointer');
  retry.type = 'button'; retry.textContent = '重新加载'; retry.onclick = () => render();
  const viewport = () => ({ width: stage.clientWidth || browser.innerWidth || 1, height: stage.clientHeight || browser.innerHeight || 1 });
  const transform = (animate = false, swipe = 0) => {
    const { width, height } = viewport();
    const fit = image.naturalWidth && image.naturalHeight ? Math.min(width / image.naturalWidth, height / image.naturalHeight) : 1;
    const boundX = Math.max(0, ((image.naturalWidth || width) * fit * scale - width) / 2);
    const boundY = Math.max(0, ((image.naturalHeight || height) * fit * scale - height) / 2);
    x = clamp(x, -boundX, boundX); y = clamp(y, -boundY, boundY);
    image.style.transition = animate ? 'transform 180ms ease-out' : 'none';
    image.style.transform = `translate3d(${x + swipe}px,${y}px,0) scale(${scale})`;
  };
  const close = () => {
    if (closed) return; closed = true;
    clearHold();
    saveController?.abort(); pointers.clear(); image.onload = image.onerror = null;
    image.src = ''; root.remove(); doc.body.style.overflow = previousOverflow;
    browser.removeEventListener('keydown', key); browser.removeEventListener('resize', resize); browser.removeEventListener('blur', clearHold);
    for (const event of ['pagehide', 'popstate', 'hashchange']) browser.removeEventListener(event, close);
    doc.removeEventListener?.('visibilitychange', clearHold);
    previousFocus?.focus?.(); onClose?.();
  };
  const go = next => {
    clearHold();
    if (closed || next < 0 || next >= urls.length || next === index) { transform(true); return; }
    index = next; render();
  };
  const save = async () => {
    if (closed || saving || loading) return;
    saving = true; saveButton.disabled = true; status.textContent = '正在准备下载…';
    original.style.display = 'none'; const url = urls[index];
    const Controller = browser.AbortController || globalThis.AbortController;
    saveController = new Controller(); const controller = saveController;
    const timeout = setTimeout(() => controller.abort(), 30000);
    let temporary;
    try {
      let file = resolveFile?.(url);
      if (!file) {
        const response = await browser.fetch(url, { signal: controller.signal, credentials: 'omit' });
        if (!response.ok) throw Error('download');
        const type = response.headers.get('content-type')?.split(';')[0] || '';
        if (!type.startsWith('image/')) throw Error('type');
        if (Number(response.headers.get('content-length')) > IMAGE_LIMIT || !response.body?.getReader) throw Error('size');
        const reader = response.body.getReader(); const chunks = []; let total = 0;
        try {
          while (true) { const part = await reader.read(); if (part.done) break; total += part.value.byteLength; if (total > IMAGE_LIMIT) throw Error('size'); chunks.push(part.value); }
        } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
        if (!total) throw Error('empty');
        file = new browser.Blob(chunks, { type });
      }
      if (closed || controller.signal.aborted) return;
      if (file.size > IMAGE_LIMIT) throw Error('size');
      temporary = browser.URL.createObjectURL(file);
      const link = node('a', 'display:none'); link.href = temporary;
      const extension = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/bmp': 'bmp', 'image/heic': 'heic' })[file.type] || 'img';
      link.download = `image-${Date.now()}.${extension}`; doc.body.append(link); link.click(); link.remove();
      status.textContent = '已请求浏览器下载';
    } catch {
      if (!closed) { status.textContent = '无法直接下载，请打开原图后长按或另存为'; original.href = url; original.style.display = 'block'; }
    } finally {
      clearTimeout(timeout);
      // 不能在 click 后立即撤销 URL：浏览器尚未接管下载。
      if (temporary) { const revoke = temporary; const timer = setTimeout(() => browser.URL.revokeObjectURL(revoke), 60000); timer.unref?.(); }
      saving = false; saveController = undefined; if (!closed) saveButton.disabled = loading;
    }
  };
  const closeButton = icon('关闭预览', 'close', close);
  const saveButton = icon('保存图片', 'save', save);
  const menuSave = menuAction('保存图片', () => { dismissSaveMenu(); void save(); });
  const menuCancel = menuAction('取消', dismissSaveMenu);
  menuCard.append(menuSave, menuCancel); saveMenu.append(menuCard);
  const previous = icon('上一张', 'previous', () => go(index - 1));
  const next = icon('下一张', 'next', () => go(index + 1));
  previous.style.cssText += ';position:absolute;left:max(16px,env(safe-area-inset-left,0px));top:50%;transform:translateY(-50%)';
  next.style.cssText += ';position:absolute;right:max(16px,env(safe-area-inset-right,0px));top:50%;transform:translateY(-50%)';
  const render = () => {
    clearHold(); menuOpen = false; saveMenu.style.display = 'none';
    scale = 1; x = y = 0; drag = pinch = undefined; pointers.clear(); lastTap = 0;
    loading = true; saveButton.disabled = true; retry.style.display = 'none'; original.style.display = 'none';
    status.textContent = '加载中…'; counter.textContent = `${index + 1} / ${urls.length}`;
    previous.disabled = index === 0; next.disabled = index === urls.length - 1;
    previous.style.visibility = previous.disabled ? 'hidden' : 'visible'; next.style.visibility = next.disabled ? 'hidden' : 'visible';
    image.style.opacity = '0'; image.src = urls[index]; transform();
  };
  image.onload = () => { if (closed) return; loading = false; image.style.opacity = '1'; saveButton.disabled = saving; status.textContent = ''; transform(); };
  image.onerror = () => { if (closed) return; loading = true; image.style.opacity = '0'; saveButton.disabled = true; status.textContent = '图片加载失败'; retry.style.display = 'block'; };
  const distance = () => { const [a, b] = [...pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  stage.onpointerdown = event => {
    if (event.button !== undefined && event.button !== 0) return;
    clearHold();
    stage.setPointerCapture?.(event.pointerId); pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      drag = { x: event.clientX, y: event.clientY, startX: x, startY: y, moved: false, multi: false };
      if (!loading && !saving) holdTimer = setTimeout(showSaveMenu, 550);
    }
    else if (pointers.size === 2) { pinch = { distance: distance(), scale }; if (drag) drag.multi = true; }
  };
  stage.onpointermove = event => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 2 && pinch) { scale = clamp(pinch.scale * distance() / Math.max(1, pinch.distance), 1, 4); transform(); return; }
    if (!drag || drag.multi) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    drag.moved ||= Math.hypot(dx, dy) > 8;
    if (drag.moved) clearHold();
    if (scale > 1) { x = drag.startX + dx; y = drag.startY + dy; transform(); }
    else if (Math.abs(dx) > Math.abs(dy)) transform(false, dx * ((dx > 0 && index === 0) || (dx < 0 && index === urls.length - 1) ? .2 : .65));
  };
  stage.onpointerup = event => {
    clearHold();
    if (!pointers.has(event.pointerId)) return;
    const gesture = drag; pointers.delete(event.pointerId);
    if (pointers.size) return;
    drag = pinch = undefined;
    if (!gesture || gesture.multi) { transform(true); return; }
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    if (scale === 1 && Math.abs(dx) > Math.min(80, viewport().width * .18) && Math.abs(dx) > Math.abs(dy) * 1.25) { go(index + (dx < 0 ? 1 : -1)); return; }
    if (!gesture.moved) {
      const now = Date.now();
      if (now - lastTap < 300 && Math.hypot(event.clientX - lastTapX, event.clientY - lastTapY) < 32 && !loading) { scale = scale > 1 ? 1 : 2.5; x = y = 0; lastTap = 0; }
      else { lastTap = now; lastTapX = event.clientX; lastTapY = event.clientY; }
    }
    transform(true);
  };
  stage.onpointercancel = event => { clearHold(); pointers.delete(event.pointerId); if (!pointers.size) { drag = pinch = undefined; transform(true); } else if (drag) drag.multi = true; };
  stage.oncontextmenu = event => { event.preventDefault(); showSaveMenu(); };
  stage.onwheel = event => { clearHold(); event.preventDefault(); if (loading) return; scale = clamp(scale * (event.deltaY < 0 ? 1.15 : 1 / 1.15), 1, 4); transform(); };
  const resize = () => { clearHold(); pointers.clear(); drag = pinch = undefined; transform(); };
  const key = event => {
    if (menuOpen) {
      if (event.key === 'Escape') { event.preventDefault?.(); dismissSaveMenu(); }
      else if (event.key === 'Tab') { event.preventDefault?.(); (doc.activeElement === menuSave ? menuCancel : menuSave).focus(); }
      return;
    }
    if (event.key === 'Escape') { event.preventDefault?.(); close(); }
    else if (event.key === 'ArrowLeft') { event.preventDefault?.(); go(index - 1); }
    else if (event.key === 'ArrowRight') { event.preventDefault?.(); go(index + 1); }
    else if (event.key === 'Tab') {
      const controls = [closeButton, saveButton, previous, next, retry, original].filter(value => !value.disabled && value.style.display !== 'none');
      let position = controls.indexOf(doc.activeElement); position = (position + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
      event.preventDefault?.(); controls[position]?.focus();
    }
  };
  header.append(closeButton, counter, saveButton); root.append(stage, header, previous, next, retry, status, original, saveMenu);
  doc.body.style.overflow = 'hidden'; doc.body.append(root);
  browser.addEventListener('keydown', key); browser.addEventListener('resize', resize); browser.addEventListener('blur', clearHold);
  for (const event of ['pagehide', 'popstate', 'hashchange']) browser.addEventListener(event, close);
  doc.addEventListener?.('visibilitychange', clearHold);
  render(); closeButton.focus();
  return close;
}
