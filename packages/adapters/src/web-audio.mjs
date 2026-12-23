const failure = (code, message = 'Browser audio operation did not complete') => Object.assign(new Error(message), { code });
const microphoneOwners = new WeakMap();
const MAX_BYTES = 16 * 1024 * 1024;
const supportedMime = browser => ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(value => browser?.MediaRecorder?.isTypeSupported?.(value));

/** DOM-owned audio shares the existing Blob registry. No fetch or arbitrary src URL. */
export function createWebAudioRuntime(browser, resources, publish = () => {}) {
  let disposed = false;
  const sessions = new Map(), doc = browser?.document;
  const observable = typeof doc?.addEventListener === 'function' && typeof doc?.removeEventListener === 'function';
  const available = observable && typeof browser?.Audio === 'function';
  const snapshots = s => ({ state: s.state, currentTime: Math.max(0, Number.isFinite(s.audio?.currentTime) ? s.audio.currentTime : 0), duration: Math.max(0, Number.isFinite(s.audio?.duration) ? s.audio.duration : s.file?.duration ?? 0), volume: s.volume, loop: s.loop });
  const emit = (s, type, errorCode) => { if (!disposed && !s.closing && sessions.get(s.id) === s) publish({ ...snapshots(s), contextId: s.id, sequence: ++s.sequence, type, ...(errorCode ? { errorCode } : {}) }); };
  const foreground = () => doc?.visibilityState !== 'hidden';
  const check = s => { if (disposed || s.closing || sessions.get(s.id) !== s) throw failure('CANCELLED'); };
  const state = s => ({ snapshot: snapshots(s) });
  const keys = (input, allowed) => { if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== allowed.length || Object.keys(input).some(key => !allowed.includes(key))) throw failure('INVALID_ARGUMENT'); };
  function releasePlayer(s) {
    if (s.audio) { s.audio.pause(); s.audio.removeAttribute('src'); s.audio.load(); s.audio = undefined; }
    for (const off of s.off.splice(0)) off();
    if (s.url) { browser.URL.revokeObjectURL(s.url); s.url = undefined; }
    s.source?.release(); s.source = undefined;
  }
  const stopTracks = s => { for (const track of s.stream?.getTracks?.() ?? []) track.stop(); s.stream = undefined; };
  async function close(s) {
    if (s.closed) return s.closed;
    s.closing = true;
    s.closed = Promise.resolve(s.work).catch(() => {}).then(async () => {
      releasePlayer(s); if (s.record) await finish(s, false); stopTracks(s);
      if (s.file && !s.claimed) { resources.release(s.file.id); s.file = undefined; }
      if (s.reservation) resources.unreserve(s.reservation); s.reservation = undefined;
      if (microphoneOwners.get(browser) === s) microphoneOwners.delete(browser);
      sessions.delete(s.id); s.state = 'closed'; return { closed: true };
    }).catch(error => { s.closed = undefined; throw error; }); return s.closed;
  }
  function finish(s, keep) {
    if (!s.record) return s.finished ?? Promise.resolve();
    s.keep = keep && !s.closing && !disposed;
    if (s.record.state !== 'inactive') s.record.stop();
    return s.finished;
  }
  async function player(s, input) {
    const action = input.action;
    if (action === 'load') {
      keys(input, ['contextId', 'action', 'fileId', 'volume', 'loop']); if (typeof input.fileId !== 'string' || !input.fileId || !Number.isFinite(input.volume) || input.volume < 0 || input.volume > 1 || typeof input.loop !== 'boolean') throw failure('INVALID_ARGUMENT');
      releasePlayer(s); s.source = resources.acquire(input.fileId); s.url = browser.URL.createObjectURL(s.source.file); s.audio = new browser.Audio(); const element = s.audio;
      s.volume = input.volume; s.loop = input.loop; element.volume = s.volume; element.loop = s.loop; element.preload = 'metadata';
      const listen = (name, fn) => { element.addEventListener(name, fn); s.off.push(() => element.removeEventListener(name, fn)); };
      listen('ended', () => { s.state = 'ended'; emit(s, 'ended'); }); listen('timeupdate', () => emit(s, 'timeupdate')); listen('error', () => { s.state = 'error'; emit(s, 'error', 'MEDIA_ERROR'); });
      await new Promise((resolve, reject) => {
        let settled = false; const done = error => { if (settled) return; settled = true; clearTimeout(timer); element.removeEventListener('loadedmetadata', loaded); element.removeEventListener('error', broken); error ? reject(error) : resolve(); };
        const loaded = () => !Number.isFinite(element.duration) || element.duration <= 0 || element.duration > 86400 ? done(failure('MEDIA_ERROR')) : done(), broken = () => done(failure('MEDIA_ERROR'));
        const timer = setTimeout(() => done(failure('TIMEOUT')), 30000); element.addEventListener('loadedmetadata', loaded); element.addEventListener('error', broken); element.src = s.url; element.load();
      }); check(s); s.state = 'ready';
    } else {
      const element = s.audio; if (!element) throw failure('INVALID_ARGUMENT');
      if (action === 'volume') { keys(input, ['contextId', 'action', 'volume']); if (!Number.isFinite(input.volume) || input.volume < 0 || input.volume > 1) throw failure('INVALID_ARGUMENT'); s.volume = input.volume; element.volume = s.volume; }
      else if (action === 'seek' || action === 'stop') {
        keys(input, action === 'seek' ? ['contextId', 'action', 'seconds'] : ['contextId', 'action']); const seconds = action === 'seek' ? input.seconds : 0; if (!Number.isFinite(seconds) || seconds < 0 || seconds > element.duration) throw failure('INVALID_ARGUMENT');
        if (action === 'stop') { element.pause(); s.state = 'stopped'; }
        if (Math.abs(element.currentTime - seconds) > .001) await new Promise((resolve, reject) => {
          let settled = false; const done = error => { if (settled) return; settled = true; clearTimeout(timer); element.removeEventListener('seeked', ready); element.removeEventListener('error', broken); error ? reject(error) : resolve(); };
          const ready = () => done(), broken = () => done(failure('MEDIA_ERROR')), timer = setTimeout(() => done(failure('TIMEOUT')), 10000); element.addEventListener('seeked', ready); element.addEventListener('error', broken); element.currentTime = seconds;
        });
      } else {
        keys(input, ['contextId', 'action']);
        if (action === 'play') { if (!foreground()) throw failure('CANCELLED'); try { await element.play(); } catch (error) { throw failure(error?.name === 'NotAllowedError' ? 'PERMISSION_DENIED' : 'MEDIA_ERROR'); } s.state = 'playing'; }
        else if (action === 'pause') { element.pause(); s.state = 'paused'; }
        else throw failure('UNSUPPORTED');
      }
    }
    check(s); emit(s, 'statechange'); return state(s);
  }
  async function recorder(s, input) {
    if (input.action === 'recordStart') {
      keys(input, ['contextId', 'action', 'maxDuration']); if (!Number.isInteger(input.maxDuration) || input.maxDuration < 1 || input.maxDuration > 300) throw failure('INVALID_ARGUMENT');
      const mime = supportedMime(browser); if (!mime || !browser?.navigator?.mediaDevices?.getUserMedia || browser.isSecureContext === false) throw failure('UNSUPPORTED');
      if (microphoneOwners.has(browser) || s.file || s.record) throw failure('RESOURCE_EXHAUSTED'); if (!foreground()) throw failure('CANCELLED');
      s.reservation = resources.reserve(MAX_BYTES); microphoneOwners.set(browser, s); s.limit = input.maxDuration;
      try { s.stream = await browser.navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false }); check(s); if (!foreground()) throw failure('CANCELLED'); }
      catch (error) { stopTracks(s); if (s.reservation) resources.unreserve(s.reservation); s.reservation = undefined; if (microphoneOwners.get(browser) === s) microphoneOwners.delete(browser); throw error?.code ? error : failure(error?.name === 'NotAllowedError' ? 'PERMISSION_DENIED' : 'MEDIA_ERROR'); }
      const chunks = []; let size = 0, failureCode;
      try { s.record = new browser.MediaRecorder(s.stream, { mimeType: mime, audioBitsPerSecond: 64000 }); }
      catch { stopTracks(s); resources.unreserve(s.reservation); s.reservation = undefined; if (microphoneOwners.get(browser) === s) microphoneOwners.delete(browser); throw failure('MEDIA_ERROR'); }
      const record = s.record; s.keep = true;
      s.finished = new Promise((resolve, reject) => {
        record.addEventListener('dataavailable', event => { if (!event.data?.size) return; size += event.data.size; if (size > MAX_BYTES || chunks.length >= 1200) { failureCode = 'RESOURCE_EXHAUSTED'; s.keep = false; if (record.state !== 'inactive') record.stop(); } else chunks.push(event.data); });
        record.addEventListener('error', () => { failureCode = 'MEDIA_ERROR'; s.keep = false; if (record.state !== 'inactive') record.stop(); });
        record.addEventListener('stop', () => {
          clearTimeout(s.timer); stopTracks(s); s.record = undefined; const reservation = s.reservation; s.reservation = undefined;
          try { if (failureCode) throw failure(failureCode); if (s.keep && !disposed && !s.closing) { if (!size) throw failure('MEDIA_ERROR'); const blob = new browser.Blob(chunks, { type: record.mimeType || mime }); const file = resources.register(blob, reservation); s.file = { ...file, mimeType: blob.type.split(';')[0], name: blob.type.startsWith('audio/mp4') ? 'recording.m4a' : blob.type.startsWith('audio/ogg') ? 'recording.ogg' : 'recording.webm' }; } else if (reservation) resources.unreserve(reservation); s.state = 'stopped'; emit(s, 'ended'); resolve(); }
          catch (error) { if (reservation) resources.unreserve(reservation); s.state = 'error'; emit(s, 'error', error.code ?? 'MEDIA_ERROR'); reject(error); }
          finally { chunks.length = 0; if (microphoneOwners.get(browser) === s) microphoneOwners.delete(browser); }
        }, { once: true });
      }); s.finished.catch(() => {});
      try { record.start(250); s.state = 'recording'; s.timer = setTimeout(() => { void finish(s, true).catch(() => {}); }, s.limit * 1000); }
      catch (error) { s.record = undefined; stopTracks(s); if (s.reservation) resources.unreserve(s.reservation); s.reservation = undefined; if (microphoneOwners.get(browser) === s) microphoneOwners.delete(browser); throw failure('MEDIA_ERROR'); }
    } else {
      keys(input, ['contextId', 'action']);
      if (input.action === 'recordCancel') { await finish(s, false); return { cancelled: true }; }
      if (input.action === 'recordStop') { if (!s.record && !s.file) throw failure('INVALID_ARGUMENT'); await finish(s, true); check(s); if (!s.file) throw failure('MEDIA_ERROR'); s.claimed = true; return { file: s.file }; }
      if (!s.record) throw failure('INVALID_ARGUMENT');
      if (input.action === 'recordPause' && s.record.state === 'recording') { s.record.pause(); s.state = 'paused'; }
      else if (input.action === 'recordResume' && s.record.state === 'paused') { if (!foreground()) throw failure('CANCELLED'); s.record.resume(); s.state = 'recording'; }
      else throw failure('INVALID_ARGUMENT');
    }
    check(s); emit(s, 'statechange'); return state(s);
  }
  const hidden = () => { if (!foreground()) for (const s of sessions.values()) { if (s.kind === 'recorder') { emit(s, 'interruption'); void close(s).catch(() => {}); } else if (s.audio && s.state === 'playing') { s.audio.pause(); s.state = 'paused'; emit(s, 'interruption'); } } };
  if (available) doc.addEventListener('visibilitychange', hidden);
  return {
    operations: available ? ['createAudioContext', 'audioContextCommand', 'closeAudioContext', 'audioInterruptionEvents', ...(supportedMime(browser) && browser.isSecureContext !== false && browser.navigator?.mediaDevices?.getUserMedia ? ['recordAudio', 'pauseAudioRecording'] : [])] : [],
    async invoke(action, input) {
      if (!input || typeof input.contextId !== 'string' || !/^mz-audio-[A-Za-z0-9-]{1,100}$/.test(input.contextId)) throw failure('INVALID_ARGUMENT'); let s = sessions.get(input.contextId);
      if (action === 'closeAudioContext') { keys(input, ['contextId']); return s ? close(s) : { closed: true }; }
      if (disposed) throw failure('CANCELLED');
      if (action === 'createAudioContext') { keys(input, ['contextId', 'kind']); if (s || !['player', 'recorder'].includes(input.kind)) throw failure('INVALID_ARGUMENT'); if (sessions.size >= 4) throw failure('RESOURCE_EXHAUSTED'); if (!available) throw failure('UNSUPPORTED'); s = { id: input.contextId, kind: input.kind, state: 'idle', volume: 1, loop: false, sequence: 0, off: [] }; sessions.set(s.id, s); return { created: true }; }
      if (action !== 'audioContextCommand') throw failure('UNSUPPORTED'); if (!s || s.closing) throw failure('CANCELLED');
      if (input.action === 'getState') { keys(input, ['contextId', 'action']); return state(s); }
      if (s.busy) throw failure('RESOURCE_EXHAUSTED'); s.busy = true; s.work = Promise.resolve().then(() => s.kind === 'player' ? player(s, input) : recorder(s, input)); try { return await s.work; } finally { s.busy = false; }
    },
    dispose() { if (disposed) return; disposed = true; if (available) { try { doc.removeEventListener('visibilitychange', hidden); } catch { /* Continue releasing owned media if the document has retired. */ } } for (const s of sessions.values()) void close(s).catch(() => {}); },
  };
}
