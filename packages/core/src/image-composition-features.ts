import type { ImageCompositionLayer } from './types.ts';
import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';

/** Pixel-space affine matrix: x'=a*x+c*y+e, y'=b*x+d*y+f. */
export type CompositionAffine = readonly [number, number, number, number, number, number];
export interface CompositionStrokeStyle { lineCap?: 'butt' | 'round' | 'square'; lineJoin?: 'miter' | 'round' | 'bevel'; miterLimit?: number; lineDash?: readonly number[]; dashOffset?: number }
export interface TextCompositionLayer {
  type: 'text'; text: string; x: number; y: number; width: number; height: number;
  fontSize: number; color: string; align?: 'left' | 'center' | 'right'; fontFamily?: 'system';
  transform?: CompositionAffine; opacity?: number;
}
export type CompositionPathCommand =
  | { op: 'M' | 'L'; x: number; y: number }
  | { op: 'Q'; cpx: number; cpy: number; x: number; y: number }
  | { op: 'C'; cp1x: number; cp1y: number; cp2x: number; cp2y: number; x: number; y: number }
  | { op: 'Z' };
export interface PathCommandCompositionLayer {
  type: 'pathCommands'; commands: readonly CompositionPathCommand[]; color: string; lineWidth: number;
  /** Absent preserves stroke. Filled subpaths close implicitly; evenodd needs an exact fine receipt. */
  fillRule?: 'nonzero' | 'evenodd';
  strokeStyle?: CompositionStrokeStyle;
  transform?: CompositionAffine; opacity?: number;
}
export type ExtendedImageCompositionLayer = (ImageCompositionLayer & { transform?: CompositionAffine }) | TextCompositionLayer | PathCommandCompositionLayer;
export interface ImageCompositionCapabilities {
  version: 1; rect: boolean; image: boolean; path: boolean; text: boolean; pathCommands: boolean; transform: boolean;
  /** Old hosts omit this field; omission does not grant path-fill support. */
  pathFill?: boolean;
  /** Omission preserves old version-1 providers without granting these new path features. */
  multipleContours?: boolean; evenOddFill?: boolean;
  /** Separate actual worker protocol, not inferred from text drawing. */
  measureText?: boolean;
  globalAlpha?: boolean; strokeStyle?: boolean;
  registeredFonts: false; coordinateSpace: 'image-pixels'; maxLayers: 64; maxTextLength: 1024; maxPathCommands: 1024;
}
export interface ImageCompositionFeaturePort { getImageCompositionCapabilities?(): Promise<unknown> }
export interface ImageCompositionFeatureAPI { getImageCompositionCapabilities(): Promise<ImageCompositionCapabilities> }
export function validateImageCompositionCapabilities(input: unknown): ImageCompositionCapabilities {
  const keys = ['version', 'rect', 'image', 'path', 'text', 'pathCommands', 'transform', 'registeredFonts', 'coordinateSpace', 'maxLayers', 'maxTextLength', 'maxPathCommands'];
  let raw: Record<string, unknown>;
  try { raw = sandboxFields(input, [...keys, 'pathFill', 'multipleContours', 'evenOddFill', 'measureText', 'globalAlpha', 'strokeStyle']); } catch { throw new MizarError('MEDIA_ERROR', 'Malformed composition capability receipt'); }
  if (keys.some(key => !Object.prototype.hasOwnProperty.call(raw, key)) || raw.version !== 1 || raw.registeredFonts !== false || raw.coordinateSpace !== 'image-pixels' || raw.maxLayers !== 64 || raw.maxTextLength !== 1024 || raw.maxPathCommands !== 1024 || ['rect', 'image', 'path', 'text', 'pathCommands', 'transform'].some(key => typeof raw[key] !== 'boolean') || ['pathFill', 'multipleContours', 'evenOddFill', 'measureText', 'globalAlpha', 'strokeStyle'].some(key => Object.prototype.hasOwnProperty.call(raw, key) && typeof raw[key] !== 'boolean') || raw.pathFill === true && raw.pathCommands !== true || raw.multipleContours === true && raw.pathCommands !== true || raw.evenOddFill === true && raw.pathFill !== true || raw.strokeStyle === true && raw.path !== true) throw new MizarError('MEDIA_ERROR', 'Malformed composition capability receipt');
  const optional: { pathFill?: boolean; multipleContours?: boolean; evenOddFill?: boolean; measureText?: boolean; globalAlpha?: boolean; strokeStyle?: boolean } = {};
  for (const key of ['pathFill', 'multipleContours', 'evenOddFill', 'measureText', 'globalAlpha', 'strokeStyle'] as const) if (Object.prototype.hasOwnProperty.call(raw, key)) optional[key] = raw[key] as boolean;
  return Object.freeze({ version: 1, rect: raw.rect as boolean, image: raw.image as boolean, path: raw.path as boolean, text: raw.text as boolean, pathCommands: raw.pathCommands as boolean, transform: raw.transform as boolean, ...optional, registeredFonts: false, coordinateSpace: 'image-pixels', maxLayers: 64, maxTextLength: 1024, maxPathCommands: 1024 });
}

/** Same exact admission for direct composition and all Canvas raster paths. */
export function requiredImageCompositionFeatures(layers: readonly ImageCompositionLayer[]) {
  return {
    text: layers.some(layer => layer.type === 'text'),
    pathCommands: layers.some(layer => layer.type === 'pathCommands'),
    pathFill: layers.some(layer => layer.type === 'pathCommands' && layer.fillRule !== undefined),
    multipleContours: layers.some(layer => layer.type === 'pathCommands' && layer.commands.filter(command => command.op === 'M').length > 1),
    evenOddFill: layers.some(layer => layer.type === 'pathCommands' && layer.fillRule === 'evenodd'),
    globalAlpha: layers.some(layer => layer.opacity !== undefined),
    strokeStyle: layers.some(layer => (layer.type === 'path' || layer.type === 'pathCommands') && layer.strokeStyle !== undefined),
    transform: layers.some(layer => layer.transform !== undefined),
  };
}
