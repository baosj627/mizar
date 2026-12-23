import { MizarError } from './errors.ts';
import { navigationFields } from './navigation-bar.ts';
export interface MotionKeyframe { offset?: number; opacity?: number; translateX?: number; translateY?: number; scale?: number; scaleX?: number; scaleY?: number; rotate?: number; rotateX?: number; rotateY?: number; skewX?: number; skewY?: number; backgroundColor?: string }
export type MotionProperty = Exclude<keyof MotionKeyframe, 'offset'>;
export interface MotionCapabilities { play: boolean; cancel: boolean; properties?: readonly MotionProperty[] }
export interface MotionOptions { keyframes: MotionKeyframe[]; duration: number; easing?: 'linear' | 'ease' | 'ease-in' | 'ease-out' | 'ease-in-out'; direction?: 'normal' | 'reverse'; iterations?: number }
export interface MotionContextOptions { motionId: string }
export const legacyProperties: readonly MotionProperty[] = ['opacity', 'translateX', 'translateY', 'scale', 'rotate'];
export const allProperties: readonly MotionProperty[] = [...legacyProperties, 'scaleX', 'scaleY', 'backgroundColor', 'rotateX', 'rotateY', 'skewX', 'skewY'];
export function motionId(input: unknown) { if (typeof input !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,95}$/.test(input)) throw new MizarError('INVALID_ARGUMENT', 'motionId must be a portable logical identifier'); return input; }
export function snapshotMotionOptions(input: unknown): MotionOptions {
  const value = navigationFields(input, ['keyframes', 'duration', 'easing', 'direction', 'iterations']);
  if (!Array.isArray(value.keyframes) || value.keyframes.length < 2 || value.keyframes.length > 32 || typeof value.duration !== 'number' || !Number.isInteger(value.duration) || value.duration < 1 || value.duration > 10000 || value.iterations !== undefined && (!Number.isInteger(value.iterations) || (value.iterations as number) < 1 || (value.iterations as number) > 10) || value.duration * (value.iterations as number ?? 1) > 20000 || value.easing !== undefined && !['linear', 'ease', 'ease-in', 'ease-out', 'ease-in-out'].includes(value.easing as string) || value.direction !== undefined && !['normal', 'reverse'].includes(value.direction as string)) throw new MizarError('INVALID_ARGUMENT', 'Motion requires 2..32 bounded keyframes and finite timing');
  const keyframes: MotionKeyframe[] = []; let properties = '';
  for (let index = 0; index < value.keyframes.length; index++) { const descriptor = Object.getOwnPropertyDescriptor(value.keyframes, String(index)); if (!descriptor || !('value' in descriptor)) throw new MizarError('INVALID_ARGUMENT', 'Motion keyframe arrays cannot contain holes or getters'); const frame = navigationFields(descriptor.value, ['offset', ...allProperties]); const current = Object.keys(frame).filter(key => key !== 'offset').sort().join(','); if (!current || index && current !== properties || frame.scale !== undefined && (frame.scaleX !== undefined || frame.scaleY !== undefined)) throw new MizarError('INVALID_ARGUMENT', 'Every motion keyframe must define the same nonconflicting properties'); properties = current;
    for (const [key, field] of Object.entries(frame)) {
      if (key === 'backgroundColor') { if (typeof field !== 'string' || !/^#[a-fA-F0-9]{6}$/.test(field)) throw new MizarError('INVALID_ARGUMENT', 'Motion backgroundColor must be an opaque six-digit color'); frame[key] = field.toLowerCase(); continue; }
      if (typeof field !== 'number' || !Number.isFinite(field) || key === 'offset' && (field < 0 || field > 1) || key === 'opacity' && (field < 0 || field > 1) || ['scale', 'scaleX', 'scaleY'].includes(key) && (field < .01 || field > 100) || ['translateX', 'translateY', 'rotate'].includes(key) && Math.abs(field) > 10000 || ['rotateX', 'rotateY'].includes(key) && Math.abs(field) > 360 || ['skewX', 'skewY'].includes(key) && Math.abs(field) > 60) throw new MizarError('INVALID_ARGUMENT', 'Motion properties must be finite bounded numbers');
    }
    keyframes.push({ ...frame, offset: frame.offset as number | undefined ?? index / (value.keyframes.length - 1) });
  }
  if (keyframes[0]!.offset !== 0 || keyframes[keyframes.length - 1]!.offset !== 1 || keyframes.some((frame, index) => index > 0 && frame.offset! <= keyframes[index - 1]!.offset!)) throw new MizarError('INVALID_ARGUMENT', 'Motion offsets must strictly increase from 0 to 1');
  return { keyframes, duration: value.duration, easing: value.easing as MotionOptions['easing'] ?? 'linear', direction: value.direction as MotionOptions['direction'] ?? 'normal', iterations: value.iterations as number | undefined ?? 1 };
}
