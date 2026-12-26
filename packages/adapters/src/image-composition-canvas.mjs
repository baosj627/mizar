import { imageFailure, imageLayout } from './image-codec.mjs';
function rgba(color) { return `rgba(${parseInt(color.slice(1, 3), 16)},${parseInt(color.slice(3, 5), 16)},${parseInt(color.slice(5, 7), 16)},${color.length === 9 ? parseInt(color.slice(7, 9), 16) / 255 : 1})`; }
const identity = [1, 0, 0, 1, 0, 0];
/** Composition order is outer * inner, including the inner encoded-image EXIF matrix. */
export function multiplyCompositionAffine(outer, inner) {
  const [a,b,c,d,e,f] = outer, [g,h,i,j,k,l] = inner;
  return [a*g+c*h, b*g+d*h, a*i+c*j, b*i+d*j, a*k+c*l+e, b*k+d*l+f];
}
export function compositionCanvasCapabilities(context) {
  const base = !!context && ['setTransform','clearRect','fillRect','save','restore','beginPath','rect','clip','drawImage','moveTo','lineTo','stroke','arc','fill'].every(name => typeof context[name] === 'function');
  const curves = base && ['quadraticCurveTo','bezierCurveTo','closePath'].every(name => typeof context[name] === 'function');
  return { version: 1, rect: base, image: base, path: base, text: base && typeof context.fillText === 'function',
    pathCommands: curves, pathFill: curves, multipleContours: curves,
    // Presence/arity of fill() is not proof of its optional rule overload.
    // Metadata remains read-only on the shared WeChat canvas; no probe draw.
    evenOddFill: false, measureText: false,
    globalAlpha: base && typeof context.globalAlpha === 'number',
    strokeStyle: base && typeof context.setLineDash === 'function' && typeof context.lineDashOffset === 'number' && typeof context.lineCap === 'string' && typeof context.lineJoin === 'string' && typeof context.miterLimit === 'number',
    transform: base, registeredFonts: false, coordinateSpace: 'image-pixels', maxLayers: 64, maxTextLength: 1024, maxPathCommands: 1024 };
}
export function prepareCompositionCanvas(canvas, options) {
  canvas.width = options.width; canvas.height = options.height;
  const context = canvas.getContext('2d');
  if (!context || ['setTransform', 'clearRect', 'fillRect', 'save', 'restore', 'beginPath', 'rect', 'clip', 'drawImage', 'moveTo', 'lineTo', 'stroke', 'arc', 'fill'].some(name => typeof context[name] !== 'function')) throw imageFailure('UNSUPPORTED', 'Composition requires a complete 2D canvas');
  const features = compositionCanvasCapabilities(context);
  if (options.layers.some(layer => layer.type === 'qrMatrix' || layer.type === 'text' && !features.text || layer.type === 'pathCommands' && (!features.pathCommands || layer.fillRule === 'evenodd' && !features.evenOddFill) || layer.opacity !== undefined && !features.globalAlpha || layer.strokeStyle !== undefined && !features.strokeStyle)) throw imageFailure('UNSUPPORTED', 'This canvas does not implement the requested composition layer');
  context.setTransform(1, 0, 0, 1, 0, 0); context.globalAlpha = 1; context.globalCompositeOperation = 'source-over';
  context.clearRect(0, 0, options.width, options.height);
  if (options.format === 'jpeg') { context.fillStyle = '#ffffff'; context.fillRect(0, 0, options.width, options.height); }
  context.fillStyle = rgba(options.background); context.fillRect(0, 0, options.width, options.height);
  return context;
}
export function compositionImageTransform(info, layer) {
  let sx = layer.width / info.width, sy = layer.height / info.height;
  if (layer.fit !== 'stretch') sx = sy = layer.fit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
  const x = layer.x + (layer.width - info.width * sx) / 2, y = layer.y + (layer.height - info.height * sy) / 2;
  const [a, b, c, d, e, f] = imageLayout(info, {}).transform;
  return [sx * a, sy * b, sx * c, sy * d, x + sx * e, y + sy * f];
}
export function drawCompositionLayer(context, layer, source, info) {
  context.save();
  try {
    context.setTransform(...(layer.transform ?? identity)); context.globalAlpha = layer.opacity ?? 1; context.globalCompositeOperation = 'source-over';
    if (layer.type === 'image') {
      context.beginPath(); context.rect(layer.x, layer.y, layer.width, layer.height); context.clip();
      context.setTransform(...multiplyCompositionAffine(layer.transform ?? identity, compositionImageTransform(info, layer))); context.drawImage(source, 0, 0); return;
    }
    if (layer.type === 'rect') { context.fillStyle = rgba(layer.color); context.fillRect(layer.x, layer.y, layer.width, layer.height); return; }
    if (layer.type === 'text') {
      if (typeof context.fillText !== 'function') throw imageFailure('UNSUPPORTED', 'Canvas text is unavailable');
      context.beginPath(); context.rect(layer.x, layer.y, layer.width, layer.height); context.clip();
      context.font = `${layer.fontSize}px sans-serif`; context.textBaseline = 'top'; context.textAlign = layer.align ?? 'left';
      context.fillStyle = rgba(layer.color);
      const x = layer.x + (layer.align === 'center' ? layer.width / 2 : layer.align === 'right' ? layer.width : 0);
      // No maxWidth parameter: it would silently squeeze glyphs instead of clipping.
      context.fillText(layer.text, x, layer.y); return;
    }
    context.lineWidth = layer.lineWidth; context.lineCap = 'round'; context.lineJoin = 'round';
    if (layer.strokeStyle !== undefined) {
      if (typeof context.setLineDash !== 'function') throw imageFailure('UNSUPPORTED', 'Canvas dash effects are unavailable');
      context.lineCap = layer.strokeStyle.lineCap; context.lineJoin = layer.strokeStyle.lineJoin; context.miterLimit = layer.strokeStyle.miterLimit; context.setLineDash(layer.strokeStyle.lineDash); context.lineDashOffset = layer.strokeStyle.dashOffset;
    }
    context.strokeStyle = context.fillStyle = rgba(layer.color); context.beginPath();
    if (layer.type === 'pathCommands') {
      if (['quadraticCurveTo','bezierCurveTo','closePath'].some(name => typeof context[name] !== 'function')) throw imageFailure('UNSUPPORTED', 'Canvas curves are unavailable');
      for (const command of layer.commands) {
        if (command.op === 'M') context.moveTo(command.x, command.y);
        else if (command.op === 'L') context.lineTo(command.x, command.y);
        else if (command.op === 'Q') context.quadraticCurveTo(command.cpx, command.cpy, command.x, command.y);
        else if (command.op === 'C') context.bezierCurveTo(command.cp1x, command.cp1y, command.cp2x, command.cp2y, command.x, command.y);
        else if (command.op === 'Z') context.closePath();
      }
      if (layer.fillRule !== undefined) { if (layer.fillRule !== 'nonzero' || typeof context.fill !== 'function') throw imageFailure('UNSUPPORTED', 'Only actual nonzero path fill is available'); context.fill(); }
      else context.stroke(); return;
    }
    const first = layer.points[0];
    if (layer.points.every(point => point.x === first.x && point.y === first.y) && layer.strokeStyle === undefined) { context.arc(first.x, first.y, layer.lineWidth / 2, 0, Math.PI * 2); context.fill(); }
    else { context.moveTo(first.x, first.y); for (const point of layer.points.slice(1)) context.lineTo(point.x, point.y); context.stroke(); }
  } finally { context.restore(); }
}
