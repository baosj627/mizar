// Keep aligned with SVGA source admission and each native host's independent guard.
export const SVGA_LIMITS = Object.freeze({
  compressedBytes: 8 * 1024 * 1024, inflatedBytes: 8 * 1024 * 1024,
  width: 2048, height: 2048, pixels: 4 * 1024 * 1024, imagePixels: 24 * 1024 * 1024,
  frames: 1200, sprites: 640, images: 512, layerFrames: 100000,
  messages: 50000, shapes: 4096,
  // 原始坐标允许长屏，送进现有宿主前仍须满足 2048 单边及原像素总量。
  sourceEdge: 4096, pathCharacters: 128 * 1024, timelinePathCharacters: 512 * 1024
});
// Empty protobuf frames are common in sparse timelines. Keep the original invisible
// frame rather than allocating and encoding default layout/matrix data for each one.
export const EMPTY_FRAME = Object.freeze({ alpha: 0, layout: Object.freeze({x:0,y:0,width:0,height:0}), transform: Object.freeze({a:1,b:0,c:0,d:1,tx:0,ty:0}), clipPath:'', shapes:Object.freeze([]) });
