// DOM camera ownership is shared between runtime instances in this document.
// Decoding uses actual browser BarcodeDetector results, never a QR action router.
import { createWebVideoRecorder, webVideoMime, VIDEO_CAPTURE_BYTES } from './web-video.mjs';
export const webCaptureSessions = new WeakMap();
const sessions = webCaptureSessions;
const barcodes = ['code_128', 'code_39', 'code_93', 'codabar', 'ean_13', 'ean_8', 'itf', 'upc_a', 'upc_e'];
const error = (code, message) => Object.assign(new Error(message), { code });

// UI only. The guide never crops decoding, and controls keep their real DOM
// labels for screen readers. Capture/file ownership still belongs to run().
function captureChrome(doc, view, { scan, recordingVideo, video, message, start, capture, stopRecording, cancel, maxDuration, album, torch }) {
  const element = (tag, className, text) => {
    const node = doc.createElement(tag); node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const style = element('style', '');
  style.textContent = `
    .mz-capture-layer{padding:0!important;background:#090B10!important;color:#fff!important;font:14px system-ui!important}
    .mz-capture-shell{width:100%!important;height:100%!important;max-height:none!important;overflow:hidden!important;padding:0!important;border-radius:0!important;gap:0!important;background:#090B10!important;color:#fff!important;display:flex;flex-direction:column;box-sizing:border-box;padding-top:env(safe-area-inset-top)!important;padding-bottom:env(safe-area-inset-bottom)!important;padding-left:env(safe-area-inset-left)!important;padding-right:env(safe-area-inset-right)!important}
    .mz-capture-header{height:56px;flex:none;position:relative;display:flex;align-items:center;justify-content:center}
    .mz-capture-title{font-size:17px;font-weight:500;line-height:24px;margin:0;letter-spacing:.2px}
    .mz-capture-header--video{height:72px;flex-direction:column;gap:4px}
    .mz-capture-clock{display:none;font:400 13px/18px system-ui;font-variant-numeric:tabular-nums}
    .mz-capture-clock::before{content:'';display:inline-block;width:6px;height:6px;margin-right:6px;vertical-align:1px;border-radius:50%;background:#FF655C}
    .mz-capture-back{position:absolute;left:8px;top:6px;width:44px;height:44px;min-height:44px!important;padding:0!important;background:transparent!important;border:0!important;border-radius:22px!important;font-size:0!important;color:#fff!important}
    .mz-capture-back::before{content:'';position:absolute;left:18px;top:15px;width:12px;height:12px;border-left:2px solid white;border-bottom:2px solid white;transform:rotate(45deg)}
    .mz-capture-preview{position:relative;flex:1;min-height:0;display:flex;align-items:center;justify-content:center;overflow:hidden;background:#090B10;container-type:size}
    .mz-capture-preview video{display:block;width:100%;height:100%;max-height:none!important;object-fit:contain;background:#090B10}
    .mz-capture-start{position:absolute;min-height:44px!important;padding:12px 24px!important;border-radius:24px!important;background:#D83A48!important;font:500 14px system-ui!important;z-index:2}
    .mz-capture-guide{display:none;position:absolute;width:min(248px,calc(100% - 48px));aspect-ratio:1;box-shadow:0 0 0 100vmax rgba(0,0,0,.44);pointer-events:none}
    @supports(height:1cqh){.mz-capture-guide{width:min(248px,calc(100cqw - 48px),calc(100cqh - 40px))}}
    .mz-capture-corner{position:absolute;width:24px;height:24px;border:0 solid #FF655C;border-radius:5px}
    .mz-capture-corner:nth-child(1){left:0;top:0;border-top-width:2.5px;border-left-width:2.5px}
    .mz-capture-corner:nth-child(2){right:0;top:0;border-top-width:2.5px;border-right-width:2.5px}
    .mz-capture-corner:nth-child(3){left:0;bottom:0;border-bottom-width:2.5px;border-left-width:2.5px}
    .mz-capture-corner:nth-child(4){right:0;bottom:0;border-bottom-width:2.5px;border-right-width:2.5px}
    .mz-capture-footer{flex:none;min-height:172px;padding:18px 16px 14px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:12px}
    .mz-capture-footer--scan{min-height:176px;gap:8px}
    .mz-scan-tools{display:flex;justify-content:center;align-items:center;gap:64px;margin-top:8px}
    .mz-scan-tool{width:72px;min-height:60px!important;padding:4px!important;border:0!important;border-radius:12px!important;background:transparent!important;color:white!important;font-size:0!important;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:7px}
    .mz-scan-tool svg{width:26px;height:26px;display:block;flex:none}
    .mz-scan-tool-label{font:400 12px/17px system-ui;color:inherit}
    .mz-scan-tool:disabled{opacity:.35;cursor:default}
    .mz-scan-tool[aria-pressed=true]{color:#FF655C!important}
    .mz-capture-hint{font:400 14px/20px system-ui;text-align:center;color:#fff}
    .mz-capture-detail{font:400 12px/18px system-ui;text-align:center;color:rgba(255,255,255,.62)}
    .mz-capture-shutters{height:76px;display:flex;justify-content:center;align-items:center}
    .mz-capture-shutter{position:relative;flex:none;width:76px;height:76px;min-height:76px!important;padding:0!important;border:2.5px solid white!important;border-radius:50%!important;background:transparent!important;font-size:0!important;color:#fff!important}
    .mz-capture-shutter::before{content:'';position:absolute;inset:5px;border-radius:50%;background:white}
    .mz-capture-shutter--video::before{inset:9px;background:#FF655C}
    .mz-capture-shutter--stop::before{inset:23px;border-radius:5px;background:#FF655C}
    .mz-capture-shutter:disabled{opacity:.45;cursor:default}
    .mz-capture-shell button:focus-visible{outline:2px solid #FF655C;outline-offset:4px}
    @media(min-width:700px) and (min-height:600px){.mz-capture-shell{max-width:600px;margin:auto}}
    @media(max-height:500px){.mz-capture-header{height:44px}.mz-capture-header--video{height:60px}.mz-capture-back{top:0}.mz-capture-footer{min-height:108px;padding:8px 16px;gap:6px}.mz-capture-shutters{height:56px}.mz-capture-shutter{width:56px;height:56px;min-height:56px!important}.mz-capture-shutter--stop::before{inset:15px}.mz-capture-footer--scan{min-height:128px}.mz-scan-tools{margin-top:0;gap:48px}.mz-scan-tool{min-height:52px!important;gap:4px}}
  `;
  view.layer.className = 'mz-capture-layer'; view.card.className = 'mz-capture-shell';
  if (view.heading) view.heading.style.display = 'none';
  const header = element('header', `mz-capture-header${recordingVideo ? ' mz-capture-header--video' : ''}`);
  const title = element('h2', 'mz-capture-title', scan ? '扫一扫' : recordingVideo ? '拍视频' : '拍照');
  cancel.className = 'mz-capture-back'; cancel.setAttribute('aria-label', '返回'); cancel.setAttribute('title', '取消拍摄');
  header.append(cancel, title);
  const clock = element('div', 'mz-capture-clock'); if (recordingVideo) header.append(clock);
  let clockInterval;
  const clearClock = () => { if (clockInterval !== undefined) { clearInterval(clockInterval); clockInterval = undefined; } };
  const preview = element('div', 'mz-capture-preview');
  video.setAttribute('aria-label', '相机取景画面'); start.className = 'mz-capture-start';
  preview.append(video);
  const guide = element('div', 'mz-capture-guide'); guide.setAttribute('aria-hidden', 'true');
  if (scan) { for (let i = 0; i < 4; i++) guide.append(element('span', 'mz-capture-corner')); preview.append(guide); }
  preview.append(start);
  const footer = element('div', `mz-capture-footer${scan ? ' mz-capture-footer--scan' : ''}`);
  message.className = 'mz-capture-hint'; message.setAttribute('aria-live', 'polite'); footer.append(message);
  const detail = element('div', 'mz-capture-detail', recordingVideo ? '将使用相机和麦克风，仅保存在本机' : '画面仅在本机处理');
  if (!scan) {
    const shutters = element('div', 'mz-capture-shutters');
    capture.className = `mz-capture-shutter${recordingVideo ? ' mz-capture-shutter--video' : ''}`;
    stopRecording.className = 'mz-capture-shutter mz-capture-shutter--stop';
    shutters.append(capture); if (recordingVideo) shutters.append(stopRecording); footer.append(shutters);
  }
  footer.append(detail);
  let torchLabel;
  if (scan && (album || torch)) {
    const tools = element('div', 'mz-scan-tools');
    const decorate = (button, name, paths) => {
      button.className = 'mz-scan-tool'; button.setAttribute('aria-label', name);
      const svg = doc.createElementNS?.('http://www.w3.org/2000/svg', 'svg') ?? doc.createElement('svg');
      for (const [key, value] of Object.entries({ viewBox: '0 0 28 28', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(key, value);
      for (const d of paths) { const path = doc.createElementNS?.('http://www.w3.org/2000/svg', 'path') ?? doc.createElement('path'); path.setAttribute('d', d); svg.append(path); }
      const label = element('span', 'mz-scan-tool-label', name); button.append(svg, label); tools.append(button); return label;
    };
    if (album) decorate(album, '相册', ['M5 4.5h18a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 22V6A1.5 1.5 0 0 1 5 4.5Z', 'M4 20l7-7 5 5 3-3 5 5', 'M19 9a1.5 1.5 0 1 0-3 0 1.5 1.5 0 0 0 3 0Z']);
    if (torch) { torchLabel = decorate(torch, '手电筒', ['M7 6h14l-3 6v11a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1V12L7 6Z', 'M10 12h8M12 17h4', 'M14 1v2M6 2l2 2M22 2l-2 2']); torch.setAttribute('aria-pressed', 'false'); }
    footer.append(tools);
  }
  view.card.append(style, header, preview, footer);
  return {
    ready() { guide.style.display = scan ? 'block' : 'none'; message.textContent = scan ? '将二维码 / 条码放入框内' : recordingVideo ? '轻触开始录制' : '轻触拍照'; detail.textContent = scan ? '对准即可自动识别' : recordingVideo ? `最长 ${maxDuration} 秒` : ''; },
    recording() {
      message.textContent = '轻触结束录制'; clock.style.display = 'block';
      // Informational UI elapsed time only; never written into media metadata.
      const began = Date.now();
      const tick = () => { const seconds = Math.max(0, Math.floor((Date.now() - began) / 1000)); clock.textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`; };
      clearClock(); tick(); clockInterval = setInterval(tick, 1000);
    },
    processing() { clearClock(); message.textContent = '处理中…'; },
    torch(on) { torch?.setAttribute('aria-pressed', String(on)); if (torchLabel) torchLabel.textContent = on ? '轻触关闭' : '手电筒'; torch?.setAttribute('aria-label', on ? '关闭手电筒' : '打开手电筒'); },
    dispose: clearClock,
  };
}
export function createWebCaptureRuntime(browser, hooks) {
  const doc = browser?.document; let disposed = false;
  const pending = new Map(); let sequence = 0;
  const cameraSupported = !!doc && !!browser?.navigator?.mediaDevices?.getUserMedia && browser?.isSecureContext !== false;
  const scanSupported = cameraSupported && typeof browser?.BarcodeDetector === 'function' && typeof browser.BarcodeDetector.getSupportedFormats === 'function';
  const videoSupported = cameraSupported && !!webVideoMime(browser);
  async function run(input = {}, scan) {
    if (!input || typeof input !== 'object' || Array.isArray(input) || (input.signal !== undefined && (!input.signal || typeof input.signal.aborted !== 'boolean' || typeof input.signal.addEventListener !== 'function' || typeof input.signal.removeEventListener !== 'function'))) throw error('INVALID_ARGUMENT', 'Invalid capture options or signal');
    if (disposed || input.signal?.aborted) throw error('CANCELLED', 'Capture was cancelled');
    const recordingVideo = !scan && input.mediaType?.length === 1 && input.mediaType[0] === 'video';
    if (!(scan ? scanSupported : recordingVideo ? videoSupported : cameraSupported)) throw error('UNSUPPORTED', scan ? 'This browser does not provide camera BarcodeDetector support' : 'Camera capture requires supported media APIs in a secure browser context');
    const timeout = input.timeout ?? 120000; const requestId = input.requestId ?? `web-capture-${++sequence}`;
    if (!Number.isInteger(timeout) || timeout < 1 || timeout > 600000 || typeof requestId !== 'string' || !requestId || requestId.length > 160) throw error('INVALID_ARGUMENT', 'Invalid capture request');
    const scanType = input.scanType ?? ['qrCode', 'barCode'];
    if (scan) {
      if (!Array.isArray(scanType) || !scanType.length || scanType.some(type => type !== 'qrCode' && type !== 'barCode')) throw error('INVALID_ARGUMENT', 'Invalid scanType');
      if (input.onlyFromCamera !== undefined && typeof input.onlyFromCamera !== 'boolean') throw error('INVALID_ARGUMENT', 'onlyFromCamera must be boolean');
    } else if ((input.count ?? 1) !== 1 || (input.mediaType ?? ['image']).length !== 1 || !['image', 'video'].includes((input.mediaType ?? ['image'])[0]) || (input.sourceType ?? ['camera']).length !== 1 || (input.sourceType ?? ['camera'])[0] !== 'camera') {
      throw error('UNSUPPORTED', 'Camera capture supports one image or video from camera only');
    }
    const maxDuration = recordingVideo ? input.maxDuration ?? 10 : undefined;
    if (maxDuration !== undefined && (!Number.isInteger(maxDuration) || maxDuration < 3 || maxDuration > 60) || input.maxDuration !== undefined && (!recordingVideo || typeof input.maxDuration !== 'number')) throw error('INVALID_ARGUMENT', 'maxDuration requires camera video and integer 3..60 seconds');
    if (sessions.has(browser) || hooks.busy()) throw error('RESOURCE_EXHAUSTED', 'A media picker or scanner is already open');
    // 仅扫码构建会裁掉 web-video，非录制流程不能读取它的默认限额。
    const videoBudget = recordingVideo ? input.maxVideoBytes ?? VIDEO_CAPTURE_BYTES : undefined;
    if (input.maxVideoBytes !== undefined && (!recordingVideo || !Number.isSafeInteger(videoBudget) || videoBudget < 1 || videoBudget > 100 * 1024 * 1024)) throw error('INVALID_ARGUMENT','Invalid video byte budget');
    let reservation = recordingVideo ? hooks.reserve?.(videoBudget) : undefined;
    const token = {}; sessions.set(browser, token); hooks.setBusy(true);
    return new Promise((resolve, reject) => {
      let settled = false; let stream; let frame; let detector; let detecting = false; let started = false; let acquiring = false; let layer; let previousFocus;
      let recorder, recordingPending = false, chrome, pickerOpen = false, albumPending = false, albumInput, albumController;
      let torchTrack, torchOn = false, torchPending = false, albumButton, torchButton, scanRevision = 0;
      const trackRemovals = [];
      const safe = work => { try { work(); } catch { /* Cleanup must never hide the capture outcome. */ } };
      const stopTracks = value => { for (const track of value?.getTracks?.() ?? []) safe(() => track.stop()); };
      const releaseLease = () => {
        if (acquiring || recordingPending || albumPending || torchPending || sessions.get(browser) !== token) return;
        if (reservation !== undefined) { safe(() => hooks.unreserve?.(reservation)); reservation = undefined; }
        sessions.delete(browser); safe(() => hooks.setBusy(false));
      };
      const finish = (result, failure) => {
        if (settled) return; settled = true; clearTimeout(timer); if (frame !== undefined) safe(() => browser.cancelAnimationFrame?.(frame));
        pending.delete(requestId); safe(() => input.signal?.removeEventListener('abort', cancel)); safe(() => browser.removeEventListener?.('keydown', key)); safe(() => browser.removeEventListener?.('pagehide', cancel)); safe(() => doc.removeEventListener?.('visibilitychange', visibility));
        if (failure) safe(() => recorder?.cancel());
        safe(() => albumController?.abort());
        safe(() => chrome?.dispose());
        for (const remove of trackRemovals.splice(0)) safe(remove);
        safe(() => stopTracks(stream));
        if (video) { safe(() => { video.srcObject = null; }); safe(() => video.pause?.()); }
        safe(() => layer?.remove()); safe(() => previousFocus?.focus?.()); releaseLease();
        if (failure) reject(failure); else resolve(result);
      };
      const cancel = () => finish(undefined, error('CANCELLED', 'Capture was cancelled'));
      const key = event => { if (event.key === 'Escape' && !pickerOpen) cancel(); };
      const visibility = () => { if (doc.hidden && !pickerOpen) cancel(); };
      const timer = setTimeout(() => finish(undefined, error('TIMEOUT', 'Capture timed out')), timeout);
      let video;
      const normalizeError = value => value?.code && typeof value.code === 'string' ? value : error(value?.name === 'NotAllowedError' || value?.name === 'SecurityError' ? 'PERMISSION_DENIED' : value?.name === 'NotFoundError' || value?.name === 'NotSupportedError' ? 'UNSUPPORTED' : 'MEDIA_ERROR', value?.message || 'Camera capture failed');
      pending.set(requestId, cancel);
      try { input.signal?.addEventListener('abort', cancel, { once: true }); } catch (failure) { finish(undefined, normalizeError(failure)); return; }
      if (input.signal?.aborted) { cancel(); return; }
      const setup = async () => {
        let selectedFormats;
        if (scan) {
          const available = await browser.BarcodeDetector.getSupportedFormats();
          const requested = [...(scanType.includes('qrCode') ? ['qr_code'] : []), ...(scanType.includes('barCode') ? barcodes : [])];
          selectedFormats = requested.filter(format => available.includes(format));
          if (!selectedFormats.length) throw error('UNSUPPORTED', 'This browser supports none of the requested barcode formats');
          detector = new browser.BarcodeDetector({ formats: selectedFormats });
        }
        if (settled || disposed) return;
        previousFocus = doc.activeElement;
        const view = hooks.panel(scan ? '扫一扫' : recordingVideo ? '拍视频' : '拍照'); layer = view.layer;
        video = doc.createElement('video'); video.autoplay = true; video.muted = true; video.playsInline = true; video.setAttribute('playsinline', ''); video.style.cssText = 'width:100%;max-height:55vh;object-fit:contain;background:#10131a';
        const message = doc.createElement('div'); message.textContent = '点击启动相机，开始取景';
        const capture = hooks.button(recordingVideo ? '开始录制' : '拍照', () => {
          if (settled || !stream || !video.videoWidth || !video.videoHeight) return;
          capture.disabled = true;
          try {
            const width = video.videoWidth, height = video.videoHeight;
            if (recordingVideo) {
              if (width > 1920 || height > 1920 || width > 1920 * 1080 / height) throw error('RESOURCE_EXHAUSTED', 'Video frame exceeds 1080p capture budget');
              recorder = createWebVideoRecorder(browser, stream, { maxDuration, maxVideoBytes: input.maxVideoBytes, register: blob => { const file = hooks.register(blob, reservation); reservation = undefined; return file; },
                active: () => !settled && !disposed, onResult: result => finish(result), onError: failure => finish(undefined, normalizeError(failure)),
                onPending: value => { recordingPending = value; if (!value && settled) releaseLease(); } });
              recorder.start(); if (settled) return; chrome.recording();
              capture.style.display = 'none'; stopRecording.style.display = ''; stopRecording.disabled = false; return;
            }
            if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || width > 24000000 / height) throw error('RESOURCE_EXHAUSTED', 'Camera frame exceeds the 24 megapixel capture limit');
            const canvas = doc.createElement('canvas'); canvas.width = width; canvas.height = height;
            const context = canvas.getContext('2d'); if (!context || typeof canvas.toBlob !== 'function') throw error('UNSUPPORTED', 'This browser cannot encode a captured frame');
            chrome.processing(); context.drawImage(video, 0, 0);
            canvas.toBlob(blob => {
              if (settled || disposed) return;
              try {
                if (!blob || !blob.size) throw error('MEDIA_ERROR', 'The browser returned an empty camera image');
                if (blob.size > 50 * 1024 * 1024) throw error('RESOURCE_EXHAUSTED', 'Camera image exceeds 50 MiB');
                const file = hooks.register(blob); finish({ files: [{ ...file, type: 'image', name: 'capture.jpg' }] });
              } catch (failure) { finish(undefined, normalizeError(failure)); }
            }, 'image/jpeg', 0.9);
          } catch (failure) { finish(undefined, normalizeError(failure)); }
        });
        capture.disabled = true;
        const stopRecording = hooks.button('结束录制', () => { if (!settled && recorder) { stopRecording.disabled = true; chrome.processing(); recorder.stop(); } });
        stopRecording.disabled = true; stopRecording.style.display = 'none';
        const schedule = () => {
          if (!settled && !albumPending && stream) {
            if (frame !== undefined) safe(() => browser.cancelAnimationFrame?.(frame));
            frame = browser.requestAnimationFrame(detect);
          }
        };
        const detect = async () => {
          if (settled || detecting || albumPending || !stream) return;
          if (!video.videoWidth || !video.videoHeight || video.readyState < 2) { schedule(); return; }
          detecting = true; const revision = scanRevision;
          try {
            const results = await detector.detect(video);
            if (settled || albumPending || revision !== scanRevision) return;
            const match = results.find(value => selectedFormats.includes(value.format) && typeof value.rawValue === 'string' && value.rawValue.length && value.rawValue.length <= 65536);
            if (match) { finish({ result: match.rawValue, scanType: match.format === 'qr_code' ? 'qrCode' : 'barCode', format: match.format }); return; }
          } catch (failure) { if (!settled && !albumPending && revision === scanRevision) finish(undefined, normalizeError(failure)); }
          finally { detecting = false; schedule(); }
        };
        const setTorch = async desired => {
          if (!torchTrack || torchPending) return;
          torchPending = true; torchButton.disabled = true;
          try {
            await torchTrack.applyConstraints({ advanced: [{ torch: desired }] });
            const observed = torchTrack.getSettings?.().torch;
            if (settled || disposed || albumPending && desired) {
              if (desired) await torchTrack.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {});
              return;
            }
            if (typeof observed !== 'boolean' || observed !== desired) throw error('UNSUPPORTED', 'Torch state was not confirmed');
            torchOn = observed; chrome.torch(torchOn);
          } catch {
            // A fulfilled constraint without a matching settings receipt must
            // not leave an unknown lamp lit while the UI still says off.
            if (desired) await torchTrack?.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {});
            const observed = torchTrack?.getSettings?.().torch;
            if (observed !== false) {
              finish(undefined, error('MEDIA_ERROR', 'Cannot confirm torch is off; the owned camera was stopped'));
              return;
            }
            torchOn = false; if (!settled) chrome.torch(false);
            if (!settled) message.textContent = '当前设备无法切换手电筒';
          } finally {
            torchPending = false;
            if (!settled) torchButton.disabled = albumPending || !torchTrack;
            if (settled) releaseLease();
          }
        };
        if (scan) {
          torchButton = hooks.button('手电筒', () => { if (!settled && !albumPending) return setTorch(!torchOn); });
          torchButton.disabled = true; torchButton.setAttribute('title', '启动相机后，按设备实际能力启用');
          if (input.onlyFromCamera !== true) {
            albumButton = hooks.button('相册', () => {
              if (settled || albumPending || acquiring || torchPending) return;
              if (typeof hooks.scanAlbum !== 'function') { message.textContent = '当前浏览器不支持相册识别'; return; }
              albumPending = true; pickerOpen = true; scanRevision++; albumButton.disabled = true; torchButton.disabled = true;
              if (frame !== undefined) safe(() => browser.cancelAnimationFrame?.(frame));
              // Do not await before click(): it must retain this user gesture.
              if (torchTrack && torchOn) void setTorch(false);
              albumInput = doc.createElement('input'); albumInput.type = 'file'; albumInput.accept = 'image/jpeg,image/png'; albumInput.multiple = false; albumInput.style.display = 'none';
              const resume = hint => {
                safe(() => albumInput?.remove()); albumInput = undefined; albumPending = false; pickerOpen = false; albumController = undefined;
                if (settled) { releaseLease(); return; }
                albumButton.disabled = false; torchButton.disabled = !torchTrack || torchPending;
                message.textContent = hint || (stream ? '将二维码 / 条码放入框内' : '点击启动相机，开始取景'); schedule();
              };
              albumInput.oncancel = () => resume();
              albumInput.onchange = async () => {
                if (!pickerOpen) return; pickerOpen = false;
                const files = Array.from(albumInput.files ?? []);
                if (settled || disposed || !files.length) { resume(); return; }
                try {
                  if (files.length !== 1 || !Number.isSafeInteger(files[0].size) || files[0].size <= 0 || files[0].size > 50 * 1024 * 1024) throw error('RESOURCE_EXHAUSTED', 'Selected image exceeds scan budget');
                  message.textContent = '正在识别图片…';
                  const Controller = browser.AbortController ?? globalThis.AbortController;
                  albumController = typeof Controller === 'function' ? new Controller() : undefined;
                  const result = await hooks.scanAlbum(files[0], { scanType, timeout, ...(albumController ? { signal: albumController.signal } : {}) });
                  if (!settled && !disposed) finish(result);
                  resume();
                } catch (failure) { resume(failure?.code === 'RESOURCE_EXHAUSTED' ? '图片过大，请选择较小的图片' : failure?.code === 'UNSUPPORTED' ? '该图片格式或浏览器暂不支持识别' : '未识别到二维码或条码，请重新选择'); }
              };
              doc.body.append(albumInput);
              try { albumInput.click(); } catch { resume('无法打开相册，请重试'); }
            });
          }
        }
        const start = hooks.button('启动相机', async () => {
          if (settled || started || albumPending) return; started = true; start.disabled = true; if (albumButton) albumButton.disabled = true; message.textContent = '正在打开相机…';
          try {
            acquiring = true;
            try {
              const acquired = await browser.navigator.mediaDevices.getUserMedia({ audio: recordingVideo, video: { facingMode: { ideal: 'environment' }, width: { ideal: recordingVideo ? 1280 : 1920, ...(recordingVideo ? { max: 1920 } : {}) }, height: { ideal: recordingVideo ? 720 : 1080, ...(recordingVideo ? { max: 1080 } : {}) }, ...(recordingVideo ? { frameRate: { ideal: 24, max: 30 } } : {}) } });
              if (settled || disposed) { safe(() => stopTracks(acquired)); return; }
              stream = acquired;
            } finally { acquiring = false; if (settled) releaseLease(); }
            video.srcObject = stream;
            for (const track of (recordingVideo ? stream.getTracks?.() : stream.getVideoTracks?.()) ?? []) {
              track.addEventListener?.('ended', cancel, { once: true });
              trackRemovals.push(() => track.removeEventListener?.('ended', cancel));
            }
            await video.play(); if (settled) return; start.style.display = 'none';
            chrome.ready(); capture.disabled = false;
            if (scan) {
              if (albumButton) albumButton.disabled = false;
              const track = stream.getVideoTracks?.()[0]; let capability, observed;
              try { capability = track?.getCapabilities?.().torch; observed = track?.getSettings?.().torch; } catch { /* Optional hardware probing must not fail camera scanning. */ }
              if (typeof track?.applyConstraints === 'function' && typeof observed === 'boolean' && (capability === true || Array.isArray(capability) && capability.includes(true))) {
                torchTrack = track; torchOn = track.getSettings().torch === true; torchButton.disabled = false; torchButton.setAttribute('title', '切换手电筒'); chrome.torch(torchOn);
              } else torchButton.setAttribute('title', '当前设备或浏览器不支持手电筒');
              if (typeof browser.requestAnimationFrame !== 'function') throw error('UNSUPPORTED', 'Browser frame scheduling is unavailable'); schedule();
            }
          } catch (failure) { if (!settled) finish(undefined, normalizeError(failure)); }
        });
        chrome = captureChrome(doc, view, { scan, recordingVideo, video, message, start, capture, stopRecording, cancel: hooks.button('取消', cancel), maxDuration, album: albumButton, torch: torchButton });
        browser.addEventListener?.('keydown', key); browser.addEventListener?.('pagehide', cancel); doc.addEventListener?.('visibilitychange', visibility); start.focus();
      };
      setup().catch(failure => finish(undefined, normalizeError(failure)));
    });
  }
  return {
    cameraSupported, videoSupported, scanSupported,
    chooseMedia: options => run(options, false), scanCode: options => run(options, true),
    cancel(requestId) { pending.get(requestId)?.(); },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...pending.values()]) cancel(); },
  };
}
