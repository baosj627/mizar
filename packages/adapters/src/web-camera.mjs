import { webCaptureSessions } from './web-capture.mjs';
import { createWebVideoRecorder, webVideoMime } from './web-video.mjs';
const surfaces = new WeakMap();
const error = (code, message) => Object.assign(new Error(message), { code });
const validToken = value => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,160}$/.test(value);
const normalize = value => value?.code ? value : error(value?.name === 'NotAllowedError' || value?.name === 'SecurityError' ? 'PERMISSION_DENIED' : value?.name === 'NotFoundError' || value?.name === 'NotSupportedError' ? 'UNSUPPORTED' : 'MEDIA_ERROR', 'Browser camera operation failed');

/** A real Web Component, not an absolutely positioned imitation of native UI. Mount is inert. */
export function installWebCameraElement(browser) {
  if (!browser?.customElements || !browser?.HTMLElement || browser.customElements.get('mizar-camera')) return;
  browser.customElements.define('mizar-camera', class extends browser.HTMLElement {
    constructor() {
      super(); const root = this.attachShadow({ mode: 'open' });
      const style = browser.document.createElement('style'); style.textContent = ':host{display:flex;min-width:0;overflow:hidden;background:#161B25}video{display:block;width:100%;height:100%;object-fit:contain;background:#161B25}';
      const video = browser.document.createElement('video'); video.muted = true; video.autoplay = true; video.playsInline = true; video.setAttribute('playsinline', ''); video.setAttribute('aria-label', '相机预览');
      root.append(style, video); surfaces.set(this, { video, detached: undefined });
    }
    disconnectedCallback() { surfaces.get(this)?.detached?.(); }
  });
}
function findSurface(root, viewId) {
  if (!root?.querySelectorAll) return undefined;
  for (const node of root.querySelectorAll('mizar-camera')) if (node.getAttribute('camera-token') === viewId && node.isConnected && surfaces.has(node)) return node;
  for (const node of root.querySelectorAll('*')) { const found = node.shadowRoot && findSurface(node.shadowRoot, viewId); if (found) return found; }
  return undefined;
}

/** Uses the same document gate and owned-file ledger as modal capture/scanning/pickers. */
export function createWebCameraRuntime(browser, resources, options = {}) {
  const doc = browser?.document; let disposed = false; const sessions = new Map();
  const supported = !!doc && !!browser?.customElements?.get('mizar-camera') && !!browser?.navigator?.mediaDevices?.getUserMedia && browser.isSecureContext !== false;
  const pending = (session, state, failure) => {
    session.state = state;
    try { session.element.dispatchEvent(new browser.CustomEvent('camerastate', { bubbles: true, composed: true, detail: { state, sessionId: session.id, ...(failure ? { error: { code: failure.code, message: failure.message } } : {}) } })); } catch { /* A detached render target must not defeat cleanup. */ }
  };
  const active = () => { if (disposed) throw error('CANCELLED', 'Camera runtime was disposed'); };
  const identity = payload => { if (!payload || !validToken(payload.viewId) || !validToken(payload.sessionId)) throw error('INVALID_ARGUMENT', 'Invalid camera view/session identity'); return payload; };
  const duration = payload => { if (!Number.isInteger(payload.timeout) || payload.timeout < 1 || payload.timeout > 600000) throw error('INVALID_ARGUMENT', 'Invalid camera timeout'); return payload.timeout; };
  const validate = (action, payload) => {
    const extra = { switchCameraPreview: ['devicePosition'], setCameraZoom: ['zoom'], setCameraFlash: ['mode'], focusCamera: ['x', 'y'], startCameraRecording: ['maxDuration'], sampleCameraFrame: ['maxWidth', 'maxHeight', 'quality'] };
    const keys = action === 'startCameraPreview' ? ['viewId', 'sessionId', 'devicePosition', 'timeout'] : action === 'stopCameraPreview' ? ['viewId', 'sessionId'] : ['viewId', 'sessionId', 'requestId', 'timeout', ...(extra[action] ?? []), ...(action === 'takeCameraPhoto' ? ['maxWidth', 'maxHeight', 'quality'] : [])];
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Object.keys(payload).some(key => !keys.includes(key)) || !validToken(payload.viewId) || action !== 'getCameraControls' && !validToken(payload.sessionId) || action === 'getCameraControls' && payload.sessionId !== undefined && !validToken(payload.sessionId)) throw error('INVALID_ARGUMENT', 'Invalid camera payload');
    if (!['startCameraPreview', 'stopCameraPreview'].includes(action) && !validToken(payload.requestId)) throw error('INVALID_ARGUMENT', 'Invalid camera request identity');
    if (action !== 'stopCameraPreview') duration(payload);
    if (['startCameraPreview', 'switchCameraPreview'].includes(action) && !['front', 'back'].includes(payload.devicePosition) || action === 'setCameraZoom' && (!Number.isFinite(payload.zoom) || payload.zoom <= 0 || payload.zoom > 1000) || action === 'setCameraFlash' && !['off', 'on', 'auto', 'torch'].includes(payload.mode) || action === 'focusCamera' && ![payload.x, payload.y].every(value => Number.isFinite(value) && value >= 0 && value <= 1) || action === 'startCameraRecording' && (!Number.isInteger(payload.maxDuration) || payload.maxDuration < 3 || payload.maxDuration > 60)) throw error('INVALID_ARGUMENT', 'Invalid camera control arguments');
  };
  const controlWork = async (session, work) => { session.controlsPending = (session.controlsPending ?? 0) + 1; try { const result = await work(); if (session.closing || disposed) throw error('CANCELLED', 'Camera control cancelled'); return result; } finally { session.controlsPending--; finishClose(session); } };
  function finishClose(session) {
    if (session.closedSettled || !session.closing || session.permissionPending || session.encodingPending || session.audioPermissionPending || session.recordingPending || session.metadataPending || session.controlsPending) return;
    session.closedSettled = true;
    if (session.reservation) { resources.unreserve(session.reservation); session.reservation = undefined; }
    if (webCaptureSessions.get(browser) === session) webCaptureSessions.delete(browser);
    if (sessions.get(session.viewId) === session) sessions.delete(session.viewId);
    if (session.surface.detached === session.detached) session.surface.detached = undefined;
    for (const remove of session.removals.splice(0)) remove();
    pending(session, 'idle'); session.closedResolve({ stopped: true });
  }
  function close(session, failure = error('CANCELLED', 'Camera session was stopped')) {
    if (!session.closing) {
      session.closing = true; pending(session, 'stopping'); clearTimeout(session.startTimer);
      session.startReject(failure); session.photoCancel?.(failure);
      session.recording?.cancel(); session.recordReject?.(failure); session.metadataAbort?.();
      if (session.recordFile && !session.recordClaimed) resources.release(session.recordFile.id);
      for (const track of session.stream?.getTracks?.() ?? []) { try { track.stop(); } catch { /* Stop all remaining tracks. */ } }
      session.stream = undefined; session.surface.video.srcObject = null; session.surface.video.pause?.();
    }
    finishClose(session); return session.closed;
  }
  const readSession = payload => {
    identity(payload); const session = sessions.get(payload.viewId);
    if (!session || session.id !== payload.sessionId || session.closing) throw error('CANCELLED', 'Camera session is no longer active');
    return session;
  };
  const liveTrack = session => session.stream?.getVideoTracks?.().find(track => track.readyState !== 'ended');
  const controls = session => {
    const track = session && liveTrack(session), cap = track?.getCapabilities?.() || {}, settings = track?.getSettings?.() || {};
    const supportedConstraints = browser.navigator?.mediaDevices?.getSupportedConstraints?.() || {};
    const range = cap.zoom && Number.isFinite(cap.zoom.min) && Number.isFinite(cap.zoom.max) && Number.isFinite(settings.zoom) ? { min: cap.zoom.min, max: cap.zoom.max, value: settings.zoom, ...(Number.isFinite(cap.zoom.step) ? { step: cap.zoom.step } : {}) } : null;
    return { devicePosition: settings.facingMode === 'user' ? 'front' : settings.facingMode === 'environment' ? 'back' : null, zoom: range, flashModes: cap.torch === true && supportedConstraints.torch === true ? ['off', 'torch'] : [], focus: supportedConstraints.pointsOfInterest === true && supportedConstraints.focusMode === true && Array.isArray(cap.focusMode) && cap.focusMode.includes('single-shot'), recording: !!webVideoMime(browser), frames: supported, faceDetection: options.faceAvailable?.() === true };
  };
  const waitFrame = async session => {
    await session.surface.video.play();
    while (!session.closing && (!session.surface.video.videoWidth || !session.surface.video.videoHeight || session.surface.video.readyState < 2)) await new Promise(yes => setTimeout(yes, 30));
    if (session.closing || disposed) throw error('CANCELLED', 'Camera session ended');
  };
  const listenTracks = (session, stream) => {
    for (const track of stream.getVideoTracks()) { const ended = () => { if (session.stream === stream) void close(session); }; track.addEventListener('ended', ended); session.removals.push(() => track.removeEventListener('ended', ended)); }
  };
  async function videoMetadata(session, file) {
    const lease = resources.acquire(file.id), video = doc.createElement('video'); session.metadataPending = true;
    try {
      const data = await new Promise((resolve, reject) => {
        let settled = false;
        const ended = (failure) => { if (settled) return; settled = true; failure ? reject(failure) : resolve({ width: video.videoWidth, height: video.videoHeight, ...(Number.isFinite(video.duration) && video.duration > 0 ? { duration: video.duration } : {}) }); };
        video.onloadedmetadata = () => ended(); video.onerror = () => ended(error('MEDIA_ERROR', 'Recorded video metadata could not be decoded'));
        video.onabort = () => ended(error('CANCELLED', 'Recorded video metadata decoding stopped'));
        // HTML load() queues abort only for NETWORK_LOADING/IDLE. Cancellation
        // before resource-selection reaches that state instead queues emptied.
        // That real reset event is also a decoder teardown acknowledgement.
        video.onemptied = () => { if (session.closing || disposed) ended(error('CANCELLED', 'Recorded metadata resource was emptied')); };
        session.metadataAbort = () => { video.removeAttribute?.('src'); video.load?.(); };
        video.preload = 'metadata'; video.src = file.path; video.load?.();
      });
      if (session.closing || disposed) throw error('CANCELLED', 'Recording was cancelled');
      if (!Number.isInteger(data.width) || !Number.isInteger(data.height) || data.width < 1 || data.height < 1 || data.width > 8192 || data.height > 8192 || data.width > 24000000 / data.height || data.duration !== undefined && data.duration > session.recordDuration + 1) throw error('MEDIA_ERROR', 'Actual recording metadata exceeds the media budget');
      return { ...file, ...data };
    } finally { session.metadataAbort = undefined; video.onloadedmetadata = video.onerror = video.onabort = video.onemptied = null; video.pause?.(); video.removeAttribute?.('src'); video.load?.(); lease.release(); session.metadataPending = false; finishClose(session); }
  }
  const runtime = {
    supported,
    async start(payload) {
      validate('startCameraPreview', payload); active(); identity(payload); const timeout = duration(payload);
      if (!supported) throw error('UNSUPPORTED', 'Embedded camera requires a secure browser with media APIs');
      if (payload.devicePosition !== 'front' && payload.devicePosition !== 'back') throw error('INVALID_ARGUMENT', 'Invalid devicePosition');
      if (doc.hidden) throw error('CANCELLED', 'Camera preview requires a visible page');
      if (webCaptureSessions.has(browser) || sessions.has(payload.viewId)) throw error('RESOURCE_EXHAUSTED', 'Another picker, scanner or camera still owns the device');
      const element = findSurface(options.getCameraRoot?.() ?? doc, payload.viewId);
      if (!element) throw error('INVALID_ARGUMENT', 'Camera view is not mounted in this runtime');
      const surface = surfaces.get(element); let resolve, reject, closedResolve;
      const started = new Promise((yes, no) => { resolve = yes; reject = no; });
      const closed = new Promise(yes => { closedResolve = yes; });
      const session = { viewId: payload.viewId, id: payload.sessionId, position: payload.devicePosition, element, surface, startReject: reject, closed, closedResolve, closing: false, closedSettled: false, permissionPending: true, encodingPending: false, audioPermissionPending: false, recordingPending: false, metadataPending: false, removals: [], state: 'starting' };
      session.detached = () => void close(session);
      sessions.set(payload.viewId, session); webCaptureSessions.set(browser, session); surface.detached = session.detached;
      const visibility = () => { if (doc.hidden) void close(session); };
      const pagehide = () => void close(session);
      doc.addEventListener('visibilitychange', visibility); browser.addEventListener('pagehide', pagehide);
      session.removals.push(() => doc.removeEventListener('visibilitychange', visibility), () => browser.removeEventListener('pagehide', pagehide));
      pending(session, 'starting'); session.startTimer = setTimeout(() => void close(session, error('TIMEOUT', 'Camera preview timed out')), timeout);
      void (async () => {
        try {
          try {
            const stream = await browser.navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: payload.devicePosition === 'front' ? 'user' : 'environment' }, width: { ideal: 1280, max: 1920 }, height: { ideal: 720, max: 1080 } } });
            if (session.closing || disposed) { for (const track of stream.getTracks()) track.stop(); return; }
            session.stream = stream; surface.video.srcObject = stream;
            listenTracks(session, stream);
          } finally { session.permissionPending = false; finishClose(session); }
          if (session.closing || disposed) return;
          await surface.video.play();
          while (!session.closing && (!surface.video.videoWidth || !surface.video.videoHeight || surface.video.readyState < 2)) await new Promise(yes => setTimeout(yes, 30));
          if (session.closing || disposed) return;
          clearTimeout(session.startTimer); pending(session, 'previewing'); resolve({ started: true });
        } catch (failure) { void close(session, normalize(failure)); }
        finally { finishClose(session); }
      })();
      return started;
    },
    async stop(payload) {
      validate('stopCameraPreview', payload); identity(payload); const session = sessions.get(payload.viewId);
      if (!session || session.id !== payload.sessionId) return { stopped: true }; // An old stop must never close a newer generation.
      return close(session);
    },
    async takePhoto(payload) {
      validate('takeCameraPhoto', payload); active(); const session = readSession(payload); const timeout = duration(payload);
      if (!validToken(payload.requestId)) throw error('INVALID_ARGUMENT', 'Invalid camera photo identity');
      if (session.state !== 'previewing' || session.encodingPending) throw error('RESOURCE_EXHAUSTED', 'Camera preview is not ready or is encoding another photo');
      const video = session.surface.video; let width = video.videoWidth, height = video.videoHeight;
      if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || width > 8192 || height > 8192 || width > 24000000 / height) throw error('RESOURCE_EXHAUSTED', 'Camera frame exceeds the pixel budget');
      if (payload.maxWidth !== undefined || payload.maxHeight !== undefined) {
        if (!Number.isInteger(payload.maxWidth) || !Number.isInteger(payload.maxHeight) || payload.maxWidth < 16 || payload.maxHeight < 16 || payload.maxWidth > 1024 || payload.maxHeight > 1024 || !Number.isInteger(payload.quality) || payload.quality < 1 || payload.quality > 100) throw error('INVALID_ARGUMENT', 'Invalid frame sampling limits');
        const scale = Math.min(1, payload.maxWidth / width, payload.maxHeight / height); width = Math.max(1, Math.floor(width * scale)); height = Math.max(1, Math.floor(height * scale));
      }
      const canvas = doc.createElement('canvas'); canvas.width = width; canvas.height = height;
      const context = canvas.getContext('2d'); if (!context || typeof canvas.toBlob !== 'function') throw error('UNSUPPORTED', 'Browser JPEG encoder is unavailable');
      const reservation = resources.reserve(50 * 1024 * 1024); session.reservation = reservation;
      try { context.drawImage(video, 0, 0, width, height); } catch (failure) { resources.unreserve(reservation); session.reservation = undefined; canvas.width = canvas.height = 0; throw normalize(failure); }
      session.encodingPending = true; pending(session, 'capturing');
      return new Promise((resolve, reject) => {
        let settled = false, completedOnce = false;
        const cancel = failure => { if (settled) return; settled = true; clearTimeout(timer); reject(failure); };
        session.photoCancel = cancel;
        const timer = setTimeout(() => { cancel(error('TIMEOUT', 'Camera photo encoding timed out')); void close(session); }, timeout);
        const completed = () => { if (completedOnce) return; completedOnce = true; clearTimeout(timer); session.photoCancel = undefined; session.encodingPending = false; if (session.reservation === reservation) { resources.unreserve(reservation); session.reservation = undefined; } canvas.width = canvas.height = 0; finishClose(session); };
        try {
          canvas.toBlob(blob => {
            try {
              if (session.closing || disposed || settled) return;
              if (!blob || blob.type !== 'image/jpeg' || blob.size <= 0) throw error('MEDIA_ERROR', 'Browser returned an invalid JPEG');
              if (blob.size > (payload.maxWidth === undefined ? 50 : 4) * 1024 * 1024) throw error('RESOURCE_EXHAUSTED', 'Camera JPEG exceeds its media budget');
              const file = resources.register(blob, reservation); session.reservation = undefined;
              settled = true; pending(session, 'previewing'); resolve({ file: { ...file, type: 'image', mimeType: 'image/jpeg', name: 'capture.jpg', width, height } });
            } catch (failure) { cancel(normalize(failure)); void close(session); }
            finally { completed(); }
          }, 'image/jpeg', payload.quality === undefined ? .9 : payload.quality / 100);
        } catch (failure) { cancel(normalize(failure)); void close(session); completed(); }
      });
    },
    async invoke(action, payload) {
      validate(action, payload); active();
      if (action === 'getCameraControls') { if (!payload || !validToken(payload.viewId)) throw error('INVALID_ARGUMENT', 'Invalid camera view identity'); const session = sessions.get(payload.viewId); return controls(session?.id === payload.sessionId ? session : undefined); }
      identity(payload);
      const session = readSession(payload); duration(payload);
      if (action === 'sampleCameraFrame') return runtime.takePhoto(payload);
      if (action === 'stopCameraRecording') {
        if (!session.recordResult) throw error('INVALID_ARGUMENT', 'No recording is active');
        session.recording?.stop(); const file = await session.recordResult;
        if (session.recordingSettled) await session.recordingSettled;
        if (session.closing || disposed) { resources.release(file.id); throw error('CANCELLED', 'Recording cancelled'); }
        session.recordClaimed = true; session.recording = undefined; session.recordResult = undefined; session.recordFile = undefined; return { file };
      }
      if (session.encodingPending || session.recordingPending && !['setCameraZoom', 'setCameraFlash', 'focusCamera'].includes(action) || session.metadataPending || session.audioPermissionPending || session.permissionPending || session.controlsPending) throw error('RESOURCE_EXHAUSTED', 'Camera is processing another operation');
      const track = liveTrack(session); if (!track) throw error('CANCELLED', 'Camera has no live video track');
      if (action === 'switchCameraPreview') {
        if (!['front', 'back'].includes(payload.devicePosition)) throw error('INVALID_ARGUMENT', 'Invalid camera position');
        session.permissionPending = true; pending(session, 'starting');
        for (const old of session.stream.getTracks()) old.stop(); session.stream = undefined; session.surface.video.srcObject = null;
        try { const stream = await browser.navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: payload.devicePosition === 'front' ? 'user' : 'environment' }, width: { ideal: 1280, max: 1920 }, height: { ideal: 720, max: 1080 } } });
          if (session.closing || disposed) { for (const item of stream.getTracks()) item.stop(); throw error('CANCELLED', 'Camera switch was cancelled'); }
          session.stream = stream; session.surface.video.srcObject = stream; listenTracks(session, stream); await waitFrame(session); session.position = payload.devicePosition; pending(session, 'previewing'); return { applied: true };
        } catch (failure) { void close(session, normalize(failure)); throw normalize(failure); }
        finally { session.permissionPending = false; finishClose(session); }
      }
      const capability = controls(session);
      if (action === 'setCameraZoom') return controlWork(session, async () => {
        const range = capability.zoom; if (!range || typeof track.applyConstraints !== 'function') throw error('UNSUPPORTED', 'This camera has no real zoom control');
        if (!Number.isFinite(payload.zoom) || payload.zoom < range.min || payload.zoom > range.max) throw error('INVALID_ARGUMENT', 'Zoom is outside the actual camera range');
        await track.applyConstraints({ advanced: [{ zoom: payload.zoom }] }); const actual = track.getSettings?.().zoom;
        if (!Number.isFinite(actual) || actual < range.min || actual > range.max) throw error('MEDIA_ERROR', 'Camera did not report actual zoom'); return { zoom: actual };
      });
      if (action === 'setCameraFlash') return controlWork(session, async () => { if (!capability.flashModes.includes(payload.mode)) throw error('UNSUPPORTED', 'This browser camera cannot apply the requested flash'); await track.applyConstraints({ advanced: [{ torch: payload.mode === 'torch' }] }); if (track.getSettings?.().torch !== (payload.mode === 'torch')) throw error('MEDIA_ERROR', 'Camera did not report actual torch'); return { applied: true }; });
      if (action === 'focusCamera') return controlWork(session, async () => { if (!capability.focus) throw error('UNSUPPORTED', 'This browser has no explicit focus-point control'); if (![payload.x, payload.y].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) throw error('INVALID_ARGUMENT', 'Invalid focus point'); await track.applyConstraints({ advanced: [{ focusMode: 'single-shot', pointsOfInterest: [{ x: payload.x, y: payload.y }] }] }); const actual = track.getSettings?.().pointsOfInterest?.[0]; if (!actual || Math.abs(actual.x - payload.x) > .001 || Math.abs(actual.y - payload.y) > .001) throw error('UNSUPPORTED', 'Browser did not apply the focus point'); return { applied: true }; });
      if (action === 'startCameraRecording') {
        if (!webVideoMime(browser)) throw error('UNSUPPORTED', 'This browser has no supported real video encoder');
        if (!Number.isInteger(payload.maxDuration) || payload.maxDuration < 3 || payload.maxDuration > 60) throw error('INVALID_ARGUMENT', 'Invalid recording duration');
        session.audioPermissionPending = true; let audio;
        try { audio = await browser.navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          if (session.closing || disposed) { for (const item of audio.getTracks()) item.stop(); throw error('CANCELLED', 'Recording permission was cancelled'); }
          if (!audio.getAudioTracks().some(item => item.readyState !== 'ended')) throw error('MEDIA_ERROR', 'Recording requires a live microphone track');
          for (const item of audio.getAudioTracks()) { session.stream.addTrack(item); const ended = () => { if (!session.closing && session.recordingPending) { const failure = error('MEDIA_ERROR', 'Microphone track ended during recording'); session.recordReject?.(failure); void close(session, failure); } }; item.addEventListener('ended', ended); session.removals.push(() => item.removeEventListener('ended', ended)); }
        } catch (failure) { for (const item of audio?.getTracks?.() ?? []) item.stop(); throw normalize(failure); }
        finally { session.audioPermissionPending = false; finishClose(session); }
        session.recordDuration = payload.maxDuration; session.recordClaimed = false;
        let readyResolve, readyReject, resultResolve, resultReject;
        const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
        let encoderSettled;
        session.recordingSettled = new Promise(resolve => { encoderSettled = resolve; });
        session.recordResult = new Promise((resolve, reject) => { resultResolve = resolve; resultReject = reject; }); session.recordResult.catch(() => {});
        session.recordReject = failure => { readyReject(failure); resultReject(failure); };
        try {
          session.reservation = resources.reserve(50 * 1024 * 1024);
          session.recording = createWebVideoRecorder(browser, session.stream, { maxDuration: payload.maxDuration, active: () => !disposed && !session.closing,
          register: blob => { const file = resources.register(blob, session.reservation); session.reservation = undefined; return file; },
          onStart: () => { pending(session, 'recording'); readyResolve({ started: true }); },
          onResult: async value => { const file = value.files[0]; try { const actual = await videoMetadata(session, file); session.recordFile = actual; resultResolve(actual); pending(session, 'previewing'); } catch (failure) { resources.release(file.id); session.recordReject(normalize(failure)); } },
          onError: failure => { session.recordReject(failure); pending(session, 'error', failure); void close(session, failure); },
          onPending: value => { session.recordingPending = value; if (!value) { for (const item of audio.getTracks()) { item.stop(); session.stream?.removeTrack?.(item); } encoderSettled(); finishClose(session); } },
          });
          session.recording.start();
        } catch (failure) {
          session.recordReject(normalize(failure)); session.recording?.cancel();
          for (const item of audio.getTracks()) { item.stop(); session.stream?.removeTrack?.(item); }
          if (!session.recordingPending && session.reservation) { resources.unreserve(session.reservation); session.reservation = undefined; }
          if (!session.recordingPending) encoderSettled();
          throw normalize(failure);
        }
        return ready;
      }
      throw error('UNSUPPORTED', 'Unknown camera control');
    },
    dispose() { if (disposed) return; disposed = true; for (const session of sessions.values()) void close(session); },
  };
  return runtime;
}
