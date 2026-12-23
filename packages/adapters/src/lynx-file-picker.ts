import { MizarError } from '../../core/src/errors.ts';
import { chooseFileOptions, chooseFileResult, filePickerIds } from '../../core/src/file-picker.ts';
import type { ChooseFileOptions, ChooseFileResult } from '../../core/src/types.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';

export function createLynxFilePicker(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, ownedFiles: Set<string>) {
  let disposed = false; let sequence = 0; const cancels = new Set<() => void>();
  const owner = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const caller = bridge ? createBridgeCaller(bridge, 5000) : undefined;
  const detached = (operation: string, payload: object) => { try { bridge?.invoke?.(operation, JSON.stringify(payload), () => undefined); } catch { /* Host destruction is the cleanup backstop. */ } };
  const releaseLate = (value: unknown) => {
    // A malformed packet must not revoke a previously accepted live resource.
    const ids = filePickerIds(value).filter(id => !ownedFiles.has(id));
    for (let start = 0; start < ids.length; start += 1000) detached('releaseFiles', { ids: ids.slice(start, start + 1000) });
  };
  return {
    async chooseFile(input?: ChooseFileOptions): Promise<ChooseFileResult> {
      const options = chooseFileOptions(input); await ready;
      if (disposed || options.signal?.aborted) throw new MizarError('CANCELLED', 'File selection was cancelled');
      if (!['chooseFile', 'releaseFiles', 'cancelCapture'].every(operation => operations.has(operation))) throw new MizarError('UNSUPPORTED', 'The host has not declared owned, cancellable file selection');
      return new Promise((resolve, reject) => {
        const requestId = `file-picker-${owner}-${++sequence}`; let settled = false;
        const cancelNative = () => detached('cancelCapture', { requestId });
        const cleanup = () => { clearTimeout(timer); cancels.delete(cancel); options.signal?.removeEventListener('abort', cancel); };
        const fail = (error: unknown) => { if (settled) return; settled = true; cleanup(); cancelNative(); reject(error); };
        const cancel = () => fail(new MizarError('CANCELLED', 'File selection was cancelled'));
        const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'File selection timed out')), options.timeout);
        cancels.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
        if (options.signal?.aborted) { cancel(); return; }
        const { signal: _signal, ...params } = options;
        caller!.call('invoke', ['chooseFile', JSON.stringify({ ...params, requestId })], options.timeout + 1000, releaseLate).then(value => {
          if (settled) { releaseLate(value); return; }
          try {
            const result = chooseFileResult(value, options);
            if (result.source !== 'system' || result.files.some(file => ownedFiles.has(file.id))) throw new MizarError('MEDIA_ERROR', 'System picker returned the wrong source or an already-owned id');
            for (const file of result.files) ownedFiles.add(file.id);
            settled = true; cleanup(); resolve(result);
          } catch (error) { releaseLate(value); fail(error); }
        }, fail);
      });
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...cancels]) cancel(); caller?.dispose(); },
  };
}
