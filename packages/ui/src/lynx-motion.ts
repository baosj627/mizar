import { MizarError } from '../../core/src/errors.ts';
import type { MotionOptions, MotionProperty, MotionSignal } from '../../core/src/motion.ts';
import { queryLynxRects } from './primitives/scroll-query.ts';
import { uiRect } from './use-ui-measurement.ts';
interface Query { select(id: string): { animate(value: { id: string; effect: { keyframes: Record<string, number | string>[]; options: Record<string, unknown> } }): Query; cancelAnimation(ids: string[]): Query }; exec(): void }
declare const lynx: { createSelectorQuery?(): Query } | undefined;
// Harmony's real SelectorQuery/native keyframe/ArkUI event chain is checked
// against the pinned HAR, not inferred from a platform string or a JS timer.
// Admission still requires both methods; play/cancel success requires the
// original target's measured geometry and matching native animation_name ACK.
export function canUseNativeMotion(id: string, platform: string | undefined) { try { if (__MIZAR_TARGET__ !== 'lynx' || platform !== 'android' && platform !== 'ios' && platform !== 'harmony' || typeof lynx === 'undefined' || !lynx.createSelectorQuery) return false; const node = lynx.createSelectorQuery().select('#' + id); return typeof node.animate === 'function' && typeof node.cancelAnimation === 'function'; } catch { return false; } }
export function nativeMotionProperties(id: string, platform: string | undefined): MotionProperty[] {
  if (!canUseNativeMotion(id, platform)) return [];
  // The pinned native keyframe parsers have actual X/Y rotation animators.
  // Only iOS keeps shear in its complete CA transform keyframes. Android's
  // transform reader parses skew but its animator does not apply it; Harmony
  // 4.0 skips skew/background-color. Never certify ignored fields via end ACK.
  const values: MotionProperty[] = ['opacity', 'translateX', 'translateY', 'scale', 'rotate', 'scaleX', 'scaleY', 'rotateX', 'rotateY'];
  if (platform === 'android' || platform === 'ios') values.push('backgroundColor');
  if (platform === 'ios') values.push('skewX', 'skewY');
  return values;
}
export async function startNativeMotion(id: string, name: string, options: MotionOptions, signal: MotionSignal) {
  const boxes = await queryLynxRects([id], signal); const rect = uiRect(boxes[0]); if (signal.cancelled) throw new MizarError('CANCELLED', 'Motion measurement was cancelled'); if (rect.width <= 0 || rect.height <= 0) throw new MizarError('UNSUPPORTED', 'Motion target has no actual render geometry');
  const keyframes = options.keyframes.map(frame => {
    const value: Record<string, number | string> = { offset: frame.offset! };
    if (frame.opacity !== undefined) value.opacity = frame.opacity;
    if (frame.backgroundColor !== undefined) value['background-color'] = frame.backgroundColor;
    if (['translateX', 'translateY', 'scale', 'scaleX', 'scaleY', 'rotate', 'rotateX', 'rotateY', 'skewX', 'skewY'].some(key => frame[key as keyof typeof frame] !== undefined)) {
      const scale = frame.scaleX !== undefined || frame.scaleY !== undefined ? `scaleX(${frame.scaleX ?? 1}) scaleY(${frame.scaleY ?? 1})` : `scale(${frame.scale ?? 1})`;
      // Preserve legacy frame text byte-for-byte. Extra transforms have an
      // explicit order; shear axes are sequential, not simultaneous skew(x,y).
      let transform = `translate(${frame.translateX ?? 0}px,${frame.translateY ?? 0}px) ${scale} rotate(${frame.rotate ?? 0}deg)`;
      if (frame.rotateX !== undefined) transform += ` rotateX(${frame.rotateX}deg)`;
      if (frame.rotateY !== undefined) transform += ` rotateY(${frame.rotateY}deg)`;
      if (frame.skewX !== undefined) transform += ` skewX(${frame.skewX}deg)`;
      if (frame.skewY !== undefined) transform += ` skewY(${frame.skewY}deg)`;
      value.transform = transform;
    }
    return value;
  });
  if (!lynx?.createSelectorQuery) throw new MizarError('UNSUPPORTED', 'Native motion query is unavailable');
  const query = lynx.createSelectorQuery().select('#' + id).animate({ id: name, effect: { keyframes, options: { duration: options.duration, easing: options.easing, direction: options.direction, iterations: options.iterations, fill: 'none' } } }); if (signal.cancelled) throw new MizarError('CANCELLED', 'Motion target was retired'); signal.didDispatch(); query.exec();
}
export function cancelNativeMotion(id: string, name: string) { try { if (!lynx?.createSelectorQuery) return false; lynx.createSelectorQuery().select('#' + id).cancelAnimation([name]).exec(); return true; } catch { return false; } }
