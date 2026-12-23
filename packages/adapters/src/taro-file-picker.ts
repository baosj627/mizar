import { MizarError, normalizeMizarError } from '../../core/src/errors.ts';
import { chooseFileOptions, chooseFileResult } from '../../core/src/file-picker.ts';
import type { ChooseFileOptions, ChooseFileResult, ManagedFile } from '../../core/src/types.ts';
import type { TaroRuntime } from './taro.ts';
import { taroCaptureSessions as sessions } from './taro-capture.ts';

export function createTaroFilePicker(taro: TaroRuntime, registry: { register(file: Omit<ManagedFile, 'id'>, check: () => void): Promise<ManagedFile>; release(ids: string[]): Promise<void> }) {
  let disposed = false; const cancels = new Set<() => void>();
  const failure = (error: unknown) => {
    if (error && typeof (error as { code?: string }).code === 'string') return normalizeMizarError(error, 'MEDIA_ERROR', 'chooseFile');
    const message = String((error as { errMsg?: string })?.errMsg ?? error);
    return new MizarError(/cancel/i.test(message) ? 'CANCELLED' : /auth|deny|denied|permission/i.test(message) ? 'PERMISSION_DENIED' : /not support|not implemented/i.test(message) ? 'UNSUPPORTED' : 'MEDIA_ERROR', message);
  };
  return {
    async chooseFile(input?: ChooseFileOptions): Promise<ChooseFileResult> {
      const options = chooseFileOptions(input);
      if (disposed || options.signal?.aborted) throw new MizarError('CANCELLED', 'File selection was cancelled');
      if (typeof taro.chooseMessageFile !== 'function' || taro.canIUse?.('chooseMessageFile') !== true) throw new MizarError('UNSUPPORTED', 'This mini-program does not declare message-file selection');
      if (sessions.has(taro)) throw new MizarError('RESOURCE_EXHAUSTED', 'A file/media picker or scanner is already open');
      const token = {}; sessions.set(taro, token);
      return new Promise((resolve, reject) => {
        let settled = false;
        const cleanup = () => { clearTimeout(timer); cancels.delete(cancel); options.signal?.removeEventListener('abort', cancel); };
        const fail = (error: unknown) => { if (settled) return; settled = true; cleanup(); reject(failure(error)); };
        const cancel = () => fail(new MizarError('CANCELLED', 'File selection was cancelled; close the system picker to release its session'));
        const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'File selection timed out; the system picker may still be open')), options.timeout);
        const unlock = () => { if (sessions.get(taro) === token) sessions.delete(taro); };
        cancels.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
        if (options.signal?.aborted) { cancel(); unlock(); return; }
        const work = async () => {
          if (settled || disposed) return;
          // Official extension filtering works only with type:file, which hides
          // images/videos. Generic chooseFile keeps all types and verifies the
          // entire returned batch itself rather than silently excluding them.
          const value = await taro.chooseMessageFile!({ count: options.count, type: 'all' });
          if (settled || disposed) return; // Platform temp paths are never ours to unlink.
          const selected = chooseFileResult({ source: 'message', files: Array.isArray(value?.tempFiles) ? value.tempFiles.map((file, index) => file && ({ id: `pending-${index}`, path: file.path, size: file.size, name: file.name })) : undefined }, options);
          const files: ManagedFile[] = [];
          const check = () => { if (settled || disposed) throw new MizarError('CANCELLED', 'File ownership copy was cancelled'); };
          try {
            for (const file of selected.files) { check(); files.push(await registry.register(file, check)); }
            check(); return chooseFileResult({ files, source: 'message' }, options);
          } catch (error) { await registry.release(files.map(file => file.id)).catch(() => {}); throw error; }
        };
        // No abort task is exposed by chooseMessageFile. Hold the shared lock
        // through its real callback and all in-progress ownership copies.
        Promise.resolve().then(work).then(value => {
          unlock();
          if (settled) { if (value) void registry.release(value.files.map(file => file.id)).catch(() => {}); return; }
          settled = true; cleanup(); resolve(value!);
        }, error => { unlock(); fail(error); });
      });
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...cancels]) cancel(); },
  };
}
