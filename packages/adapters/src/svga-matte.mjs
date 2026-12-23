import { SVGA_LIMITS } from './svga-render-limits.mjs';
const fail = (code,message) => { throw Object.assign(new Error(message),{code}); };
/** Alpha-group isolation around the real SDK draw function, not a substitute scene renderer. */
export function createSvgaMatteRenderer(plan, width, height, createCanvas, drawPlain) {
  if (!Array.isArray(plan) || plan.length > SVGA_LIMITS.sprites) fail('INVALID_ARGUMENT','Invalid admitted matte plan');
  const keys = new Map(plan.map((sprite,index) => [sprite.imageKey,index])), masks = new Set(plan.filter(sprite => sprite.matteKey).map(sprite => sprite.matteKey)); let maxDepth = 0;
  for (const sprite of plan) { let next = sprite, depth = 0; const seen = new Set(); while (next.matteKey) { if (seen.has(next.imageKey) || !keys.has(next.matteKey)) fail('MEDIA_ERROR','Invalid matte graph'); seen.add(next.imageKey); next = plan[keys.get(next.matteKey)]; depth++; } maxDepth = Math.max(maxDepth,depth); }
  if (maxDepth > 4 || width * height * (2 + maxDepth * 2) > 24 * 1024 * 1024) fail('RESOURCE_EXHAUSTED','SVGA isolated matte framebuffer budget exceeded');
  const buffers = [];
  const buffer = index => { if (!buffers[index]) { const canvas = createCanvas(); canvas.width = width; canvas.height = height; if (!canvas.getContext('2d')) fail('UNSUPPORTED','Real offscreen 2D canvas is required for matte isolation'); buffers[index] = canvas; } const canvas = buffers[index]; const ctx = canvas.getContext('2d'); ctx.clearRect(0,0,width,height); return canvas; };
  const mask = (index, target, frame, depth) => { drawPlain([index],target,frame); const key = plan[index].matteKey; if (key) { const nested = buffer(depth * 2 + 1); mask(keys.get(key),nested,frame,depth + 1); const ctx = target.getContext('2d'); ctx.save(); ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(nested,0,0); ctx.restore(); } };
  return {
    draw(frame,target) { const ctx = target.getContext('2d'); ctx.clearRect(0,0,width,height); const visible = plan.map((_,index) => index).filter(index => !masks.has(plan[index].imageKey) && !plan[index].imageKey.endsWith('.matte')); let offset = 0;
      while (offset < visible.length) { const key = plan[visible[offset]].matteKey, group = []; do { group.push(visible[offset++]); } while (offset < visible.length && plan[visible[offset]].matteKey === key); const layer = buffer(0); drawPlain(group,layer,frame);
        if (key) { const alpha = buffer(1); mask(keys.get(key),alpha,frame,1); const groupContext = layer.getContext('2d'); groupContext.save(); groupContext.globalCompositeOperation = 'destination-in'; groupContext.drawImage(alpha,0,0); groupContext.restore(); }
        ctx.drawImage(layer,0,0);
      }
    },
    dispose() { for (let index = 0; index < buffers.length; index++) if (buffers[index]) { buffers[index].width = buffers[index].height = 0; buffers[index] = undefined; } },
  };
}
