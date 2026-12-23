import { imageFailure } from './image-codec.mjs';
import { snapshotComposition } from './image-composition.mjs';
const locks = new WeakMap();
/** Read-only metadata borrows the same actual Canvas owner as a codec.
 * Release only after the original host/context Promise actually settles. */
export function acquireImageTaskLease(owner) {
  if (!owner || !['object', 'function'].includes(typeof owner)) throw imageFailure('INVALID_ARGUMENT', 'An exact image-task owner is required');
  if (locks.has(owner)) throw imageFailure('RESOURCE_EXHAUSTED', 'The actual image Canvas owner is still borrowed');
  const token = {}; locks.set(owner, token); let released = false;
  return Object.freeze({ release() { if (released) return; released = true; if (locks.get(owner) === token) locks.delete(owner); } });
}
/** Cancellation settles the caller, never pretends to abort an OS decoder. */
export function createImageTaskRuntime(owner, work, release) {
  let disposed = false, sequence = 0; const pending = new Map();
  function runOwned(operation, input, onStarted, onEnded) {
    if (operation === 'composeImage') {
      try { const snapshot = snapshotComposition(input); const requestId = Object.getOwnPropertyDescriptor(input, 'requestId')?.value; input = { ...snapshot, ...(requestId === undefined ? {} : { requestId }) }; }
      catch (error) { return Promise.reject(error); }
    }
    if (disposed || input?.signal?.aborted) return Promise.reject(imageFailure('CANCELLED', 'Image processing cancelled'));
    if (operation !== 'composeImage' && (!input || typeof input.fileId !== 'string' || !input.fileId || input.fileId.length > 256)) return Promise.reject(imageFailure('INVALID_ARGUMENT', 'Image processing requires an owned fileId'));
    const timeout = input.timeout === undefined ? (operation === 'saveImageToPhotosAlbum' ? 120000 : 30000) : input.timeout;
    if (!Number.isInteger(timeout) || timeout < 1 || timeout > 600000) return Promise.reject(imageFailure('INVALID_ARGUMENT', 'Invalid image timeout'));
    if (input.signal !== undefined && (!input.signal || typeof input.signal.aborted !== 'boolean' || typeof input.signal.addEventListener !== 'function' || typeof input.signal.removeEventListener !== 'function') || input.requestId !== undefined && (typeof input.requestId !== 'string' || !input.requestId || input.requestId.length > 256)) return Promise.reject(imageFailure('INVALID_ARGUMENT', 'Invalid image cancellation options'));
    const producesFile = operation === 'compressImage' || operation === 'cropImage' || operation === 'composeImage';
    if (producesFile && (input.format !== undefined && !['jpeg', 'png'].includes(input.format) || input.quality !== undefined && (!Number.isInteger(input.quality) || input.quality < 1 || input.quality > 100) || ['maxWidth', 'maxHeight'].some(key => input[key] !== undefined && (!Number.isInteger(input[key]) || input[key] < 1 || input[key] > 8192)))) return Promise.reject(imageFailure('INVALID_ARGUMENT', 'Invalid image encoding options'));
    if (operation === 'cropImage' && !input.rect) return Promise.reject(imageFailure('INVALID_ARGUMENT', 'Crop requires a rectangle'));
    if (locks.has(owner)) return Promise.reject(imageFailure('RESOURCE_EXHAUSTED', 'Another image operation is still running'));
    const token = {}; locks.set(owner, token); const requestId = input.requestId ?? `image-${++sequence}`;
    const started = Date.now();
    onStarted?.();
    return new Promise((resolve, reject) => {
      let settled = false;
      const detach = () => { clearTimeout(timer); input.signal?.removeEventListener('abort', cancel); };
      const fail = cause => { if (settled) return; settled = true; detach(); reject(cause); };
      const cancel = () => fail(imageFailure('CANCELLED', 'Image processing cancelled'));
      // A successful caller can immediately start another task with this id
      // before the old promise chain reaches finally. Retire only this lease.
      const unlock = () => { if (pending.get(requestId) === cancel) pending.delete(requestId); if (locks.get(owner) === token) locks.delete(owner); };
      const timer = setTimeout(() => fail(imageFailure('TIMEOUT', 'Image processing timed out')), timeout);
      pending.set(requestId, cancel); input.signal?.addEventListener('abort', cancel, { once: true });
      const check = () => {
        if (!settled && Date.now() - started >= timeout) { const error = imageFailure('TIMEOUT', 'Image processing timed out'); fail(error); throw error; }
        if (settled || disposed || input.signal?.aborted) throw imageFailure('CANCELLED', 'Image processing cancelled');
      };
      Promise.resolve().then(() => { check(); return work(operation, { ...input, quality: input.quality ?? 80, format: input.format ?? 'jpeg', timeout }, check); }).then(async value => {
        try { check(); } catch (cause) { fail(cause); }
        if (settled) { if (producesFile) await release(value); return; }
        settled = true; detach(); unlock(); resolve(value);
      }, cause => { unlock(); fail(cause); }).catch(fail).finally(() => { detach(); unlock(); onEnded?.(); });
    });
  }
  // Internal owners may need the actual worker/decoder receipt in addition to
  // the caller's logically cancellable Promise. This callback is not an option
  // accepted from business payloads, and never releases an OS decoder early.
  function run(operation, input, onEnded) {
    let started = false;
    try {
      const result = runOwned(operation, input, () => { started = true; }, onEnded);
      if (!started && onEnded) void result.then(onEnded, onEnded);
      return result;
    } catch (failure) { onEnded?.(); throw failure; }
  }
  return { run, cancel(id) { pending.get(id)?.(); }, dispose() { disposed = true; for (const cancel of pending.values()) cancel(); } };
}
