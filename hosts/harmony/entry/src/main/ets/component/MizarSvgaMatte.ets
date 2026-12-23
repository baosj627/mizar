import { Player } from '@tb-open/svga/src/main/ets/player';
import { Renderer } from '@tb-open/svga/src/main/ets/player/renderer';
import { MovieEntity, SpriteEntity } from 'libsvga.so';
import { bindSvgaMatteRenderer, SvgaMatteBinding } from './MizarSvgaRenderer';

/** Isolated alpha groups around the retained real SDK renderer; no bitmap/screenshot fake. */
export class MizarSvgaMatte {
  private player: Player; private renderer: Renderer; private movie: MovieEntity;
  private binding:SvgaMatteBinding;private errorSink: (error: Error) => void;
  private keys: Map<string, number> = new Map(); private masks: Set<string> = new Set();
  private sprites: SpriteEntity[]; private depth: number = 0;
  private width: number = 0; private height: number = 0; private detached: boolean = false;
  private buffers: OffscreenCanvas[] = []; private pending: Set<ImageBitmap> = new Set();
  constructor(player: Player, movie: MovieEntity, errorSink: (error: Error) => void) {
    if (!player.renderer) throw new Error('Actual SVGA renderer is unavailable');
    this.player = player; this.renderer = player.renderer; this.movie = movie; this.sprites = movie.sprites;
    this.errorSink = errorSink;
    this.sprites.forEach((sprite: SpriteEntity, index: number): void => { this.keys.set(sprite.imageKey as string, index); if (sprite.matteKey) this.masks.add(sprite.matteKey); });
    for (const sprite of this.sprites) { let current: SpriteEntity = sprite, depth: number = 0; const seen: Set<string> = new Set(); while (current.matteKey) { if (seen.has(current.imageKey as string) || !this.keys.has(current.matteKey)) throw new Error('Invalid SVGA matte graph'); seen.add(current.imageKey as string); current = this.sprites[this.keys.get(current.matteKey) as number]; depth++; } this.depth = Math.max(this.depth, depth); }
    if (this.depth > 4) throw new Error('SVGA matte nesting exceeds four');
    this.binding=bindSvgaMatteRenderer(this.renderer,this.movie,(frame:number):void=>{try{this.draw(frame);}catch(error){this.errorSink(error as Error);}});
  }
  detach(): void { if (!this.detached) { this.binding.restore();this.detached = true; } }
  private buffer(index: number): OffscreenCanvas {
    if (!this.buffers[index]) this.buffers[index] = new OffscreenCanvas(this.width, this.height);
    const buffer: OffscreenCanvas = this.buffers[index]; buffer.getContext('2d').clearRect(0,0,this.width,this.height); return buffer;
  }
  private bitmap(canvas: OffscreenCanvas): ImageBitmap { if (this.pending.size >= 8 || this.width * this.height * (2 + this.depth * 2 + this.pending.size + 1) > 24 * 1024 * 1024) throw new Error('SVGA matte bitmap budget exceeded'); const bitmap: ImageBitmap = canvas.transferToImageBitmap(); this.pending.add(bitmap); return bitmap; }
  private close(bitmap: ImageBitmap): void { bitmap.close(); this.pending.delete(bitmap); }
  private plain(indices: number[], target: OffscreenCanvas, frame: number): void {
    this.binding.drawGroup(indices,target.getContext('2d'),frame,this.width,this.height);
  }
  private mask(index: number, target: OffscreenCanvas, frame: number, depth: number): void {
    this.plain([index],target,frame); const key: string | undefined = this.sprites[index].matteKey;
    if (key) { const alpha: OffscreenCanvas = this.buffer(depth * 2 + 1); this.mask(this.keys.get(key) as number,alpha,frame,depth + 1); const bitmap: ImageBitmap = this.bitmap(alpha),ctx: OffscreenCanvasRenderingContext2D = target.getContext('2d'); ctx.save();try{ctx.globalCompositeOperation='destination-in';ctx.drawImage(bitmap,0,0);}finally{ctx.restore();this.close(bitmap);} }
  }
  private draw(frame: number): void {
    const ctx: CanvasRenderingContext2D = this.player.context2D, width: number = Math.ceil(ctx.width),height: number = Math.ceil(ctx.height);
    if (width < 1 || height < 1 || width > 2048 || height > 2048 || width * height * (2 + this.depth * 2 + 1) > 24 * 1024 * 1024) throw new Error('SVGA matte viewport/framebuffer budget exceeded');
    if (width !== this.width || height !== this.height) { this.releaseBuffers(); this.width = width; this.height = height; }
    ctx.clearRect(0,0,width,height); const visible: number[] = []; this.sprites.forEach((sprite: SpriteEntity,index: number): void => { if (!this.masks.has(sprite.imageKey as string) && !sprite.imageKey?.endsWith('.matte')) visible.push(index); }); let offset: number = 0;
    while (offset < visible.length) { const key: string | undefined = this.sprites[visible[offset]].matteKey, group: number[] = []; do { group.push(visible[offset++]); } while (offset < visible.length && this.sprites[visible[offset]].matteKey === key);
      const layer: OffscreenCanvas = this.buffer(0); this.plain(group,layer,frame);
      if (key) { const alpha: OffscreenCanvas = this.buffer(1); this.mask(this.keys.get(key) as number,alpha,frame,1); const bitmap: ImageBitmap = this.bitmap(alpha),groupContext: OffscreenCanvasRenderingContext2D = layer.getContext('2d');groupContext.save();try{groupContext.globalCompositeOperation='destination-in';groupContext.drawImage(bitmap,0,0);}finally{groupContext.restore();this.close(bitmap);} }
      const bitmap: ImageBitmap = this.bitmap(layer); try { ctx.drawImage(bitmap,0,0); } finally { this.close(bitmap); }
    }
  }
  private releaseBuffers(): void { for (const bitmap of Array.from<ImageBitmap>(this.pending)) this.close(bitmap); for (let index: number = 0; index < this.buffers.length; index++) if (this.buffers[index]) { this.buffers[index].width = 0; this.buffers[index].height = 0; } this.buffers = []; }
  async release(): Promise<void> { this.detach(); this.releaseBuffers(); }
}
