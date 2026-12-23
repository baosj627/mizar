// DOM-only MediaRecorder backend. Uses the existing capture owner/file registry,
// not a second camera or upload pipeline. Final blobs are accepted only on stop.
export const VIDEO_CAPTURE_BYTES = 50 * 1024 * 1024;
const MAX_CHUNKS = 512;
const failure = (code, message) => Object.assign(new Error(message), { code });
export function webVideoMime(browser) {
  const Recorder = browser?.MediaRecorder;
  if (typeof Recorder !== 'function' || typeof Recorder.isTypeSupported !== 'function') return undefined;
  for (const mime of ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm;codecs=vp8,opus', 'video/mp4', 'video/webm']) {
    try { if (Recorder.isTypeSupported(mime)) return mime; } catch { /* Unsupported MIME probes do not request permission. */ }
  }
  return undefined;
}
export function createWebVideoRecorder(browser, stream, options) {
  const mime = webVideoMime(browser), BlobType = browser?.Blob ?? globalThis.Blob;
  if (!mime || typeof BlobType !== 'function') throw failure('UNSUPPORTED', 'This browser cannot record MP4 or WebM video');
  if (!stream?.getVideoTracks?.().some(track => track.readyState !== 'ended') || !stream?.getAudioTracks?.().some(track => track.readyState !== 'ended')) throw failure('MEDIA_ERROR', 'Video capture requires live camera and microphone tracks');
  if (!Number.isInteger(options.maxDuration) || options.maxDuration < 3 || options.maxDuration > 60) throw failure('INVALID_ARGUMENT', 'Invalid recording duration');
  const maximum = options.maxVideoBytes ?? VIDEO_CAPTURE_BYTES;
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > 100 * 1024 * 1024) throw failure('INVALID_ARGUMENT', 'Invalid video byte budget');
  const now = () => browser.performance?.now?.() ?? Date.now();
  let beganAt, stoppedAt;
  const recorder = new browser.MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2500000, audioBitsPerSecond: 128000 });
  let chunks = [], bytes = 0, timer, started = false, cancelled = false, stopping = false, ended = false;
  const clear = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; };
  const error = value => {
    const code = value?.code && typeof value.code === 'string' ? value.code : value?.name === 'SecurityError' || value?.name === 'NotAllowedError' ? 'PERMISSION_DENIED' : 'MEDIA_ERROR';
    return failure(code, code === 'RESOURCE_EXHAUSTED' ? 'Camera video exceeds the capture budget' : 'Video recording failed');
  };
  const stop = () => {
    if (!started || ended || stopping) return; stopping = true; clear();
    // A stopped state does not imply the final data/stop events have arrived.
    // Keep the capture lease until the actual onstop callback.
    if (recorder.state !== 'inactive') {
      stoppedAt ??= now();
      try { recorder.stop(); } catch (value) { cancelled = true; chunks = []; options.onError(error(value)); }
    }
  };
  const cancel = () => { if (ended) return; cancelled = true; chunks = []; clear(); stop(); };
  recorder.ondataavailable = event => {
    if (ended || cancelled || !options.active()) return;
    const blob = event?.data;
    if (!(blob instanceof BlobType) || !Number.isSafeInteger(blob.size) || blob.size < 0) { options.onError(failure('MEDIA_ERROR', 'Recorder returned invalid data')); cancel(); return; }
    if (blob.size === 0) return;
    if (blob.size > maximum - bytes || chunks.length >= MAX_CHUNKS) { options.onError(failure('RESOURCE_EXHAUSTED', 'Camera video exceeds its byte or chunk limit')); cancel(); return; }
    bytes += blob.size; chunks.push(blob);
  };
  recorder.onerror = event => { if (!ended && !cancelled && options.active()) options.onError(error(event?.error)); cancel(); };
  recorder.onstart = () => { beganAt = now(); if (!ended && !cancelled && options.active()) options.onStart?.(); };
  recorder.onstop = async () => {
    if (ended) return; ended = true; clear();
    try {
      if (cancelled || !options.active()) return;
      const actualMime = String(recorder.mimeType || mime), kind = actualMime.split(';')[0].trim().toLowerCase();
      if (!['video/mp4', 'video/webm'].includes(kind) || bytes <= 0) throw failure('MEDIA_ERROR', 'Recorder returned empty or unsupported video');
      const blob = new BlobType(chunks, { type: actualMime });
      if (blob.size !== bytes || blob.size > maximum) throw failure('RESOURCE_EXHAUSTED', 'Final video exceeds its byte budget');
      const duration = ((stoppedAt ?? now()) - beganAt) / 1000;
      if (options.maxVideoBytes !== undefined && !(duration > 0 && Number.isFinite(duration))) throw failure('MEDIA_ERROR','录像时长不可用');
      const file = options.register(blob);
      const result = options.onResult({ files: [{ ...file, ...(options.maxVideoBytes === undefined ? {} : {duration}), type: 'video', name: kind === 'video/mp4' ? 'capture.mp4' : 'capture.webm' }] });
      if (result && typeof result.then === 'function') await result;
    } catch (value) { if (options.active()) options.onError(error(value)); }
    finally {
      chunks = []; recorder.ondataavailable = null; recorder.onerror = null; recorder.onstop = null; recorder.onstart = null;
      options.onPending(false);
    }
  };
  return {
    start() {
      if (started || ended || cancelled || !options.active()) throw failure('CANCELLED', 'Recording is no longer active');
      started = true; options.onPending(true);
      try { recorder.start(250); timer = setTimeout(stop, options.maxDuration * 1000); }
      catch (value) {
        // A synchronous failed start never created a recording. If a broken UA
        // became active anyway, retain the lease until its real stop event.
        if (recorder.state === 'inactive') { ended = true; options.onPending(false); }
        else cancel();
        throw error(value);
      }
    }, stop, cancel,
  };
}
