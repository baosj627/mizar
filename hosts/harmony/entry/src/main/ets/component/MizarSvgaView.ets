// Adapted from MizarSvgaView and @tb-open/svga 1.3.5 (Apache-2.0).
// Modified: prepared bounded protobuf input, no URL/path/global LRU parser,
// per-view generations/KEEP state and owned PixelMap release. Never SDK release()
// (that clears other players' process-wide cache).
import { SvgaController, SvgaPlayer, SvgaError } from '@tb-open/svga';
import { EventHandlerArray, IContext, LynxUIMethodConstants, UIBase } from '@lynx/lynx';
import { deserialize, FrameEntity, MovieEntity, MovieParams, NativeResponse, ShapeEntity, SpriteEntity } from 'libsvga.so';
import { util } from '@kit.ArkTS';
import { image } from '@kit.ImageKit';
import { MizarSvgaAudio, SvgaAudioPacket } from './MizarSvgaAudio';
import { MizarSvgaMatte } from './MizarSvgaMatte';
import { installSvgaRendererCompatibility } from './MizarSvgaRenderer';

interface SvgaCommand { action: string; generation: number; sourceBase64?: string; inflatedBase64?: string; autoPlay?: boolean; loops?: number; reverse?: boolean; clear?: boolean; frame?: number; play?: boolean; audio?:SvgaAudioPacket;muted?:boolean;volume?:number }
interface SvgaPrepared { info: Object; audio: SvgaAudioPacket }
interface SvgaViewError { code: string; message: string }
interface SvgaResult { data?: Object; error?: SvgaViewError }
interface SvgaStateDetail { generation: number; state?: string; frame?: number;code?:string;message?:string }
@Component
struct SvgaHost {
  @Prop revision: number;
  ui?: MizarSvgaView;
  aboutToDisappear(): void { this.ui?.removed(); }
  build() {
    SvgaPlayer({ url: '', controller: this.ui?.controller, onReady: (): void => { if (this.ui) this.ui.ready = true; }, onError: (_error: SvgaError): void => { this.ui?.error(); } }).width('100%').height('100%')
  }
}
@Builder
function buildSvga(ui: UIBase): void { SvgaHost({ ui: ui as MizarSvgaView, revision: (ui as MizarSvgaView).revision }).width('100%').height('100%'); }

export class MizarSvgaView extends UIBase {
  private static readonly sceneBytes: number = 8 * 1024 * 1024;
  private static slots: number = 0;
  // A failed ImageKit release keeps the original UI owner and its real budget.
  // Neither another player nor the SDK process-wide cache may clear it.
  private static quarantinedOwners: Set<MizarSvgaView> = new Set();
  readonly builder: WrappedBuilder<[UIBase]> = wrapBuilder<[UIBase]>(buildSvga);
  readonly controller: SvgaController = new SvgaController({ autoRelease: false, loops: 0, clearsAfterStop: false, fillMode: 'forwards' });
  revision: number = 0; ready: boolean = false;
  private generation: number = 0; private retired: boolean = false; private decoding: boolean = false; private leased: boolean = false;
  private commandReceipt:number=0;
  private movie: MovieEntity | undefined = undefined;
  private audio: MizarSvgaAudio | undefined = undefined;
  private pendingSounds: Set<MizarSvgaAudio> = new Set();
  private matte: MizarSvgaMatte | undefined = undefined;
  private pendingMattes: Set<MizarSvgaMatte> = new Set();
  private pendingPixels: Set<image.PixelMap> = new Set();
  private cleanupJob: Promise<void> | undefined = undefined;
  private removalJob: Promise<void> | undefined = undefined;
  constructor(context: IContext, param?: Object) {
    super(context, param);
    this.controller.onFinished((): void => {
      if (this.retired || (this.decoding && !this.movie)) return;
      const owner = this.audio;
      owner?.pause().catch((error:Error):void=>{if (this.audio === owner) this.soundError(error);});
      this.sendCustomEvent('svgastate', { generation: this.generation, state: 'finished' } as SvgaStateDetail, 'detail');
    });
    this.controller.onFrame((frame: number): void => {
      if (this.retired || (this.decoding && !this.movie)) return;
      const owner = this.audio;
      owner?.frame(frame).catch((error:Error):void=>{if (this.audio === owner) this.soundError(error);});
      this.sendCustomEvent('svgastate', { generation: this.generation, frame: frame } as SvgaStateDetail, 'detail');
    });
  }
  override update(props: Object, events?: EventHandlerArray[]): void { super.update(props, events); this.revision++; this.builderNode?.update(this); }
  override layout(x: number, y: number, width: number, height: number, paddingLeft: number, paddingTop: number,
    paddingRight: number, paddingBottom: number, marginLeft: number, marginTop: number, marginRight: number,
    marginBottom: number, sticky?: number[]): void {
    // The Lynx native FrameNode owns these element bounds; the inner player
    // keeps its own AspectFit canvas inside that assigned frame.
    this.x = x; this.y = y; this.width = width; this.height = height;
  }
  override onNodeReady(): void { this.builderNode?.update(this); }
  error(): void { this.controller.stopAnimation(true);this.audio?.pause().catch((_error:Error):void=>{});if(!this.retired)this.sendCustomEvent('svgastate',{generation:this.generation,state:'error',code:'MEDIA_ERROR',message:'Actual SVGA renderer failed.'} as SvgaStateDetail,'detail'); }
  private soundError(error:Error):void { this.controller.pauseAnimation();this.audio?.pause().catch((_failure:Error):void=>{});if(!this.retired)this.sendCustomEvent('svgastate',{generation:this.generation,state:'error',code:'MEDIA_ERROR',message:error.message} as SvgaStateDetail,'detail'); }
  private releaseSlotIfSettled(): void {
    if (!this.movie && !this.audio && !this.matte && !this.decoding && !this.cleanupJob && this.pendingPixels.size === 0 && this.pendingSounds.size === 0 && this.pendingMattes.size === 0 && this.leased) {
      this.leased = false; MizarSvgaView.slots--;
    }
  }
  private drainPixels(): Promise<void> {
    if (this.cleanupJob) return this.cleanupJob;
    if (this.pendingPixels.size === 0 && this.pendingSounds.size === 0 && this.pendingMattes.size === 0) { this.releaseSlotIfSettled(); return Promise.resolve(); }
    MizarSvgaView.quarantinedOwners.add(this);
    const pending: Promise<void> = this.releasePendingPixels();
    this.cleanupJob = pending;
    return pending.finally((): void => {
      this.cleanupJob = undefined;
      if (this.pendingPixels.size === 0 && this.pendingSounds.size === 0 && this.pendingMattes.size === 0) MizarSvgaView.quarantinedOwners.delete(this);
      this.releaseSlotIfSettled();
    });
  }
  private async releasePendingPixels(): Promise<void> {
    const attempted: Set<image.PixelMap> = new Set();
    const attemptedSounds: Set<MizarSvgaAudio> = new Set();
    const attemptedMattes: Set<MizarSvgaMatte> = new Set();
    // New candidates can join while a real ImageKit Promise is outstanding.
    // Each failed map is attempted only once per explicit drain/retry.
    while (true) {
      const batch: image.PixelMap[] = Array.from<image.PixelMap>(this.pendingPixels).filter((pixel: image.PixelMap): boolean => !attempted.has(pixel));
      const sounds:MizarSvgaAudio[] = Array.from<MizarSvgaAudio>(this.pendingSounds).filter((sound:MizarSvgaAudio):boolean=>!attemptedSounds.has(sound));
      const mattes:MizarSvgaMatte[] = Array.from<MizarSvgaMatte>(this.pendingMattes).filter((matte:MizarSvgaMatte):boolean=>!attemptedMattes.has(matte));
      if (batch.length === 0 && sounds.length === 0 && mattes.length === 0) break;
      for (const pixel of batch) {
        attempted.add(pixel);
        try { await pixel.release(); this.pendingPixels.delete(pixel); } catch (_) { /* Keep its native lease, then report the failed drain. */ }
      }
      for(const sound of sounds){attemptedSounds.add(sound);try{await sound.release();this.pendingSounds.delete(sound);}catch(_){/* Keep actual AVPlayer/byte owner until explicit retry. */}}
      for(const matte of mattes){attemptedMattes.add(matte);try{await matte.release();this.pendingMattes.delete(matte);}catch(_){/* Keep actual ImageBitmap/framebuffer owner until explicit retry. */}}
    }
    if (this.pendingPixels.size > 0 || this.pendingSounds.size > 0 || this.pendingMattes.size > 0) throw new Error('Native SVGA image/audio/matte cleanup did not finish.');
  }
  private async releaseMovie(movie: MovieEntity | undefined): Promise<void> {
    if (movie) for (const value of Object.values<image.PixelMap | ArrayBuffer>(movie.images)) {
      if (!(value instanceof ArrayBuffer)) this.pendingPixels.add(value as image.PixelMap);
    }
    await this.drainPixels();
  }
  removed(): void {
    if (this.removalJob) return;
    let owned: MovieEntity | undefined = undefined;
    if (!this.retired) {
      const wasReady = this.ready; this.retired = true; this.ready = false; this.generation++;
      this.controller.stopAnimation(true); this.controller.player.animator?.release(); this.controller.clearDynamicObjects();
      owned = this.movie; this.movie = undefined;
      if(this.audio){this.pendingSounds.add(this.audio);this.audio=undefined;}
      if(this.matte){this.matte.detach();this.pendingMattes.add(this.matte);this.matte=undefined;}
      // Sever renderer references without clearing any other player's LRU.
      const params: MovieParams = { viewBoxWidth: 1, viewBoxHeight: 1, fps: 1, frames: 1 };
      const images: Record<string, image.PixelMap | ArrayBuffer> = {};
      const empty: MovieEntity = { version: '2.0.0', params: params, images: images, sprites: [], audios: [] };
      if (wasReady) this.controller.player.setVideoItem(empty);
    }
    const pending: Promise<void> = this.releaseMovie(owned);
    this.removalJob = pending;
    // Native view teardown has no Promise return channel. Its original owner
    // is retained above; a private dispose command can observe/retry the drain.
    pending.then((): void => { this.removalJob = undefined; }, (_error: Error): void => { this.removalJob = undefined; });
  }
  override dispose(): void { this.removed(); super.dispose(); }
  override invokeMethod(method: string, params: Object, callback: (code: number, res: Object) => void): boolean {
    if (method !== 'mizarSvga') return false;
    const reply = (code?: string, info?: Object): void => {
      const result: SvgaResult = {};
      if (code) { const error: SvgaViewError = { code: code, message: 'Native SVGA command failed.' }; result.error = error; }
      else result.data = info ?? new Object();
      callback(LynxUIMethodConstants.SUCCESS, result);
    };
    const args = params as SvgaCommand;
    if (!args || !Number.isInteger(args.generation) || args.generation < this.generation) { reply('CANCELLED'); return true; }
    this.generation = args.generation;
    const receipt:number=++this.commandReceipt;
    if (args.action === 'dispose') {
      this.removed(); const removal: Promise<void> | undefined = this.removalJob;
      if (removal) removal.then((): void => { reply(); }, (_error: Error): void => { reply('MEDIA_ERROR'); });
      else reply();
      return true;
    }
    if (this.retired) { reply('CANCELLED'); return true; }
    if (args.action === 'stop') { this.controller.stopAnimation(args.clear !== false);if(this.audio)this.audio.pause().then(():void=>{reply();},(_error:Error):void=>{reply('MEDIA_ERROR');});else reply();return true; }
    if (!this.ready) { reply('RESOURCE_EXHAUSTED'); return true; }
    if (args.action === 'load') {
      const encoded = args.sourceBase64 ?? args.inflatedBase64;
      if (this.decoding || typeof encoded !== 'string' || encoded.length > 4 * Math.ceil(MizarSvgaView.sceneBytes / 3)) { reply(this.decoding ? 'RESOURCE_EXHAUSTED' : 'INVALID_ARGUMENT'); return true; }
      this.load(args,receipt).then((info: Object | undefined): void => { reply(undefined, info); }, (error: Error): void => {
        reply(this.retired || this.generation !== args.generation || receipt!==this.commandReceipt ? 'CANCELLED' :
          error?.message === 'SVGA_PORTABLE' ? 'SVGA_PORTABLE' : 'MEDIA_ERROR');
      }); return true;
    }
    if (!this.movie) { reply('INVALID_ARGUMENT'); return true; }
    if(!['play','pause','seek','audio'].includes(args.action)){reply('UNSUPPORTED');return true;}
    if(args.action==='seek'&&(!Number.isInteger(args.frame)||(args.frame as number)<0||(args.frame as number)>=(this.movie.params?.frames??0))){reply('INVALID_ARGUMENT');return true;}
    if(args.action==='audio'&&(args.muted!==undefined&&typeof args.muted!=='boolean'||args.volume!==undefined&&(!Number.isFinite(args.volume)||args.volume<0||args.volume>1))){reply('INVALID_ARGUMENT');return true;}
    this.playback(args,receipt).then(():void=>{reply();},(error:Error):void=>{if(this.retired||args.generation!==this.generation||receipt!==this.commandReceipt)reply('CANCELLED');else{this.soundError(error);reply('MEDIA_ERROR');}});return true;
  }
  private async playback(args:SvgaCommand,receipt:number):Promise<void> {
    if(!this.movie)throw new Error('SVGA scene unavailable');
    try {
      if(args.action==='play'){await this.audio?.start(args.reverse===true?(this.movie.params?.frames??1)-1:0,args.reverse===true);if(this.retired||args.generation!==this.generation||receipt!==this.commandReceipt)throw new Error('Late SVGA command');this.controller.startAnimation(args.reverse===true);}
      else if(args.action==='pause'){this.controller.pauseAnimation();await this.audio?.pause();}
      else if(args.action==='audio'){await this.audio?.configure(args.muted,args.volume);}
      else if(args.action==='seek'){if(!Number.isInteger(args.frame)||(args.frame as number)<0||(args.frame as number)>=(this.movie.params?.frames??0))throw new Error('Invalid SVGA frame');this.controller.pauseAnimation();await this.audio?.pause();if(args.play===true)await this.audio?.start(args.frame as number);if(this.retired||args.generation!==this.generation||receipt!==this.commandReceipt)throw new Error('Late SVGA command');this.controller.stepToFrame(args.frame as number,args.play===true);}
      else throw new Error('Unknown SVGA action');
    }catch(error){throw error as Error;}
  }
  private async prepareSource(encoded: string): Promise<Uint8Array | undefined> {
    return undefined; // SVGA preparation hook
  }
  private async load(args: SvgaCommand,receipt:number): Promise<Object | undefined> {
    // Claim before the first await so simultaneous scenes cannot allocate
    // unbounded base64 snapshots or decoded buffers while waiting for workers.
    if (!this.leased) { if (MizarSvgaView.slots >= 4) throw new Error('SVGA entity budget exceeded'); MizarSvgaView.slots++; this.leased = true; }
    this.decoding = true;
    let candidate: MovieEntity | undefined = undefined;
    let sounds:MizarSvgaAudio|undefined=undefined;
    try {
      // Retire the previous owner before awaiting Rust, not after its reply.
      const previous: MovieEntity | undefined = this.movie;
      this.movie = undefined;
      this.controller.stopAnimation(true);
      if (this.audio) { this.pendingSounds.add(this.audio); this.audio = undefined; }
      if (this.matte) { this.matte.detach(); this.pendingMattes.add(this.matte); this.matte = undefined; }
      if (previous || this.pendingSounds.size || this.pendingMattes.size || this.pendingPixels.size) {
        await this.releaseMovie(previous);
        if (this.retired || this.generation !== args.generation || receipt !== this.commandReceipt) throw new Error('SVGA load was replaced');
      }
      let data: Uint8Array;
      let info: Object | undefined = undefined;
      if (args.sourceBase64 !== undefined) {
        const packet = await this.prepareSource(args.sourceBase64);
        if (!packet || packet.length < 5) throw new Error('SVGA_PORTABLE');
        const end = 4 + new DataView(packet.buffer, packet.byteOffset, 4).getUint32(0, true);
        if (end >= packet.length || end > 2097152) throw new Error('Invalid SVGA packet');
        const prepared = JSON.parse(new util.TextDecoder('utf-8').decodeToString(packet.subarray(4, end))) as SvgaPrepared;
        args.audio = prepared.audio;
        info = prepared.info;
        data = packet.subarray(end);
      } else {
        data = new util.Base64Helper().decodeSync(args.inflatedBase64 as string);
      }
      if (this.retired || this.generation !== args.generation || receipt !== this.commandReceipt) throw new Error('Late SVGA decode');
      if (!data.length || data.length > MizarSvgaView.sceneBytes) throw new Error('SVGA protobuf exceeds its byte budget');
      const native: NativeResponse = deserialize(data); candidate = JSON.parse(native.str) as MovieEntity; candidate.images = native.images;
      if (!candidate.params || candidate.params.viewBoxWidth < 1 || candidate.params.viewBoxWidth > 2048 || candidate.params.viewBoxHeight < 1 || candidate.params.viewBoxHeight > 2048 || candidate.params.frames < 1 || candidate.params.frames > 1200 || !Number.isInteger(candidate.params.fps) || candidate.params.fps<1 || candidate.params.fps>60 || candidate.sprites.length > 640 || candidate.sprites.length * candidate.params.frames > 100000 || candidate.audios?.length > 0 || Object.keys(candidate.images).length > 512) throw new Error('Invalid SVGA scene');
      let pixels: number = 0;
      for (const value of Object.values<image.PixelMap | ArrayBuffer>(candidate.images)) {
        if (!(value instanceof ArrayBuffer)) { const info = await (value as image.PixelMap).getImageInfo(); if (info.size.width < 1 || info.size.height < 1 || info.size.width > 2048 || info.size.height > 2048 || (pixels += info.size.width * info.size.height) > 24 * 1024 * 1024) throw new Error('SVGA bitmap budget exceeded'); }
      }
      const sprites: SpriteEntity[] = candidate.sprites;
      let layerFrames: number = 0;
      for (const sprite of sprites) { const frames: FrameEntity[] = sprite.frames; layerFrames += frames.length; if (frames.length > 1200 || layerFrames > 100000) throw new Error('SVGA layer-frame budget exceeded'); let previousShapes: ShapeEntity[] = []; for (const frame of frames) { if (frame.shapes?.[0]?.type === 'KEEP') frame.shapes = previousShapes; else previousShapes = frame.shapes ?? []; } }
      if (this.retired || this.generation !== args.generation || receipt!==this.commandReceipt) throw new Error('Late SVGA scene');
      if(args.audio&&args.audio.assets.length>0){const nextSounds:MizarSvgaAudio=new MizarSvgaAudio((error:Error):void=>{if(this.audio===nextSounds)this.soundError(error);});sounds=nextSounds;await sounds.prepare(args.audio,candidate.params?.fps??30,candidate.params?.frames??0,args.muted===true,args.volume??1,():boolean=>!this.retired&&this.generation===args.generation&&receipt===this.commandReceipt);}
      if(this.retired||this.generation!==args.generation||receipt!==this.commandReceipt)throw new Error('Late SVGA sound');
      this.controller.setLoops(args.loops ?? 0); this.controller.player.setVideoItem(candidate); this.movie = candidate; candidate = undefined;
      const renderer=this.controller.player.renderer;if(renderer)installSvgaRendererCompatibility(renderer);
      if(this.movie.sprites.some((sprite:SpriteEntity):boolean=>!!sprite.matteKey))this.matte=new MizarSvgaMatte(this.controller.player,this.movie,(error:Error):void=>{this.soundError(error);});
      this.audio=sounds;sounds=undefined;if(args.autoPlay!==false){await this.audio?.start(0);if(this.retired||this.generation!==args.generation||receipt!==this.commandReceipt)throw new Error('Late SVGA playback');this.controller.startAnimation(false);}else this.controller.stepToFrame(0,false);
      return info;
    } finally {
      try { if(sounds)this.pendingSounds.add(sounds);if (candidate) await this.releaseMovie(candidate);else if(sounds)await this.drainPixels(); }
      finally { this.decoding = false; this.releaseSlotIfSettled(); }
    }
  }
}
