import { MizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';
import { snapshotComposition } from './image-composition.mjs';
import { sandboxFields } from './sandbox-files.mjs';
import { createCanvasPixelReader } from './canvas-read-pixels.ts';
import { createCanvasPixelWriter } from './canvas-write-pixels.ts';
import { lowerCanvasArc } from './canvas-arcs.ts';
import { snapshotCompositionStrokeStyle } from './composition-stroke-style.mjs';
import type { CanvasReadPixelsOptions, CanvasWritePixelsOptions, CanvasPixelReaderPorts } from './canvas-pixel-contract.ts';
import type { ImagePixelData } from './image-pixels.ts';
import type { CaptureOptions, ComposeImageOptions, ImageCompositionLayer, ManagedImage, MizarErrorCode } from './types.ts';
import type { CompositionAffine, CompositionPathCommand, CompositionStrokeStyle, ImageCompositionCapabilities } from './image-composition-features.ts';
import { requiredImageCompositionFeatures } from './image-composition-features.ts';
import { snapshotMeasureTextOptions } from './text-measurement.ts';
import type { CanvasMeasureTextOptions, MeasureTextMetrics, TextMeasurementRunner } from './text-measurement.ts';
export interface CanvasContextOptions { width: number; height: number; background?: string }
export interface CanvasContextCapabilities { mode: 'offscreen'; backend: 'owned-compositor'; fillRect: true; strokeRect: true; rect: true; drawImage: true; strokePath: true; pathFill: boolean; multipleContours: boolean; evenOddFill: boolean; measureText: boolean; globalAlpha: boolean; strokeStyle: boolean; exportImage: true; text: boolean; curves: boolean; arc: boolean; ellipse: boolean; readPixels: boolean; writePixels: boolean; pixelIO: boolean; transforms: boolean; maxLayers: 64; maxImages: 8; maxPathPoints: 4096 }
export type { CanvasReadPixelsOptions, CanvasWritePixelsOptions } from './canvas-pixel-contract.ts';
export interface CanvasContext {
  readonly width: number; readonly height: number;
  getCapabilities(): CanvasContextCapabilities;
  setFillStyle(color: string): void; setStrokeStyle(color: string): void; setLineWidth(width: number): void;
  setGlobalAlpha(alpha: number): void;
  setLineCap(value: 'butt' | 'round' | 'square'): void; setLineJoin(value: 'miter' | 'round' | 'bevel'): void;
  setMiterLimit(value: number): void; setLineDash(values: readonly number[]): void; setLineDashOffset(value: number): void;
  save(): void; restore(): void;
  setFontSize(size:number):void; setTextAlign(align:'left'|'center'|'right'):void;
  fillText(input:{text:string;x:number;y:number;width:number;height:number}):void;
  measureText(input: CanvasMeasureTextOptions): Promise<MeasureTextMetrics>;
  setTransform(a:number,b:number,c:number,d:number,e:number,f:number):void;
  transform(a:number,b:number,c:number,d:number,e:number,f:number):void;
  translate(x:number,y:number):void; scale(x:number,y:number):void; rotate(radians:number):void;
  fillRect(input: { x: number; y: number; width: number; height: number }): void;
  /** Strokes a closed rectangle without replacing or extending the current contour. */
  strokeRect(input: { x: number; y: number; width: number; height: number }): void;
  /** Appends a closed rectangle contour within the original command/point budgets. */
  rect(input: { x: number; y: number; width: number; height: number }): void;
  drawImage(input: { fileId: string; x: number; y: number; width: number; height: number; fit?: 'contain' | 'cover' | 'stretch' }): void;
  beginPath(): void; moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; closePath(): void; stroke(): void;
  /** Fills retained contours. New rules/subpaths require the actual optional fine capabilities at rasterization. */
  fill(rule?: 'nonzero' | 'evenodd'): void;
  quadraticCurveTo(cpx:number,cpy:number,x:number,y:number):void;
  bezierCurveTo(cp1x:number,cp1y:number,cp2x:number,cp2y:number,x:number,y:number):void;
  /** Adds a bounded arc using the original cubic path backend, then explicit stroke(). */
  arc(x:number,y:number,radius:number,startAngle:number,endAngle:number,anticlockwise?:boolean):void;
  ellipse(x:number,y:number,radiusX:number,radiusY:number,rotation:number,startAngle:number,endAngle:number,anticlockwise?:boolean):void;
  /** Clears this retained command buffer. It does not delete generated images or source files. */
  clear(): void;
  exportImage(options?: CaptureOptions & { format?: 'png' | 'jpeg'; quality?: number }): Promise<ManagedImage>;
  /** Reads this exact retained drawing through an owned temporary PNG and the actual native pixel backend. */
  readPixels(options?: CanvasReadPixelsOptions): Promise<ImagePixelData>;
  /** Overwrites untransformed pixel coordinates using the actual original native RGBA encoder. */
  writePixels(options: CanvasWritePixelsOptions): Promise<void>;
  dispose(): void;
}
interface Ports extends CanvasPixelReaderPorts { textMeasurements?: TextMeasurementRunner }
type Style = { fill: string; stroke: string; lineWidth: number; fontSize:number;align:'left'|'center'|'right';matrix:CompositionAffine;globalAlpha:number;strokeStyle?:Readonly<Required<CompositionStrokeStyle>> };
const identity:CompositionAffine=Object.freeze([1,0,0,1,0,0]);
const invalid = () => new MizarError('INVALID_ARGUMENT', 'Invalid bounded offscreen drawing command');
function color(value: unknown): string { if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/.test(value)) throw invalid(); return value.toUpperCase(); }
function fields(value: unknown, names: string[]) { try { return sandboxFields(value, names); } catch { throw invalid(); } }
function checked(input: unknown): ComposeImageOptions { try { return snapshotComposition(input) as unknown as ComposeImageOptions; } catch (error) { const d = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined; throw new MizarError(d && 'value' in d && d.value === 'RESOURCE_EXHAUSTED' ? 'RESOURCE_EXHAUSTED' : 'INVALID_ARGUMENT', 'Drawing command exceeds its explicit compositor bounds'); } }
/** Stateful, retained offscreen commands over the original three OS/H5/Taro
 * compositor. It is an explicit subset, not a claim of HTML Canvas2D parity.
 */
export function createCanvasContextFactory(ports: Ports, available: () => boolean, assertActive: () => void,features:()=>ImageCompositionCapabilities|undefined=()=>undefined) {
  let disposed = false; const contexts = new Set<CanvasContext>(), pixelOwned = new Set<string>(), pixelPaths = new Map<string, string>();
  return {
    available: () => !disposed && available(),
    createCanvasContext(input: CanvasContextOptions): CanvasContext {
      assertActive(); if (disposed) throw new MizarError('CANCELLED', 'Canvas factory was retired'); if (!available()) throw new MizarError('UNSUPPORTED', 'No actual owned image compositor');
      if (contexts.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'At most 32 retained canvas contexts per runtime');
      const raw = fields(input, ['width', 'height', 'background']), background = color(raw.background === undefined ? '#00000000' : raw.background);
      const blank = { type: 'rect' as const, x: 0, y: 0, width: raw.width, height: raw.height, color: '#00000000' };
      const initial = checked({ width: raw.width, height: raw.height, background, layers: [blank] }), width = initial.width, height = initial.height;
      let dead = false, busy = false, pixelHeld = false, style: Style = { fill: '#000000', stroke: '#000000', lineWidth: 1,fontSize:16,align:'left',matrix:identity,globalAlpha:1 }, layers: ImageCompositionLayer[] = [], path: { x: number; y: number }[] = [],commands:CompositionPathCommand[]=[],contours:{start:{x:number;y:number};closed:boolean}[]=[],curved=false,pathMatrix:CompositionAffine=identity,stacks: Style[] = [], cancellation: ReturnType<typeof createCancellationController> | undefined, pixelOwner: ReturnType<typeof createCancellationController> | undefined, exportOwner: ReturnType<typeof createCancellationController> | undefined, measureOwner: ReturnType<typeof createCancellationController> | undefined;
      const active = () => { assertActive(); if (dead || disposed) throw new MizarError('CANCELLED', 'This exact canvas context was retired'); };
      const mutable = () => { active(); if (busy) throw new MizarError('RESOURCE_EXHAUSTED', 'The actual export is still being awaited'); };
      const retainedLayers = () => { const raster = pixelWriter.base(); return raster ? [{ type: 'image' as const, fileId: raster.id, x: 0, y: 0, width, height, fit: 'stretch' as const }, ...layers] : layers; };
      const base = () => { const retained = retainedLayers(); return { width, height, background: pixelWriter.base() ? '#00000000' : background, layers: retained.length ? retained : [{ ...blank, width, height }] }; };
      const point = (x: unknown, y: unknown) => { if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > width || y > height) throw invalid(); return { x, y }; };
      const rectanglePoints = (input: unknown) => {
        const rect = fields(input, ['x', 'y', 'width', 'height']);
        const layer = checked({ width, height, layers: [{ type: 'rect', ...rect, color: '#000000' }] }).layers[0];
        if (!layer || layer.type !== 'rect') throw invalid();
        return [{ x: layer.x, y: layer.y }, { x: layer.x + layer.width, y: layer.y }, { x: layer.x + layer.width, y: layer.y + layer.height }, { x: layer.x, y: layer.y + layer.height }, { x: layer.x, y: layer.y }];
      };
      function append(value: unknown) { const snapshot = checked({ ...base(), layers: [...retainedLayers(), value] }); layers = [...snapshot.layers].slice(pixelWriter.base() ? 1 : 0); }
      const matrixFields=(matrix:CompositionAffine)=>matrix.some((value,index)=>value!==identity[index])?{transform:matrix}:{};
      const alphaFields=()=>style.globalAlpha===1?{}:{opacity:style.globalAlpha};
      const strokeFields=()=>style.strokeStyle?{strokeStyle:style.strokeStyle}:{};
      const changeStroke=(changes:CompositionStrokeStyle)=>{mutable();if(Object.values(changes).some(value=>value===undefined))throw invalid();try{style={...style,strokeStyle:snapshotCompositionStrokeStyle({...style.strokeStyle,...changes})};}catch{throw invalid();}};
      const setMatrix=(matrix:CompositionAffine)=>{mutable();if(path.length)throw new MizarError('UNSUPPORTED','One retained contour has one fixed transform; beginPath before changing it');checked({width,height,layers:[{type:'rect',x:0,y:0,width:1,height:1,color:'#000000',transform:matrix}]});style={...style,matrix:Object.freeze([...matrix]) as CompositionAffine};};
      const multiply=(outer:CompositionAffine,inner:CompositionAffine):CompositionAffine=>[outer[0]*inner[0]+outer[2]*inner[1],outer[1]*inner[0]+outer[3]*inner[1],outer[0]*inner[2]+outer[2]*inner[3],outer[1]*inner[2]+outer[3]*inner[3],outer[0]*inner[4]+outer[2]*inner[5]+outer[4],outer[1]*inner[4]+outer[3]*inner[5]+outer[5]];
      const retainedPath=(nextPath:typeof path,nextCommands:CompositionPathCommand[],nextContours:typeof contours,nextCurved:boolean,matrix:CompositionAffine)=>{
        if(nextPath.length>1024||nextContours.length>16||((nextCurved||nextContours.length>1)&&nextCommands.length>256))throw new MizarError('RESOURCE_EXHAUSTED','Retained path exceeds its original point/command or 16-contour bound');
        // Legacy line points were individually validated by point()/rect.
        // Do not repeatedly re-snapshot a 1024-point legacy polyline.
        if(nextCurved||nextContours.length>1)checked({width,height,layers:[{type:'pathCommands',commands:nextCommands,color:style.stroke,lineWidth:style.lineWidth,...matrixFields(matrix)}]});
        // Commit only after every point, command, contour and transform passed.
        path=nextPath;commands=nextCommands;contours=nextContours;curved=nextCurved;pathMatrix=matrix;
      };
      const openContours=()=>{const current=contours[contours.length-1];if(contours.length>1&&current?.closed)throw invalid();return contours.map((value,index)=>index===contours.length-1?{...value,closed:false}:value);};
      const curve=(command:CompositionPathCommand,end:{x:number;y:number})=>{mutable();if(!path.length)throw invalid();retainedPath([...path,end],[...commands,command],openContours(),true,pathMatrix);};
      const arcContour=(x:number,y:number,radiusX:number,radiusY:number,rotation:number,startAngle:number,endAngle:number,anticlockwise:boolean)=>{
        mutable();point(x,y);const nextContours=path.length?openContours():[];const contour=lowerCanvasArc(x,y,radiusX,radiusY,rotation,startAngle,endAngle,anticlockwise);
        // Only undo floating-point noise at the exact existing bounds. Genuine
        // off-canvas anchors or controls remain rejected, never clipped.
        const coordinate=(value:number,max:number)=>Math.abs(value)<1e-10?0:Math.abs(value-max)<1e-10?max:value;
        const start=point(coordinate(contour.start.x,width),coordinate(contour.start.y,height)), additions:CompositionPathCommand[]=[];
        const nextPath=[...path], matrix=path.length?pathMatrix:style.matrix, last=path[path.length-1];
        if(!last){additions.push({op:'M',...start});nextPath.push(start);nextContours.push({start,closed:false});}
        else if(last.x!==start.x||last.y!==start.y){additions.push({op:'L',...start});nextPath.push(start);}
        for(const entry of contour.curves){const first=point(coordinate(entry.cp1x,width),coordinate(entry.cp1y,height)),second=point(coordinate(entry.cp2x,width),coordinate(entry.cp2y,height)),end=point(coordinate(entry.x,width),coordinate(entry.y,height));additions.push({op:'C',cp1x:first.x,cp1y:first.y,cp2x:second.x,cp2y:second.y,...end});nextPath.push(end);}
        const nextCommands=[...commands,...additions];if(nextCommands.length>256||nextPath.length>1024)throw new MizarError('RESOURCE_EXHAUSTED','Arc exceeds the original retained contour budget');
        checked({width,height,layers:[{type:'pathCommands',commands:nextCommands,color:style.stroke,lineWidth:style.lineWidth,...matrixFields(matrix)}]});
        retainedPath(nextPath,nextCommands,nextContours,curved||contour.curves.length>0,matrix);
      };
      const finishPixel = (controller: ReturnType<typeof createCancellationController>) => {
        if (pixelOwner !== controller) return;
        pixelOwner = undefined;
        pixelHeld = false; busy = false; if (cancellation === controller) cancellation = undefined;
        if (dead) { if (pixelWriter.base()) pixelWriter.dispose(); else contexts.delete(context); }
      };
      const pixelSource = { width, height, ports, registry: { owned: pixelOwned, paths: pixelPaths }, mutable, assertActive: active,
        snapshot: (timeout: number) => checked({ ...base(), format: 'png', quality: 80, timeout }),
        begin(controller: ReturnType<typeof createCancellationController>) { if (busy) throw new MizarError('RESOURCE_EXHAUSTED', 'The exact Canvas already owns actual pixel/export work'); pixelOwner = controller; cancellation = controller; busy = true; pixelHeld = true; },
        finish: finishPixel,
        clearCancellation(controller: ReturnType<typeof createCancellationController>) { if (cancellation === controller) cancellation = undefined; },
      };
      const pixelReader = createCanvasPixelReader(pixelSource);
      const pixelWriter = createCanvasPixelWriter({ ...pixelSource,
        replaceDrawing() { active(); layers = []; },
        retireDrawing() { dead = true; layers = []; path = []; commands = []; contours=[]; stacks = []; },
      });
      const finishExport = (controller: ReturnType<typeof createCancellationController>) => { if (exportOwner !== controller) return; exportOwner = undefined; busy = false; if (dead) { if (pixelWriter.base()) pixelWriter.dispose(); else contexts.delete(context); } };
      const context: CanvasContext = {
        width, height,
        getCapabilities() { active();const known=features(); return { mode: 'offscreen', backend: 'owned-compositor', fillRect: true, strokeRect: true, rect: true, drawImage: true, strokePath: true, pathFill: known?.pathFill===true,multipleContours:known?.multipleContours===true,evenOddFill:known?.evenOddFill===true,measureText:ports.textMeasurements?.available()===true&&known?.measureText===true,globalAlpha:known?.globalAlpha===true,strokeStyle:known?.strokeStyle===true, exportImage: true, text: known?.text===true,curves:known?.pathCommands===true,arc:known?.pathCommands===true,ellipse:known?.pathCommands===true,readPixels: pixelReader.confirmed(),writePixels: pixelWriter.confirmed(),pixelIO: pixelReader.confirmed()&&pixelWriter.confirmed(), transforms: known?.transform===true, maxLayers: 64, maxImages: 8, maxPathPoints: 4096 }; },
        setFillStyle(value) { mutable(); style = { ...style, fill: color(value) }; },
        setStrokeStyle(value) { mutable(); style = { ...style, stroke: color(value) }; },
        setLineWidth(value) { mutable(); if (typeof value !== 'number' || !Number.isFinite(value) || value < .5 || value > 64) throw invalid(); style = { ...style, lineWidth: value }; },
        setGlobalAlpha(value) { mutable(); if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>1)throw invalid();style={...style,globalAlpha:value}; },
        setLineCap(value){changeStroke({lineCap:value});},setLineJoin(value){changeStroke({lineJoin:value});},setMiterLimit(value){changeStroke({miterLimit:value});},setLineDash(value){changeStroke({lineDash:value});},setLineDashOffset(value){changeStroke({dashOffset:value});},
        setFontSize(value){mutable();if(typeof value!=='number'||!Number.isFinite(value)||value<1||value>256)throw invalid();style={...style,fontSize:value};},
        setTextAlign(value){mutable();if(!['left','center','right'].includes(value))throw invalid();style={...style,align:value};},
        fillText(input){mutable();const value=fields(input,['text','x','y','width','height']);append({type:'text',...value,fontSize:style.fontSize,align:style.align,fontFamily:'system',color:style.fill,...matrixFields(style.matrix),...alphaFields()});},
        async measureText(input){const started=Date.now();mutable();const raw=fields(input,['text','timeout','signal']),options=snapshotMeasureTextOptions({...raw,fontSize:style.fontSize,fontFamily:'system'});if(!ports.textMeasurements)throw new MizarError('UNSUPPORTED','No actual asynchronous text worker');return ports.textMeasurements.run(options,{deadline:started+options.timeout,lifecycle:{assertActive:active,begin(controller){mutable();measureOwner=controller;cancellation=controller;busy=true;},finish(controller){if(measureOwner!==controller)return;measureOwner=undefined;if(cancellation===controller)cancellation=undefined;busy=false;if(dead){if(pixelWriter.base())pixelWriter.dispose();else contexts.delete(context);}}}});},
        setTransform(a,b,c,d,e,f){setMatrix([a,b,c,d,e,f]);},
        transform(a,b,c,d,e,f){const incoming:CompositionAffine=[a,b,c,d,e,f];checked({width,height,layers:[{type:'rect',x:0,y:0,width:1,height:1,color:'#000000',transform:incoming}]});setMatrix(multiply(style.matrix,incoming));},
        translate(x,y){context.transform(1,0,0,1,x,y);},scale(x,y){context.transform(x,0,0,y,0,0);},
        rotate(radians){if(typeof radians!=='number'||!Number.isFinite(radians)||Math.abs(radians)>8192)throw invalid();const cosine=Math.cos(radians),sine=Math.sin(radians);context.transform(cosine,sine,-sine,cosine,0,0);},
        save() { mutable(); if (stacks.length >= 16) throw new MizarError('RESOURCE_EXHAUSTED', 'Canvas style stack is bounded to 16'); stacks.push({ ...style }); },
        restore() { mutable(); const previous = stacks[stacks.length - 1]; if (!previous) throw invalid(); stacks.pop(); style = previous; },
        fillRect(input) { mutable(); const rect = fields(input, ['x', 'y', 'width', 'height']); append({ type: 'rect', ...rect, color: style.fill,...matrixFields(style.matrix),...alphaFields() }); },
        strokeRect(input) { mutable(); append({ type: 'path', points: rectanglePoints(input), color: style.stroke, lineWidth: style.lineWidth, ...matrixFields(style.matrix),...alphaFields(),...strokeFields() }); },
        rect(input) { mutable();const points=rectanglePoints(input),newCommands=points.map((value,index):CompositionPathCommand=>path.length&&index===points.length-1?{op:'Z'}:{op:index===0?'M':'L',...value});retainedPath([...path,...points],[...commands,...newCommands],[...contours,{start:points[0]!,closed:true}],curved,path.length?pathMatrix:style.matrix); },
        drawImage(input) { mutable(); const image = fields(input, ['fileId', 'x', 'y', 'width', 'height', 'fit']); append({ type: 'image', ...image,...matrixFields(style.matrix),...alphaFields() }); },
        beginPath() { mutable(); path = [];commands=[];contours=[];curved=false;pathMatrix=style.matrix; },
        moveTo(x, y) { mutable();const value=point(x,y);retainedPath([...path,value],[...commands,{op:'M',...value}],[...contours,{start:value,closed:false}],curved,path.length?pathMatrix:style.matrix); },
        lineTo(x, y) { mutable(); if (!path.length) throw invalid();const value=point(x,y);retainedPath([...path,value],[...commands,{op:'L',...value}],openContours(),curved,pathMatrix); },
        quadraticCurveTo(cpx,cpy,x,y){const control=point(cpx,cpy),end=point(x,y);curve({op:'Q',cpx:control.x,cpy:control.y,...end},end);},
        bezierCurveTo(cp1x,cp1y,cp2x,cp2y,x,y){const first=point(cp1x,cp1y),second=point(cp2x,cp2y),end=point(x,y);curve({op:'C',cp1x:first.x,cp1y:first.y,cp2x:second.x,cp2y:second.y,...end},end);},
        arc(x,y,radius,startAngle,endAngle,anticlockwise=false){arcContour(x,y,radius,radius,0,startAngle,endAngle,anticlockwise);},
        ellipse(x,y,radiusX,radiusY,rotation,startAngle,endAngle,anticlockwise=false){arcContour(x,y,radiusX,radiusY,rotation,startAngle,endAngle,anticlockwise);},
        closePath() { mutable(); if (!path.length) throw invalid();const current=contours[contours.length-1]!;if(current.closed)return;const first=current.start,last=path[path.length-1]!,different=first.x!==last.x||first.y!==last.y;const nextCommands=contours.length>1?[...commands,{op:'Z' as const}]:different?[...commands,{op:'L' as const,...first}]:commands;retainedPath(different?[...path,{...first}]:path,nextCommands,contours.map((value,index)=>index===contours.length-1?{...value,closed:true}:value),curved,pathMatrix); },
        stroke() { mutable(); if (!path.length) throw invalid(); append(curved||contours.length>1?{type:'pathCommands',commands,color:style.stroke,lineWidth:style.lineWidth,...matrixFields(pathMatrix),...alphaFields(),...strokeFields()}:{ type: 'path', points: path.map(value => ({ ...value })), color: style.stroke, lineWidth: style.lineWidth,...matrixFields(pathMatrix),...alphaFields(),...strokeFields() }); },
        fill(rule = 'nonzero') { mutable(); if (!path.length || !['nonzero','evenodd'].includes(rule)) throw invalid(); if (commands.length > 256) throw new MizarError('RESOURCE_EXHAUSTED', 'A filled retained contour is bounded to the original 256 curve commands'); append({ type: 'pathCommands', commands, color: style.fill, lineWidth: style.lineWidth, fillRule: rule, ...matrixFields(pathMatrix),...alphaFields() }); },
        clear() { mutable(); layers = []; path = [];commands=[];contours=[];curved=false;stacks = []; pixelWriter.clear(); },
        async exportImage(input = {}) {
          const started = Date.now();
          active(); if (busy) throw new MizarError('RESOURCE_EXHAUSTED', 'Only one export may await this retained context');
          const controller = createCancellationController(); cancellation = controller; exportOwner = controller; busy = true;
          let snapshot: ComposeImageOptions;
          try { const options = fields(input, ['timeout', 'signal', 'format', 'quality']); snapshot = checked({ ...base(), ...options }); active(); }
          catch (error) { if (cancellation === controller) cancellation = undefined; finishExport(controller); throw error; }
          const signal = snapshot.signal;
          let actual:Promise<ManagedImage|undefined>|undefined,dispatched=false,delivered=false,cleanupPending:Promise<void>|undefined;
          const releaseLate=(image:ManagedImage)=>{const work=Promise.resolve().then(()=>ports.releaseFiles({ids:[image.id]}));cleanupPending=work;return work;};
          const cancel = () => controller.abort();
          try {
            signal?.addEventListener('abort', cancel, { once: true }); if (signal?.aborted) cancel();
            if (controller.signal.aborted) throw new MizarError('CANCELLED', 'Canvas export was cancelled before dispatch');
            const deadline = started + (snapshot.timeout ?? 30000);
            const result = await new Promise<ManagedImage>((resolve, reject) => {
              let settled = false;
              const cleanup = () => { clearTimeout(timer); controller.signal.removeEventListener('abort', abort); };
              const fail = (code: 'TIMEOUT' | 'CANCELLED') => { if (settled) return; settled = true; cleanup(); reject(new MizarError(code, 'Canvas waiting budget ended; original compositor retains its physical obligations')); controller.abort(); };
              const abort = () => fail('CANCELLED'), timer = setTimeout(() => fail('TIMEOUT'), Math.max(1, deadline - Date.now()));
              controller.signal.addEventListener('abort', abort, { once: true });
              actual=Promise.resolve().then(async () => {
                const remaining = deadline - Date.now(); if (!settled && remaining <= 0) fail('TIMEOUT');
                if (settled) return undefined;
                active();const requires=requiredImageCompositionFeatures(snapshot.layers);
                if(Object.values(requires).some(Boolean)){if(!ports.getImageCompositionCapabilities)throw new MizarError('UNSUPPORTED','No actual advanced compositor declaration');const known=await ports.getImageCompositionCapabilities();if(Object.entries(requires).some(([feature,needed])=>needed&&known[feature as keyof typeof requires]!==true))throw new MizarError('UNSUPPORTED','This actual compositor does not support the retained feature');}
                if(!settled&&Date.now()>=deadline)fail('TIMEOUT');if(settled)return undefined;active();dispatched=true; return ports.composeImage({ ...snapshot, timeout:Math.max(1,deadline-Date.now()), signal: controller.signal });
              });
              actual.then(image => {
                if (!settled && Date.now() >= deadline) fail('TIMEOUT');
                if (!image) return;
                if (settled) { void releaseLate(image).catch(() => {}); return; }
                settled = true; cleanup(); resolve(image);
              }, error => { if (settled) return; settled = true; cleanup(); reject(error); });
            });
            try { active(); if (controller.signal.aborted) throw new MizarError('CANCELLED', 'Canvas export was cancelled'); }
            catch (error) { try { await releaseLate(result); } catch { /* Original runtime owns remaining cleanup; the command slot stays occupied. */ } throw error; }
            // Returned image belongs to the caller, not to the command buffer.
            delivered=true;
            return result;
          } catch (error) { const code = error instanceof MizarError ? error.code : 'MEDIA_ERROR'; throw new MizarError(code as MizarErrorCode, 'Owned offscreen export did not complete'); }
          finally {
            try { signal?.removeEventListener('abort', cancel); } catch { /* Caller signal cannot prevent disposal. */ } if (cancellation === controller) cancellation = undefined;
            if(!actual||delivered&&!cleanupPending)finishExport(controller);
            else void actual.then(async()=>{await cleanupPending;finishExport(controller);},error=>{
              // A provider timeout/cancel/media failure is not physical OS
              // retirement. Do not export again through this exact context.
              const code=error instanceof MizarError?error.code:undefined;
              if(!dispatched||code&&['INVALID_ARGUMENT','UNSUPPORTED','NOT_INITIALIZED','PERMISSION_DENIED','RESOURCE_EXHAUSTED'].includes(code))finishExport(controller);
            }).catch(()=>{});
          }
        },
        readPixels: pixelReader.readPixels,
        writePixels: pixelWriter.writePixels,
        dispose() { if (dead) return; dead = true; cancellation?.abort(); layers = []; path = []; commands = []; contours=[]; stacks = []; if (!busy) pixelWriter.dispose(); if (!busy && !pixelHeld && !pixelWriter.base()) contexts.delete(context); },
      };
      contexts.add(context); return Object.freeze(context);
    },
    dispose() { if (disposed) return; disposed = true; for (const context of [...contexts]) context.dispose(); },
  };
}
