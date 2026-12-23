import { MizarError } from '../../core/src/errors.ts';
import { chooseMediaOptions, chooseMediaResult, mediaIds, scanCodeOptions, scanCodeResult } from '../../core/src/capture.ts';
import type { ChooseMediaOptions, ChooseMediaResult, ScanCodeOptions, ScanCodeResult } from '../../core/src/types.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';

export function createLynxCapture(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, ownedFiles: Set<string>) {
  let disposed = false; let sequence = 0;
  const owner = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const caller = bridge ? createBridgeCaller(bridge, 5000) : undefined;
  const cancels = new Set<() => void>();
  const detached = (operation: string, payload: object) => { try { bridge?.invoke?.(operation, JSON.stringify(payload), () => undefined); } catch { /* Native destroy is the cleanup backstop. */ } };
  const late = (value: unknown) => { const ids = mediaIds(value); if (ids.length) detached('releaseMedia', { ids }); };
  async function run(input: ChooseMediaOptions | ScanCodeOptions | undefined, scan: boolean) {
    const options = scan ? scanCodeOptions(input as ScanCodeOptions) : chooseMediaOptions(input as ChooseMediaOptions);
    await ready;
    if (disposed || options.signal?.aborted) throw new MizarError('CANCELLED', 'Capture was cancelled');
    const media = options as ChooseMediaOptions;
    const video = !scan && media.sourceType?.length === 1 && media.sourceType[0] === 'camera'
      && media.mediaType?.length === 1 && media.mediaType[0] === 'video';
    const operation = scan ? 'scanCode' : video ? 'captureVideo' : 'chooseMedia';
    if (!operations.has(operation)) throw new MizarError('UNSUPPORTED', `${operation} is not declared by this host`);
    if (video && (!operations.has('chooseMedia') || !operations.has('cancelCapture') || !operations.has('releaseFiles'))) throw new MizarError('UNSUPPORTED', 'Camera video requires declared media selection, cancellation and owned-file release support');
    return new Promise<ChooseMediaResult | ScanCodeResult>((resolve, reject) => {
      const requestId = `capture-${owner}-${++sequence}`; let settled = false;
      const cancelNative = () => { if (operations.has('cancelCapture')) detached('cancelCapture', { requestId }); };
      const cleanup = () => { clearTimeout(timer); cancels.delete(cancel); options.signal?.removeEventListener('abort', cancel); };
      const fail = (error: unknown) => { if (settled) return; settled = true; cleanup(); cancelNative(); reject(error); };
      const cancel = () => fail(new MizarError('CANCELLED', 'Capture was cancelled'));
      const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Capture timed out')), options.timeout);
      cancels.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
      if (options.signal?.aborted) { cancel(); return; }
      const { signal: _signal, timeout, ...params } = options;
      // v2 album-only hosts remain compatible; absence of cancelCapture is not
      // a claim that their OS picker can be force-dismissed.
      const payload = operations.has('cancelCapture') ? { ...params, timeout, requestId } : params;
      caller!.call('invoke', [operation, JSON.stringify(payload)], timeout + 1000, scan ? undefined : late).then(value => {
        if (settled) { if (!scan) late(value); cancelNative(); return; }
        try {
          const result = scan ? scanCodeResult(value, options as ScanCodeOptions) : chooseMediaResult(value, options as ChooseMediaOptions);
          if (!scan) for (const id of mediaIds(result)) ownedFiles.add(id);
          settled = true; cleanup(); resolve(result);
        } catch (error) { if (!scan) late(value); fail(error); }
      }, fail);
    });
  }
  return {
    chooseMedia: (options?: ChooseMediaOptions) => run(options, false) as Promise<ChooseMediaResult>,
    scanCode: (options?: ScanCodeOptions) => run(options, true) as Promise<ScanCodeResult>,
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...cancels]) cancel(); caller?.dispose(); },
  };
}
