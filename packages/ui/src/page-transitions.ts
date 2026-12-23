import { MizarError } from '../../core/src/errors.ts';
import { createMotionAPI } from '../../core/src/motion.ts';
import type { MotionPort } from '../../core/src/motion.ts';
import { sandboxFields, sandboxUtf8Size } from '../../core/src/sandbox-files.mjs';

export interface ShellPageTransitionPort extends Omit<MotionPort, 'motionId' | 'key'> { pageKey: string }
export interface ShellPageTransitionOptions { pageKey: string; kind: 'fade' | 'slide'; duration: number }
export interface ShellPageTransitionReceipt { completed: true; pageKey: string; kind: 'fade' | 'slide'; source: 'lynx-ui'; timestamp: number }

/** Explicit current-page entrance only. It never replaces route/OS navigation,
 * and completion is the existing matching renderer animation event. */
export function createShellPageTransitions() {
  const motion = createMotionAPI(), entries = new Map<string, { id: string; port: ShellPageTransitionPort; release(): void }>();
  let disposed = false, sequence = 0;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Page transition owner was disposed'); };
  return {
    capabilities(): { play: boolean; kinds: ('fade' | 'slide')[]; source: 'lynx-ui' | null } {
      const present = !disposed && [...entries.values()].some(entry => { try { return entry.port.active() && entry.port.available(); } catch { return false; } });
      return { play: present, kinds: present ? ['fade', 'slide'] : [], source: present ? 'lynx-ui' : null };
    },
    async play(input: ShellPageTransitionOptions): Promise<ShellPageTransitionReceipt> {
      active(); let options: ShellPageTransitionOptions;
      try {
        const value = sandboxFields(input, ['pageKey', 'kind', 'duration']);
        if (typeof value.pageKey !== 'string' || !value.pageKey || sandboxUtf8Size(value.pageKey) > 256 || /[\u0000-\u001f\u007f-\u009f]/.test(value.pageKey) || value.kind !== 'fade' && value.kind !== 'slide' || !Number.isInteger(value.duration) || (value.duration as number) < 1 || (value.duration as number) > 1000) throw 0;
        options = { pageKey: value.pageKey, kind: value.kind, duration: value.duration as number };
      } catch { throw new MizarError('INVALID_ARGUMENT', 'Explicit page entrance requires a page owner, fade/slide and duration 1..1000 ms'); }
      const entry = entries.get(options.pageKey);
      if (!entry || !entry.port.active() || !entry.port.available()) throw new MizarError('UNSUPPORTED', 'The visible page has no confirmed transition renderer');
      const context = motion.createMotionContext({ motionId: entry.id });
      try {
        const receipt = await context.play({ keyframes: options.kind === 'slide' ? [{ offset: 0, opacity: 0, translateX: 20 }, { offset: 1, opacity: 1, translateX: 0 }] : [{ offset: 0, opacity: 0 }, { offset: 1, opacity: 1 }], duration: options.duration, easing: 'ease-out' });
        active(); if (!entry.port.active() || entries.get(options.pageKey) !== entry) throw new MizarError('CANCELLED', 'The page transition owner was retired');
        return { completed: true, pageKey: options.pageKey, kind: options.kind, source: 'lynx-ui', timestamp: receipt.timestamp };
      } finally { context.dispose(); }
    },
    bind(port: ShellPageTransitionPort) {
      active(); if (entries.has(port.pageKey)) throw new MizarError('RESOURCE_EXHAUSTED', 'A page already owns its transition surface');
      const id = `shell-page-motion-${++sequence}`, entry = { id, port, release() {} };
      const releaseMotion = motion.bind({ ...port, motionId: id, key: port.pageKey });
      let alive = true; entry.release = () => { if (!alive) return; alive = false; releaseMotion(); if (entries.get(port.pageKey) === entry) entries.delete(port.pageKey); };
      entries.set(port.pageKey, entry); return entry.release;
    },
    dispose() { if (disposed) return; disposed = true; motion.dispose(); for (const entry of [...entries.values()]) entry.release(); entries.clear(); },
  };
}
export type ShellPageTransitions = ReturnType<typeof createShellPageTransitions>;
