const fail = code => Object.assign(new Error('Web video operation did not complete'), { code });
const surfaces = new WeakMap();

/** Real HTML video in the owning renderer's shadow tree; mounting is inert. */
export function installWebVideoElement(browser) {
  if (!browser?.customElements || !browser?.HTMLElement || browser.customElements.get('mizar-video')) return;
  browser.customElements.define('mizar-video', class extends browser.HTMLElement {
    static get observedAttributes() { return ['video-token', 'video-poster', 'video-controls']; }
    constructor() {
      super(); const root = this.attachShadow({ mode: 'open' }), style = browser.document.createElement('style'), video = browser.document.createElement('video');
      style.textContent = ':host{display:flex;min-width:0;min-height:0;overflow:hidden;background:#121721}video{display:block;width:100%;height:100%;object-fit:contain;background:#121721}';
      video.playsInline = true; video.setAttribute('playsinline', ''); video.preload = 'metadata'; root.append(style, video); surfaces.set(this, { video });
    }
    connectedCallback() { this.mounted(); }
    attributeChangedCallback(name) { const surface = surfaces.get(this); if (!surface) return; if (name === 'video-poster') surface.video.poster = this.getAttribute(name) || ''; if (name === 'video-controls') surface.video.controls = this.getAttribute(name) === 'true'; if (name === 'video-token') this.mounted(); }
    mounted() { if (this.isConnected && this.getAttribute('video-token')) this.dispatchEvent(new browser.CustomEvent('videostate', { bubbles: true, composed: true, detail: { mounted: true } })); }
    disconnectedCallback() { surfaces.get(this)?.detached?.(); }
  });
}
function findSurface(root, token) {
  if (!root?.querySelectorAll) return;
  for (const node of root.querySelectorAll('mizar-video')) if (node.getAttribute('video-token') === token && node.isConnected && surfaces.has(node)) return node;
  for (const node of root.querySelectorAll('*')) { const found = node.shadowRoot && findSurface(node.shadowRoot, token); if (found) return found; }
}
function fullscreenContainer(element) {
  for (let node = element; node; node = node.parentElement ?? node.parentNode ?? node.getRootNode?.()?.host) {
    if (node.getAttribute?.('data-mizar-video-fullscreen') !== null && node.getAttribute?.('data-mizar-video-fullscreen') !== undefined) return node;
  }
}
function ownsFullscreen(browser, current) {
  const targets = [current.video, current.fullscreenTarget].filter(Boolean), roots = new Set([browser.document]);
  for (const target of targets) for (let node = target; node; node = node.getRootNode?.()?.host) {
    const root = node.getRootNode?.(); if (!root || roots.has(root)) break; roots.add(root);
  }
  return current.video.webkitPresentationMode === 'fullscreen' || [...roots].some(root => targets.includes(root.fullscreenElement));
}
function restoreFullscreenControls(current) {
  if (current.fullscreenControls !== undefined) { current.video.controls = current.fullscreenControls; current.fullscreenControls = undefined; }
}
async function exitOwnedFullscreen(browser, current) {
  if (!ownsFullscreen(browser, current)) return;
  if (current.video.webkitPresentationMode === 'fullscreen' && typeof current.video.webkitExitFullscreen === 'function') current.video.webkitExitFullscreen();
  else if (typeof browser.document.exitFullscreen === 'function') await browser.document.exitFullscreen();
  else throw fail('UNSUPPORTED');
  if (!ownsFullscreen(browser, current)) restoreFullscreenControls(current);
}

/** Owned files retain their Blob lease; explicit HTTP(S) sources stream through
 * the HTML media element. No arbitrary filesystem path, preload download cache
 * or background-playback promise is introduced. */
export function createWebVideoPlayer(browser, resources, options = {}) {
  installWebVideoElement(browser);
  let session, disposed = false;
  function state(current) { const video = current.video; if (!Number.isFinite(video.duration) || video.duration <= 0 || video.videoWidth <= 0 || video.videoHeight <= 0) throw fail('MEDIA_ERROR'); return { id: current.requestId, state: video.ended ? 'ended' : video.paused ? 'paused' : 'playing', currentTime: video.currentTime, duration: video.duration, width: video.videoWidth, height: video.videoHeight, playbackRate: video.playbackRate, muted: video.muted, loop: video.loop }; }
  const emit = (current, event, extra = {}) => { if (!current.element || current.retired || session !== current) return; try { current.element.dispatchEvent(new browser.CustomEvent('videostate', { bubbles: true, composed: true, detail: { event, state: state(current), ...extra } })); } catch {} };
  const close = async requestId => {
    const current = session; if (!current || current.requestId !== requestId) return null;
    if (current.closing) return current.closing;
    current.retired = true;
    const closing = (async () => {
      clearTimeout(current.timer); current.reject?.(fail('CANCELLED'));
      for (const cancel of current.removals) cancel(); current.removals.length = 0;
      if (current.surface?.detached === current.detached) current.surface.detached = undefined;
      current.video.onloadedmetadata = current.video.onerror = null;
      // Keep the physical owner charged until its own fullscreen exit receipt.
      // Failed cleanup remains retryable instead of acknowledging a lost owner.
      const fullscreenExit = exitOwnedFullscreen(browser, current);
      current.video.pause(); current.video.removeAttribute('src'); current.video.load(); current.panel?.remove();
      if (current.url) { browser.URL.revokeObjectURL(current.url); current.url = undefined; }
      current.lease?.release(); current.lease = undefined;
      try { await fullscreenExit; } finally { if (!ownsFullscreen(browser, current)) restoreFullscreenControls(current); }
      if (session === current) session = undefined; return null;
    })();
    current.closing = closing;
    try { return await closing; } catch (error) { if (current.closing === closing) current.closing = undefined; throw error; }
  };
  const available = () => !disposed && !!browser?.document && typeof browser?.URL?.createObjectURL === 'function' && typeof resources?.acquire === 'function';
  return {
    available, embeddedAvailable: () => available() && !!browser?.customElements?.get('mizar-video'),
    embeddedFullscreenAvailable: () => { if (!available() || !browser?.customElements?.get('mizar-video')) return false; const video = browser.document.createElement('video'); return browser.document.fullscreenEnabled !== false && typeof video.requestFullscreen === 'function' || typeof video.webkitEnterFullscreen === 'function'; },
    async createVideoPlayer(input) {
      if (disposed) throw fail('CANCELLED'); if (!available()) throw fail('UNSUPPORTED'); if (session) throw fail('RESOURCE_EXHAUSTED');
      if ((input.fileId !== undefined) === (input.src !== undefined) || input.src !== undefined && (typeof input.src !== 'string' || !/^https?:\/\//i.test(input.src) || /[\s\u0000-\u001f]/.test(input.src))) throw fail('INVALID_ARGUMENT');
      let lease, current;
      try {
        if (input.fileId !== undefined) { lease = resources.acquire(input.fileId); if (!lease.file.type.startsWith('video/')) throw fail('MEDIA_ERROR'); }
        const element = input.viewId ? findSurface(options.getCameraRoot?.() ?? browser.document, input.viewId) : undefined;
        if (input.viewId && !element) throw fail('CANCELLED');
        const surface = element && surfaces.get(element), video = surface?.video ?? browser.document.createElement('video');
        let panel;
        if (!element) { panel = browser.document.createElement('div'); const button = browser.document.createElement('button'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', '视频播放'); Object.assign(panel.style, { position: 'fixed', inset: '0', zIndex: '10001', background: '#000', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }); Object.assign(video.style, { width: '100%', maxHeight: 'calc(100% - 64px)' }); video.controls = true; button.textContent = '关闭'; button.style.margin = '12px'; button.onclick = () => { void close(input.requestId).catch(() => {}); }; panel.append(video, button); browser.document.body.append(panel); }
        video.playsInline = true; video.preload = 'metadata'; video.muted = input.muted === true; video.loop = input.loop === true; video.style.objectFit = input.objectFit ?? 'contain';
        const url = lease ? browser.URL.createObjectURL(lease.file) : undefined;
        current = { requestId: input.requestId, lease, panel, video, element, surface, url, removals: [] }; session = current;
        current.detached = () => { void close(input.requestId).catch(() => {}); }; if (surface) surface.detached = current.detached;
        for (const event of ['play', 'pause', 'ended', 'timeupdate']) { const listener = () => emit(current, event); video.addEventListener(event, listener); current.removals.push(() => video.removeEventListener(event, listener)); }
        const fullscreen = () => { const value = ownsFullscreen(browser, current); if (!value) restoreFullscreenControls(current); emit(current, 'fullscreenchange', { fullscreen: value }); };
        browser.document.addEventListener('fullscreenchange', fullscreen); video.addEventListener('webkitpresentationmodechanged', fullscreen); current.removals.push(() => browser.document.removeEventListener('fullscreenchange', fullscreen), () => video.removeEventListener('webkitpresentationmodechanged', fullscreen));
        await new Promise((resolve, reject) => {
          current.reject = reject; current.timer = setTimeout(() => reject(fail('TIMEOUT')), 30000);
          video.onloadedmetadata = () => { try { state(current); resolve(); } catch (error) { reject(error); } };
          video.onerror = () => { reject(fail('MEDIA_ERROR')); if (element) element.dispatchEvent(new browser.CustomEvent('videostate', { bubbles: true, composed: true, detail: { event: 'error', requestId: input.requestId, code: 'MEDIA_ERROR' } })); };
          video.src = url ?? input.src; video.load();
        });
        clearTimeout(current.timer); current.reject = undefined; if (session !== current || disposed) throw fail('CANCELLED');
        if (input.autoplay) { try { await video.play(); } catch (error) { if (error?.name !== 'NotAllowedError') throw error; /* Browser policy is not a corrupt source: keep paused controls available for a real user gesture. */ } }
        emit(current, 'ready'); return state(current);
      } catch (error) { if (current) await close(input.requestId); else lease?.release(); throw error; }
    },
    async controlVideoPlayer(input) {
      const current = session; if (!current || current.requestId !== input.requestId || current.retired || disposed) throw fail('CANCELLED'); const video = current.video;
      if (input.command === 'play') await video.play();
      else if (input.command === 'pause') video.pause();
      else if (input.command === 'rate') video.playbackRate = input.value;
      else if (input.command === 'muted') video.muted = input.value;
      else if (input.command === 'loop') video.loop = input.value;
      else if (input.command === 'objectFit') video.style.objectFit = input.value;
      else if (input.command === 'fullscreen') {
        if (!ownsFullscreen(browser, current)) {
          const target = !video.controls && current.element ? fullscreenContainer(current.element) ?? video : video;
          if (typeof target.requestFullscreen === 'function') { current.fullscreenTarget = target; await target.requestFullscreen(); }
          else if (typeof video.webkitEnterFullscreen === 'function') { // iOS Safari only exposes the native video presentation UI.
            current.fullscreenControls = video.controls; video.controls = true;
            try { video.webkitEnterFullscreen(); } catch (error) { restoreFullscreenControls(current); throw error; }
          } else throw fail('UNSUPPORTED');
        }
      }
      else if (input.command === 'exitFullscreen') await exitOwnedFullscreen(browser, current);
      else if (input.command === 'seek') {
        if (input.value > video.duration) throw fail('INVALID_ARGUMENT');
        await new Promise((resolve, reject) => { const cleanup = () => { clearTimeout(timer); video.removeEventListener('seeked', done); }; const done = () => { cleanup(); resolve(); }; const timer = setTimeout(() => { cleanup(); reject(fail('TIMEOUT')); }, 5000); video.addEventListener('seeked', done, { once: true }); if (Math.abs(video.currentTime - input.value) < .001) { done(); return; } video.currentTime = input.value; });
      } else if (input.command !== 'state') throw fail('INVALID_ARGUMENT');
      if (session !== current) throw fail('CANCELLED'); return state(current);
    },
    closeVideoPlayer: input => close(input.requestId),
    dispose() { disposed = true; if (session) void close(session.requestId).catch(() => {}); },
  };
}
