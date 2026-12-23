import { common } from '@kit.AbilityKit';
import { accessibility } from '@kit.AccessibilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { util } from '@kit.ArkTS';

interface AccessibilityArgs { text?: string }
interface AnnouncementReceipt { dispatched: boolean }
export interface AccessibilitySnapshot {
  screenReaderEnabled: boolean | null; accessibilityEnabled: boolean | null; touchExplorationEnabled: boolean | null;
  spokenFeedbackEnabled: boolean | null; fontScale: number | null; source: string; timestamp: number;
}
export class MizarAccessibilityError extends Error {
  code: string;
  constructor(code: string) { super('Accessibility operation unavailable.'); this.code = code; }
}
function bool(read: () => boolean): boolean | null { try { const value = read(); return typeof value === 'boolean' ? value : null; } catch (_) { return null; } }
function announcement(args: AccessibilityArgs): string {
  if (Object.keys(args).length !== 1 || typeof args.text !== 'string' || args.text.length < 1 || args.text.length > 1024 || !args.text.trim() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(args.text)) throw new MizarAccessibilityError('INVALID_ARGUMENT');
  for (let index = 0; index < args.text.length; index++) {
    const c = args.text.charCodeAt(index);
    if (c >= 0xD800 && c <= 0xDBFF) { const low = args.text.charCodeAt(++index); if (!(low >= 0xDC00 && low <= 0xDFFF)) throw new MizarAccessibilityError('INVALID_ARGUMENT'); }
    else if (c >= 0xDC00 && c <= 0xDFFF) throw new MizarAccessibilityError('INVALID_ARGUMENT');
  }
  if (new util.TextEncoder().encodeInto(args.text).length > 4096) throw new MizarAccessibilityError('INVALID_ARGUMENT');
  return args.text;
}
export class MizarAccessibility {
  static readonly operations: string[] = ['getAccessibilityInfo', 'announceForAccessibility'];
  private context: common.UIAbilityContext;
  private fontScale: () => Promise<number | null>;
  private disposed: boolean = false;
  private generation: number = 0;
  private pending: number = 0;
  constructor(context: common.UIAbilityContext, fontScale: () => Promise<number | null>) { this.context = context; this.fontScale = fontScale; }
  availableOperations(): string[] { return this.disposed ? [] : ['getAccessibilityInfo'].concat(typeof accessibility.sendAccessibilityEvent === 'function' ? ['announceForAccessibility'] : []); }
  async invoke(action: string, json: string): Promise<Object | null> {
    if (this.disposed) throw new MizarAccessibilityError('CANCELLED');
    let args: AccessibilityArgs;
    if (typeof json !== 'string' || json.length > 8192) throw new MizarAccessibilityError('INVALID_ARGUMENT');
    try { args = JSON.parse(json) as AccessibilityArgs; } catch (_) { throw new MizarAccessibilityError('INVALID_ARGUMENT'); }
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new MizarAccessibilityError('INVALID_ARGUMENT');
    if (action === 'getAccessibilityInfo') {
      if (Object.keys(args).length) throw new MizarAccessibilityError('INVALID_ARGUMENT');
      const generation = this.generation;
      const reader = bool((): boolean => accessibility.isScreenReaderOpenSync());
      const enabled = bool((): boolean => accessibility.isOpenAccessibilitySync());
      const touch = bool((): boolean => accessibility.isOpenTouchGuideSync());
      let scale: number | null = null;
      try { const value = await this.fontScale(); if (typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 10) scale = value; } catch (_) { /* Keep unavailable preference null, not a default 1.0. */ }
      if (this.disposed || generation !== this.generation) throw new MizarAccessibilityError('CANCELLED');
      const snapshot: AccessibilitySnapshot = { screenReaderEnabled: reader, accessibilityEnabled: enabled, touchExplorationEnabled: touch,
        spokenFeedbackEnabled: null, fontScale: scale, source: 'harmony-accessibility', timestamp: Date.now() }; return snapshot;
    }
    if (action !== 'announceForAccessibility') throw new MizarAccessibilityError('UNSUPPORTED');
    const text = announcement(args);
    if (AppStorage.get<boolean>('mizarLocationForeground') !== true) throw new MizarAccessibilityError('CANCELLED');
    if (bool((): boolean => accessibility.isScreenReaderOpenSync()) !== true || typeof accessibility.sendAccessibilityEvent !== 'function') throw new MizarAccessibilityError('UNSUPPORTED');
    const bundle = this.context.applicationInfo.name;
    if (typeof bundle !== 'string' || !bundle || bundle.length > 256) throw new MizarAccessibilityError('UNSUPPORTED');
    if (this.pending >= 4) throw new MizarAccessibilityError('RESOURCE_EXHAUSTED');
    this.pending++; const generation = this.generation;
    try {
      const event = new accessibility.EventInfo('announceForAccessibility', bundle, 'common'); event.textAnnouncedForAccessibility = text;
      await accessibility.sendAccessibilityEvent(event);
      if (this.disposed || generation !== this.generation) throw new MizarAccessibilityError('CANCELLED');
      const receipt: AnnouncementReceipt = { dispatched: true };
      return receipt; // Request acceptance only; never reading/delivery/finish proof.
    } catch (error) {
      if (error instanceof MizarAccessibilityError) throw error;
      const code = (error as BusinessError).code;
      throw new MizarAccessibilityError(code === 201 ? 'PERMISSION_DENIED' : code === 801 ? 'UNSUPPORTED' : 'SYSTEM_ERROR');
    } finally { this.pending--; }
  }
  background(): void { this.generation++; }
  dispose(): void { this.disposed = true; this.generation++; }
}
