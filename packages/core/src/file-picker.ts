import { MizarError, normalizeMizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';
import { chooseFileOptions as validateOptions, chooseFileResult as validateResult, filePickerIds } from './file-picker-validation.mjs';
import type { ChooseFileOptions, ChooseFileResult, MizarAdapter } from './types.ts';
import type { MapContextOwner } from './map-context.ts';
export { filePickerIds };
function validated<T>(work: () => T): T {
  try { return work(); } catch (error) {
    const code = (error as { code?: string })?.code;
    throw new MizarError(code === 'INVALID_ARGUMENT' || code === 'RESOURCE_EXHAUSTED' ? code : 'MEDIA_ERROR', String((error as Error)?.message ?? error));
  }
}
export function chooseFileOptions(input?: ChooseFileOptions) { return validated(() => validateOptions(input)); }
export function chooseFileResult(value: unknown, options: ReturnType<typeof chooseFileOptions>) { return validated(() => validateResult(value, options)); }

export function createFilePickerAPI(adapter: MizarAdapter | undefined) {
  let disposed = false; const cancels = new Set<() => void>(); const accepted = new Set<string>();
  const release = (value: unknown) => {
    const ids = filePickerIds(value).filter(id => !accepted.has(id));
    // Capture this adapter, never the replaceable global mz runtime.
    for (let start = 0; start < ids.length; start += 1000) {
      try { Promise.resolve(adapter?.releaseFiles?.({ ids: ids.slice(start, start + 1000) })).catch(() => {}); }
      catch { /* Preserve the original outcome; adapter disposal remains a cleanup backstop. */ }
    }
  };
  return {
    chooseFile(input?: ChooseFileOptions, owner?: MapContextOwner): Promise<ChooseFileResult> {
      const options = chooseFileOptions(input);
      if (disposed || options.signal?.aborted) return Promise.reject(new MizarError('CANCELLED', 'File selection was cancelled'));
      if (!adapter?.chooseFile || !adapter.releaseFiles) return Promise.reject(new MizarError('UNSUPPORTED', 'Owned file selection is unavailable'));
      const controller = createCancellationController();
      return new Promise((resolve, reject) => {
        let settled = false;
        let stopOwner: (() => void) | undefined;
        const cleanup = () => {
          clearTimeout(timer); cancels.delete(cancel); options.signal?.removeEventListener('abort', cancel);
          try { stopOwner?.(); } catch { /* Observer cleanup cannot change a file receipt. */ }
        };
        const fail = (error: unknown) => { if (settled) return; settled = true; cleanup(); reject(normalizeMizarError(error, 'MEDIA_ERROR', 'chooseFile')); controller.abort(error); };
        const cancel = () => fail(new MizarError('CANCELLED', 'File selection was cancelled'));
        const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'File selection timed out')), options.timeout);
        cancels.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
        try {
          stopOwner = owner?.onRetire(cancel);
          if (settled) { stopOwner?.(); return; }
          if (options.signal?.aborted || owner && !owner.active()) { cancel(); return; }
        } catch { cancel(); return; }
        Promise.resolve().then(() => settled ? undefined : adapter.chooseFile!({ ...options, signal: controller.signal })).then(value => {
          if (settled) { release(value); return; }
          try {
            if (owner && !owner.active()) { cancel(); release(value); return; }
            const result = chooseFileResult(value, options);
            if (result.files.some(file => accepted.has(file.id))) throw new MizarError('MEDIA_ERROR', 'Picker reused an already accepted file id');
            for (const file of result.files) accepted.add(file.id);
            settled = true; cleanup(); resolve(result);
          }
          catch (error) { release(value); fail(error); }
        }, fail);
      });
    },
    released(ids: string[]) { for (const id of ids) accepted.delete(id); },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...cancels]) cancel(); },
  };
}
