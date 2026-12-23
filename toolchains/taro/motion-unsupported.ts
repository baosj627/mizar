import { MizarError } from '../../packages/core/src/errors.ts';
import { navigationFields } from '../../packages/core/src/navigation-bar.ts';
import { motionId } from '../../packages/core/src/motion-options.ts';
import type { MotionContext, MotionContextOptions, MotionPort } from '../../packages/core/src/motion.ts';
export { motionId, snapshotMotionOptions } from '../../packages/core/src/motion-options.ts';
export type * from '../../packages/core/src/motion.ts';
/** WeChat has no admitted native animation ACK protocol. Preserve validation,
 * bound owner quota and disposal; do not include unused native run timers. */
export function createMotionAPI() {
  let disposed = false; const bindings = new Set<{ port: MotionPort; release(): void }>();
  return {
    createMotionContext(input: MotionContextOptions): MotionContext {
      const value = navigationFields(input, ['motionId']), id = motionId(value.motionId);
      if (disposed) throw new MizarError('CANCELLED', 'Motion runtime was retired');
      if ([...bindings].filter(row => row.port.active() && row.port.motionId === id).length > 1) throw new MizarError('INVALID_ARGUMENT', 'motionId is ambiguous across visible owners');
      throw new MizarError('UNSUPPORTED', 'No confirmed native motion provider exists in WeChat');
    },
    getCapabilities() { return { play: false, cancel: false }; },
    bind(port: MotionPort) {
      motionId(port.motionId); if (disposed) throw new MizarError('CANCELLED', 'Motion runtime was retired');
      if (bindings.size >= 128 || [...bindings].some(row => row.port.key === port.key && row.port.motionId === port.motionId)) throw new MizarError('RESOURCE_EXHAUSTED', 'Motion binding is duplicate or exceeds quota');
      const row = { port, release() { bindings.delete(row); } }; bindings.add(row); return row.release;
    },
    dispose() { if (disposed) return; disposed = true; bindings.clear(); },
  };
}
