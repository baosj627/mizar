import { SVGA_LIMITS } from './svga-render-limits.mjs';
const players = new WeakMap(), libraries = new WeakMap(), budgets = new WeakMap();
const failure = (code, message) => Object.assign(new Error(message), { code });
function library(browser) {
  if (browser.SVGA) return Promise.resolve(browser.SVGA);
  if (libraries.has(browser)) return libraries.get(browser);
  const pending = new Promise((resolve, reject) => { const script = browser.document.createElement('script'); script.src = new browser.URL('vendor/svga.min.js', browser.document.baseURI).href; script.onload = () => browser.SVGA ? resolve(browser.SVGA) : reject(failure('MEDIA_ERROR', 'Bundled SVGA renderer is unavailable')); script.onerror = () => reject(failure('MEDIA_ERROR', 'Bundled SVGA renderer failed to load')); browser.document.head.append(script); });
  libraries.set(browser, pending); pending.catch(() => { if (libraries.get(browser) === pending) libraries.delete(browser); }); return pending;
}
function acquire(browser, state) {
  let budget = budgets.get(browser); if (!budget) { budget = new Set(); budgets.set(browser, budget); }
  if (budget.size >= 4) throw failure('RESOURCE_EXHAUSTED', 'The browser has reached its four SVGA decoder/entity leases');
  const lease = { busy: true, retired: false, parser: undefined, player: undefined, video: undefined, source: undefined, canvas: undefined, bitmaps: undefined, audio:undefined,matte:undefined, cleaning: undefined, budget, owner: state };
  budget.add(lease); state.owned.add(lease); return lease;
}
async function destroyParser(lease) { if (lease.parser) { const parser = lease.parser; await parser.destroy(); if (lease.parser === parser) lease.parser = undefined; } }
async function revokeSource(browser, lease) { if (lease.source !== undefined) { const source = lease.source; await browser.URL.revokeObjectURL(source); if (lease.source === source) lease.source = undefined; } }
/** A failed release retains that reference and the physical slot for an explicit retry. */
function cleanup(browser, lease) {
  if (lease.busy) return Promise.resolve();
  if (lease.cleaning) return lease.cleaning;
  const operation = (async () => {
    const errors = [];
    if (lease.audio) { try { await lease.audio.dispose(); lease.audio = undefined; } catch (error) { errors.push(error); } }
    try { await destroyParser(lease); } catch (error) { errors.push(error); }
    if (lease.player) { const player = lease.player; try { await player.destroy(); if (lease.player === player) lease.player = undefined; } catch (error) { errors.push(error); } }
    // A failed Player.destroy may leave its RAF still consuming these images.
    // Retain them until the actual player releases them, never close underneath it.
    if (lease.video && !lease.player) {
      lease.bitmaps ??= new Set(Object.values(lease.video.images ?? {}).filter(image => image && typeof image.close === 'function'));
      for (const image of [...lease.bitmaps]) { try { await image.close(); lease.bitmaps.delete(image); } catch (error) { errors.push(error); } }
      if (!lease.bitmaps.size) lease.video = undefined;
    }
    try { await revokeSource(browser, lease); } catch (error) { errors.push(error); }
    if (!lease.player && lease.canvas) { try { lease.canvas.width = lease.canvas.height = 0; lease.canvas = undefined; } catch (error) { errors.push(error); } }
    if (!lease.player && lease.matte) { try { lease.matte.dispose(); lease.matte = undefined; } catch (error) { errors.push(error); } }
    if (!lease.parser && !lease.player && !lease.video && !lease.source && !lease.canvas && !lease.audio && !lease.matte) { lease.budget.delete(lease); lease.owner.owned.delete(lease); }
    if (errors.length) throw failure('MEDIA_ERROR', 'SVGA cleanup failed; lease retained for retry: ' + errors.map(error => error?.message ?? String(error)).join('; '));
  })();
  lease.cleaning = operation;
  void operation.then(() => { if (lease.cleaning === operation) lease.cleaning = undefined; }, () => { if (lease.cleaning === operation) lease.cleaning = undefined; });
  return operation;
}
async function prepareAudio(browser, lease, payload, current, onError) {
  const packet = payload.audio ?? {assets:[],cues:[]}; if (!Array.isArray(packet.assets) || packet.assets.length > 4 || !Array.isArray(packet.cues) || packet.cues.length > 64) throw failure('INVALID_ARGUMENT','Invalid bounded audio packet');
  const tracks = [], seen = new Set(); let size = 0;
  lease.audio = createSvgaAudioTimeline(tracks,packet.cues,payload.info.fps,onError);
  for (const asset of packet.assets) {
    if (!asset || typeof asset.key !== 'string' || !/^[A-Za-z0-9_.-]{1,128}$/.test(asset.key) || seen.has(asset.key) || !['audio/wav','audio/mpeg'].includes(asset.mimeType) || typeof asset.base64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(asset.base64) || asset.base64.length > 1398104) throw failure('INVALID_ARGUMENT','Invalid bounded embedded audio asset'); seen.add(asset.key);
    const binary = browser.atob(asset.base64), bytes = Uint8Array.from(binary,char => char.charCodeAt(0)); size += bytes.length; if (!bytes.length || size > 1024 * 1024) throw failure('RESOURCE_EXHAUSTED','SVGA total audio bytes exceed 1 MiB');
    const audio = new browser.Audio(); let source = browser.URL.createObjectURL(new browser.Blob([bytes],{type:asset.mimeType})); let released = false;
    const outputError = () => { if(!released)onError(failure('MEDIA_ERROR','Embedded SVGA audio output failed')); };audio.addEventListener('error',outputError);
    const output = { pause() { audio.pause(); },seek(value) { audio.currentTime = value; },volume(value) { audio.volume = value; },async play() { try { await audio.play(); } catch (error) { throw failure(error?.name === 'NotAllowedError' ? 'PERMISSION_DENIED' : 'MEDIA_ERROR',error?.name === 'NotAllowedError' ? 'SVGA sound requires a user playback gesture' : 'SVGA audio playback failed'); } },async dispose() { audio.pause(); if (!released) { audio.removeEventListener('error',outputError);audio.removeAttribute('src'); audio.load(); released = true; } if (source) { browser.URL.revokeObjectURL(source); source = undefined; } } };
    tracks.push({key:asset.key,output}); audio.preload = 'auto'; audio.src = source;
    await new Promise((resolve,reject) => { const done = error => { browser.clearTimeout(timer); audio.removeEventListener('loadedmetadata',ready); audio.removeEventListener('error',bad); error ? reject(error) : resolve(); }; const ready = () => { if (!Number.isFinite(audio.duration) || audio.duration <= 0 || audio.duration > 120.05) done(failure('RESOURCE_EXHAUSTED','SVGA decoded audio duration exceeds 120 seconds')); else if (!current()) done(failure('CANCELLED','Late SVGA audio metadata retired')); else done(); }; const bad = () => done(failure('MEDIA_ERROR','Embedded SVGA audio decoder failed')); const timer = browser.setTimeout(() => done(failure('TIMEOUT','SVGA audio metadata timed out')),10000); audio.addEventListener('loadedmetadata',ready); audio.addEventListener('error',bad); audio.load(); });
  }
  for (const cue of packet.cues) if (!seen.has(cue.key) || !Number.isInteger(cue.startFrame) || !Number.isInteger(cue.endFrame) || cue.startFrame < 0 || cue.endFrame <= cue.startFrame || cue.endFrame > payload.info.frames || !Number.isInteger(cue.startTimeMs) || cue.startTimeMs < 0 || cue.startTimeMs > 120000) throw failure('INVALID_ARGUMENT','Invalid checked SVGA audio cue');
  await lease.audio.configure({muted:payload.muted === true,volume:payload.volume ?? 1},0);
}
/** Production SVGA Web Lite 2.1.1 renderer. Only the checked, owned byte copy is loaded. */
export function installWebSvgaElement(browser) {
  if (!browser?.customElements || !browser?.HTMLElement || browser.customElements.get('mizar-svga')) return;
  browser.customElements.define('mizar-svga', class extends browser.HTMLElement {
    constructor() {
      super(); const root = this.attachShadow({ mode: 'open' }), style = browser.document.createElement('style');
      style.textContent = ':host{display:flex;min-width:0;overflow:hidden}canvas{display:block;width:100%;height:100%;object-fit:contain}';
      const canvas = browser.document.createElement('canvas'); canvas.width = canvas.height = 0; root.append(style, canvas);
      players.set(this, { root, canvas, generation: 0, revision: 0, operation:0, active: undefined, owned: new Set(), alive: false });
    }
    connectedCallback() { players.get(this).alive = true; }
    disconnectedCallback() {
      const state = players.get(this); state.alive = false;
      void this.teardown().catch(error => { this.dispatchEvent(new browser.CustomEvent('svgastate', { detail: { state: 'error', generation: state.generation, code: error.code, message: error.message, cleanupPending: true }, bubbles: true, composed: true })); browser.console?.warn?.('[Mizar:SVGA:cleanup]', error); });
    }
    async teardown(keepGeneration = false) {
      const state = players.get(this); state.revision++; if (!keepGeneration) state.generation++; state.active = undefined;
      const blank = browser.document.createElement('canvas'); blank.width = blank.height = 0;
      state.canvas.replaceWith(blank); state.canvas = blank;
      const ready = [];
      const pauseErrors = [];
      for (const lease of state.owned) { lease.retired = true; try { lease.player?.pause(); lease.audio?.pause(); } catch(error) { pauseErrors.push(error); } if (!lease.busy) ready.push(cleanup(browser, lease)); }
      // Pending SDK load/mount must settle before its physical ack and slot are
      // retired. Terminating the worker here can strand Parser.load forever.
      const results = await Promise.all(ready.map(promise => promise.then(value => ({status:'fulfilled',value}), reason => ({status:'rejected',reason})))), errors = [...pauseErrors,...results.filter(value => value.status === 'rejected').map(value => value.reason)];
      if (errors.length) throw failure('MEDIA_ERROR', errors.map(error => error.message).join('; '));
    }
    async mizarSvga(payload) {
      const state = players.get(this);
      if (!payload || typeof payload.action !== 'string' || !Number.isInteger(payload.generation) || payload.generation < state.generation) throw failure('CANCELLED', 'Stale SVGA command');
      state.generation = payload.generation;const operation=++state.operation;
      if (payload.action === 'dispose') { await this.teardown(true); return { data: null }; }
      if (!state.alive) throw failure('CANCELLED', 'SVGA element is not attached');
      if (payload.action === 'stop') {
        if ([...state.owned].some(lease => lease.busy || lease.retired)) await this.teardown(true);
        else { state.active?.player.pause(); state.active?.audio?.pause(); if (payload.clear !== false) state.active?.player.clear(); }
        return { data: null };
      }
      if (payload.action !== 'load') {
        const lease = state.active, player = lease?.player, video = lease?.video;
        if (!player || !video || lease.retired) throw failure('INVALID_ARGUMENT', 'Load SVGA before playback');
        const currentCommand=()=>state.alive&&state.operation===operation&&state.active===lease&&!lease.retired;
        if (payload.action === 'play') { await lease.audio?.start(payload.reverse === true ? video.frames - 1 : 0,payload.reverse === true);if(!currentCommand())throw failure('CANCELLED','Late SVGA playback acknowledgement');player.setConfig({ ...player.config, playMode: payload.reverse === true ? 'backwards' : 'forwards', startFrame: 0, endFrame: 0, loopStartFrame: 0 }); player.start(); }
        else if (payload.action === 'pause') { player.pause(); lease.audio?.pause(); }
        else if (payload.action === 'audio') { if (payload.muted !== undefined && typeof payload.muted !== 'boolean' || payload.volume !== undefined && (!Number.isFinite(payload.volume) || payload.volume < 0 || payload.volume > 1)) throw failure('INVALID_ARGUMENT','Invalid SVGA sound options'); await lease.audio?.configure(payload,player.currentFrame); }
        else if (payload.action === 'seek') {
          if (!Number.isInteger(payload.frame) || payload.frame < 0 || payload.frame >= video.frames) throw failure('INVALID_ARGUMENT', 'Invalid SVGA frame');
          player.pause(); lease.audio?.pause(); player.currentFrame = payload.frame; player.drawFrame(payload.frame);
          if (payload.play === true) { const reverse = player.config.playMode === 'backwards'; await lease.audio?.start(payload.frame,reverse);if(!currentCommand())throw failure('CANCELLED','Late SVGA seek acknowledgement');player.setConfig({ ...player.config, startFrame: reverse ? 0 : payload.frame, endFrame: reverse ? payload.frame : video.frames - 1, loopStartFrame: 0 }); player.start(); }
          this.dispatchEvent(new browser.CustomEvent('svgastate', { detail: { frame: player.currentFrame, generation: state.generation }, bubbles: true, composed: true }));
        } else throw failure('UNSUPPORTED', 'Unknown SVGA command');
        if(!currentCommand())throw failure('CANCELLED','Late SVGA command acknowledgement');return { data: null };
      }
      const retiring = this.teardown(true), revision = state.revision, generation = payload.generation;
      await retiring; if (!state.alive || state.revision !== revision || state.generation !== generation) throw failure('CANCELLED', 'SVGA load was replaced before submission');
      if (typeof payload.base64 !== 'string' || payload.base64.length > 4 * Math.ceil(SVGA_LIMITS.compressedBytes / 3) || !/^[A-Za-z0-9+/]*={0,2}$/.test(payload.base64)) throw failure('INVALID_ARGUMENT', 'Invalid bounded SVGA bytes');
      const expected = payload.info;
      if (!expected || ![expected.width, expected.height].every(value => Number.isFinite(value) && value >= 1) || ![expected.frames, expected.fps].every(value => Number.isInteger(value) && value > 0) || expected.width > 2048 || expected.height > 2048 || expected.width * expected.height > 4 * 1024 * 1024 || expected.frames > 1200 || expected.fps > 60) throw failure('INVALID_ARGUMENT', 'Invalid checked SVGA metadata');
      const lease = acquire(browser, state), current = () => state.alive && state.operation===operation&&state.revision === revision && state.generation === generation && !lease.retired;
      let committed = false;
      try {
        const binary = browser.atob(payload.base64), bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
        if (!bytes.length || bytes.length > SVGA_LIMITS.compressedBytes) throw failure('RESOURCE_EXHAUSTED', 'SVGA compressed input exceeds 8 MiB');
        lease.source = browser.URL.createObjectURL(new browser.Blob([bytes], { type: 'application/octet-stream' }));
        const sdk = await library(browser); if (!current()) throw failure('CANCELLED', 'SVGA load was replaced');
        lease.parser = new sdk.Parser({ isDisableImageBitmapShim: false });
        lease.video = await lease.parser.load(lease.source);
        if (!current()) throw failure('CANCELLED', 'Late SVGA data was retired');
        const video = lease.video;
        if (video.size.width !== expected.width || video.size.height !== expected.height || video.frames !== expected.frames || video.fps !== expected.fps) throw failure('MEDIA_ERROR', 'SVGA decoder metadata differs from preflight');
        await destroyParser(lease); await revokeSource(browser, lease); if (!current()) throw failure('CANCELLED', 'SVGA load was replaced');
        // Isolated per-load SDK canvases prevent late old destroy() clearing a
        // newer visible player (or any other view's canvas).
        lease.canvas = browser.document.createElement('canvas');
        const player = new sdk.Player({ container: lease.canvas, loop: payload.loops, fillMode: 'forwards', isCacheFrames: false, isUseIntersectionObserver: false }); lease.player = player;
        const visible = () => state.alive && state.active === lease && !lease.retired;
        player.onEnd = () => { lease.audio?.pause(); if (visible()) this.dispatchEvent(new browser.CustomEvent('svgastate', { detail: { state: 'finished', generation: state.generation }, bubbles: true, composed: true })); };
        player.onProcess = () => { if (visible()) { lease.audio?.frame(player.currentFrame); this.dispatchEvent(new browser.CustomEvent('svgastate', { detail: { frame: player.currentFrame, generation: state.generation }, bubbles: true, composed: true })); } };
        await player.mount(video); if (!current()) throw failure('CANCELLED', 'SVGA mount was replaced');
        if (payload.matte?.some(sprite => sprite.matteKey)) {
          if (payload.matte.length !== video.sprites.length || payload.matte.some((sprite,index) => sprite.imageKey !== video.sprites[index].imageKey)) throw failure('MEDIA_ERROR','SDK matte sprite order differs from preflight');
          const original = player.drawFrame, sprites = video.sprites;
          lease.matte = createSvgaMatteRenderer(payload.matte,video.size.width,video.size.height,() => browser.document.createElement('canvas'),(indices,target,frame) => { const container = player.config.container; try { player.config.container = target; video.sprites = indices.map(index => sprites[index]); player.currentFrame = frame; original.call(player,frame); } finally { video.sprites = sprites; player.config.container = container; } });
          player.drawFrame = frame => lease.matte.draw(frame,lease.canvas);
        }
        await prepareAudio(browser,lease,payload,current,error => { if (visible()) { player.pause();lease.audio?.pause(); this.dispatchEvent(new browser.CustomEvent('svgastate',{detail:{state:'error',generation:state.generation,code:error.code ?? 'MEDIA_ERROR',message:error.message},bubbles:true,composed:true})); } }); if (!current()) throw failure('CANCELLED','SVGA audio load replaced');
        state.active = lease; state.canvas.replaceWith(lease.canvas); state.canvas = lease.canvas;
        if (payload.autoPlay !== false) { await lease.audio.start(0); if(!current())throw failure('CANCELLED','Late SVGA playback retired');player.start(); } else player.drawFrame(0);
        committed = true; return { data: null };
      } finally {
        lease.busy = false;
        if (!committed || !current()) { lease.retired = true; if (state.active === lease) state.active = undefined; await cleanup(browser, lease); }
      }
    }
  });
}
import { createSvgaMatteRenderer } from './svga-matte.mjs';
import { createSvgaAudioTimeline } from './svga-audio-timeline.mjs';
