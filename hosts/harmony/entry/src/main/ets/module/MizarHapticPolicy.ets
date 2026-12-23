export interface SemanticFeedbackArgs { type?: string }

/** Strict native semantic-to-public-preset mapping, with no impact fallback. */
export class MizarHapticPolicy {
  static valid(action: string, args: SemanticFeedbackArgs): boolean {
    if (!args || typeof args !== 'object' || Array.isArray(args)) return false;
    const keys = Object.keys(args);
    if (action === 'selectionFeedback') return keys.length === 0;
    return action === 'notificationFeedback' && keys.length === 1 && keys[0] === 'type' &&
      typeof args.type === 'string' && ['success', 'warning', 'error'].includes(args.type);
  }
  static effect(action: string, type?: string): string | null {
    // SDK EffectId.EFFECT_CLOCK_TIMER is the system's discrete timer selection
    // effect, not the existing soft/light impact. Notice presets are API18+.
    if (action === 'selectionFeedback' && type === undefined) return 'haptic.clock.timer';
    if (action !== 'notificationFeedback') return null;
    if (type === 'success') return 'haptic.notice.success';
    if (type === 'warning') return 'haptic.notice.warning';
    if (type === 'error') return 'haptic.notice.fail';
    return null;
  }
}
