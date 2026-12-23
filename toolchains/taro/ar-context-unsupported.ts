import { MizarError } from '../../packages/core/src/errors.ts';
import { snapshotAROptions } from '../../packages/core/src/ar-context-options.ts';
export { snapshotAROptions } from '../../packages/core/src/ar-context-options.ts';
/** An iOS system window is not WeChat XRFrame. Do not package ARKit state
 * machines or claim an unregistered mini-program hardware backend. */
export function createOwnedARFactory(_port: unknown, assertActive: () => void) {
  let disposed = false;
  const unavailable = () => { assertActive(); throw new MizarError(disposed ? 'CANCELLED' : 'UNSUPPORTED', 'No system AR window is registered on this target'); };
  return { async getARCapabilities() { unavailable(); }, async createARContext(input: unknown = {}) { snapshotAROptions(input); unavailable(); }, dispose() { disposed = true; } };
}
