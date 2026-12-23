import { MizarError } from '../../core/src/errors.ts';
import { documentShareOperations, openDocumentOptions, shareOptions, documentShareReceipt } from '../../core/src/document-share.ts';
import type { DocumentSharePort, OpenDocumentOptions, ShareOptions } from '../../core/src/document-share.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';
/** Native owns its physical UI/file lease after an early open acknowledgement. */
export function createLynxDocumentShare(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, ownedFiles: Pick<Set<string>, 'has'>): DocumentSharePort & { capabilities(): Record<'openDocument' | 'share', boolean>; dispose(): void } {
  const caller = bridge ? createBridgeCaller(bridge, 5000) : undefined;
  const owner = `handoff-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`, pending = new Map<string, () => void>(); let sequence = 0, disposed = false;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'System handoff owner was retired'); };
  const available = (operation: 'openDocument' | 'share') => !disposed && !!caller && operations.has(operation) && operations.has('cancelDocumentShare');
  const detached = (id: string) => { try { bridge?.invoke?.('cancelDocumentShare', JSON.stringify({ requestId: id }), () => undefined); } catch {} };
  const perform = async (operation: 'openDocument' | 'share', input: (OpenDocumentOptions | ShareOptions) & { timeout: number }) => {
    active();
    const options = operation === 'openDocument' ? openDocumentOptions(input) : shareOptions(input), deadline = Date.now() + options.timeout;
    if (options.signal?.aborted) throw new MizarError('CANCELLED', 'System handoff was cancelled');
    let readinessTimer: ReturnType<typeof setTimeout> | undefined;
    let cancelReady: (() => void) | undefined;
    const readinessId = `${owner}-ready-${++sequence}`;
    try {
      const readinessCancelled = new Promise<never>((_, reject) => { cancelReady = () => reject(new MizarError('CANCELLED', 'System handoff was cancelled')); pending.set(readinessId, cancelReady); options.signal?.addEventListener('abort', cancelReady, { once: true }); if (options.signal?.aborted) cancelReady(); });
      const readinessTimeout = new Promise<never>((_, reject) => { readinessTimer = setTimeout(() => reject(new MizarError('TIMEOUT', 'System handoff readiness timed out')), options.timeout); });
      await Promise.race([ready, readinessCancelled, readinessTimeout]);
    } finally { pending.delete(readinessId); if (readinessTimer !== undefined) clearTimeout(readinessTimer); if (cancelReady) options.signal?.removeEventListener('abort', cancelReady); }
    active(); if (!available(operation)) throw new MizarError('UNSUPPORTED', 'Host system handoff/cancellation is not declared');
    if (options.signal?.aborted) throw new MizarError('CANCELLED', 'System handoff was cancelled');
    const fileId = options.fileId ?? ('imageFileId' in options ? options.imageFileId : undefined);
    if (fileId && !ownedFiles.has(fileId)) throw new MizarError('INVALID_ARGUMENT', 'System handoff requires a live file owned by this runtime');
    const remaining = Math.ceil(deadline - Date.now()); if (remaining < 1) throw new MizarError('TIMEOUT', 'System handoff deadline expired');
    const requestId = `${owner}-${++sequence}`, { signal, ...wire } = options;
    let rejectCancelled: ((error: MizarError) => void) | undefined;
    const cancelled = new Promise<never>((_, reject) => { rejectCancelled = reject; });
    const cancel = () => { detached(requestId); rejectCancelled?.(new MizarError('CANCELLED', 'System handoff was cancelled')); };
    pending.set(requestId, cancel); signal?.addEventListener('abort', cancel, { once: true });
    try { if (signal?.aborted) { cancel(); return await cancelled; } const raw = await Promise.race([caller!.call('invoke', [operation, JSON.stringify({ ...wire, timeout: remaining, requestId })], remaining), cancelled]); active(); return documentShareReceipt(operation, raw); }
    catch (error) { detached(requestId); throw error; }
    finally { signal?.removeEventListener('abort', cancel); pending.delete(requestId); }
  };
  return { capabilities: () => Object.fromEntries(documentShareOperations.map(op => [op, available(op)])) as Record<'openDocument' | 'share', boolean>, openDocument: input => perform('openDocument', input), share: input => perform('share', input), dispose() { if (disposed) return; disposed = true; for (const cancel of [...pending.values()]) cancel(); caller?.dispose(); } };
}
