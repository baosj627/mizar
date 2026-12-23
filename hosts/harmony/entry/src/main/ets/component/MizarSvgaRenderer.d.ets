import { Renderer } from '@tb-open/svga/src/main/ets/player/renderer';
import { MovieEntity } from 'libsvga.so';
export declare function installSvgaRendererCompatibility(renderer: Renderer): void;
export interface SvgaMatteBinding {restore():void;drawGroup(indices:number[],context:CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D,frame:number,width:number,height:number):void}
export declare function bindSvgaMatteRenderer(renderer:Renderer,movie:MovieEntity,drawFrame:(frame:number)=>void):SvgaMatteBinding;
