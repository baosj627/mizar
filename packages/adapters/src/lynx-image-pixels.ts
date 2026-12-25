import { MizarError } from '../../core/src/errors.ts';
import { imagePixelsOperations, snapshotReadImagePixels, snapshotWriteImagePixels, validateImagePixelCapabilities, validateReadImagePixels, validateWriteImagePixels, imagePixelBytesBase64, imagePixelFileId } from '../../core/src/image-pixels.ts';
import type { ImagePixelsPort, ImagePixelsReadInput, ImagePixelsWriteInput } from '../../core/src/image-pixels.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import { createLynxManagedFileWriter } from './lynx-managed-file.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge, RuntimeReply } from './shared.ts';
import type { ImageEditorPorts } from '../../core/src/image-editor-context.ts';

type Filter = NonNullable<ImageEditorPorts['filterImagePixels']>;
type FilterInput = Parameters<Filter>[0] & { signal?: AbortSignal };

const actualPending = new Set<object>();
type Job = { requestId: string; deadline: number; cancel(): void; cancelled: boolean };
const code = (error: unknown) => { const d = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined; return d && 'value' in d && ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'MEDIA_ERROR', 'SYSTEM_ERROR'].includes(d.value) ? d.value as 'MEDIA_ERROR' : 'MEDIA_ERROR'; };
/** Private raw bytes have a separate JS ownership set. They never become an
 * application's older managed file, upload source or album-save authority.
 */
export function createLynxImagePixels(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, ownedFiles: Set<string>): ImagePixelsPort & { filterImagePixels: Filter; capabilities(): Record<typeof imagePixelsOperations[number], boolean>; dispose(): void } {
  let disposed = false, sequence = 0, preparing = false; const pending = new Map<string, Job>(), privateRaw = new Set<string>();
  const generation = `pixel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const writer = createLynxManagedFileWriter(bridge, ready, operations, privateRaw), metadata = bridge?.invoke ? createBridgeCaller(bridge, 5000) : undefined;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'The exact pixel adapter retired'); };
  const available = (operation: typeof imagePixelsOperations[number] | 'filterImagePixels') => !disposed && !!bridge?.invoke && operations.has(operation)
    && (operation !== 'filterImagePixels' || operations.has('releaseFiles'))
    && (operation === 'getImagePixelCapabilities' || operations.has('cancelImagePixels'))
    && (operation !== 'writeImagePixels' || operations.has('writeManagedFile') && operations.has('releaseFiles'));
  const retireRaw = async (id: string) => {
    if (!privateRaw.has(id)) return;
    const result = await physicalCall('releaseFiles', { ids: [id] }, false);
    if (result !== null) throw new MizarError('MEDIA_ERROR', 'Private pixel raw-file retirement was not accepted');
    privateRaw.delete(id); // Unknown native input leases still prevent physical unlink.
  };
  const outputId = (value: unknown) => { const d = value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, 'id') : undefined; return d && 'value' in d ? imagePixelFileId(d.value) : undefined; };
  const releaseLateOutput = async (value: unknown) => { const id = outputId(value); if (id && !ownedFiles.has(id) && !privateRaw.has(id)) { await physicalCall('releaseFiles', { ids: [id] }, false); } };
  function physicalCall(operation: string, input: object, counted = true): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!bridge?.invoke) { reject(new MizarError('UNSUPPORTED', 'The captured native pixel bridge is absent')); return; }
      const token = {}; if (counted && actualPending.size >= 8) { reject(new MizarError('RESOURCE_EXHAUSTED', 'Actual pixel callbacks reached the process bound')); return; }
      if (counted) actualPending.add(token);
      let completed = false, abandoned = false;
      const callback = (packet: RuntimeReply) => {
        if (completed) return; completed = true; if (counted) actualPending.delete(token);
        try {
          const reply = sandboxFields(packet, ['data', 'error']);
          if (reply.error !== undefined && reply.error !== null) { const error = sandboxFields(reply.error, ['code', 'message']); throw new MizarError(code(error), 'Actual native pixel work or cleanup did not complete'); }
          if (!Object.prototype.hasOwnProperty.call(reply, 'data')) throw new MizarError('MEDIA_ERROR', 'Missing actual native pixel callback');
          if (abandoned && (operation === 'writeImagePixels' || operation === 'filterImagePixels')) { void releaseLateOutput(reply.data).catch(() => {}); return; }
          resolve(reply.data);
        } catch (error) { reject(error); }
      };
      try { bridge.invoke(operation, JSON.stringify(input), callback); }
      catch (error) {
        // A throwing provider might have started native work. Keep a counted
        // token until its actual callback; throwing is not an OS cleanup ACK.
        abandoned = true; reject(new MizarError(code(error), 'Native pixel dispatch threw; its completion is unknown'));
      }
    });
  }
  async function waitReady(deadline: number, signal?: AbortSignal) {
    let timer: ReturnType<typeof setTimeout> | undefined, abort: (() => void) | undefined;
    try { await Promise.race([ready, new Promise<void>((_resolve, reject) => { abort = () => reject(new MizarError('CANCELLED', 'Pixel readiness was cancelled')); signal?.addEventListener('abort', abort, { once: true }); if (signal?.aborted) abort(); timer = setTimeout(() => reject(new MizarError('TIMEOUT', 'Pixel readiness consumed its deadline')), Math.max(1, deadline - Date.now())); })]); }
    finally { if (timer !== undefined) clearTimeout(timer); if (abort) signal?.removeEventListener('abort', abort); }
    active(); if (signal?.aborted) throw new MizarError('CANCELLED', 'Pixel owner cancelled'); if (Date.now() >= deadline) throw new MizarError('TIMEOUT', 'Pixel dispatch deadline expired');
  }
  function run(operation: 'filterImagePixels', input: FilterInput): ReturnType<Filter>;
  function run(operation: 'readImagePixels', input: ImagePixelsReadInput): Promise<unknown>;
  function run(operation: 'writeImagePixels', input: ImagePixelsWriteInput): Promise<unknown>;
  async function run(...[operation, input]: ['readImagePixels', ImagePixelsReadInput] | ['writeImagePixels', ImagePixelsWriteInput] | ['filterImagePixels', FilterInput]) {
    active(); const deadline = Date.now() + input.timeout;
    await waitReady(deadline, input.signal); if (!available(operation)) throw new MizarError('UNSUPPORTED', 'Actual owned pixel operations/cleanup are not registered');
    if (pending.size) throw new MizarError('RESOURCE_EXHAUSTED', 'This adapter still owns actual pixel work or cleanup');
    const requestId = `${generation}-${++sequence}`;
    const job: Job = { requestId, deadline, cancelled: false, cancel() { if (job.cancelled) return; job.cancelled = true; try { bridge?.invoke?.('cancelImagePixels', JSON.stringify({ requestId }), () => undefined); } catch {} } };
    pending.set(requestId, job);
    const abort = () => job.cancel(), timer = setTimeout(abort, Math.max(1, deadline - Date.now())); input.signal?.addEventListener('abort', abort, { once: true });
    let rawId: string | undefined, output: unknown;
    const check = () => { active(); if (input.signal?.aborted || job.cancelled && Date.now() < deadline) throw new MizarError('CANCELLED', 'Pixel owner cancelled'); if (Date.now() >= deadline) throw new MizarError('TIMEOUT', 'Native pixel wait exceeded its original budget'); };
    try {
      check();
      if (operation === 'readImagePixels' || operation === 'filterImagePixels') {
        const options = input;
        if (!ownedFiles.has(options.fileId)) throw new MizarError('INVALID_ARGUMENT', 'Pixel source is foreign or released');
        const { signal: _signal, ...wire } = options;
        output = await physicalCall(operation, { ...wire, requestId, timeout: Math.max(1, deadline - Date.now()) });
        check(); if (!ownedFiles.has(options.fileId)) throw new MizarError('CANCELLED', 'Original pixel source was released');
        if (operation === 'filterImagePixels') {
          const { width, height } = input;
          const image = validateWriteImagePixels(output, width, height);
          if (ownedFiles.has(image.id) || privateRaw.has(image.id)) throw new MizarError('MEDIA_ERROR', 'Filter reused another file owner');
          ownedFiles.add(image.id);
          return image;
        }
        return output;
      }
      const options = input;
      const raw = await writer.writeManagedFile({ data: imagePixelBytesBase64(options), encoding: 'base64' }); rawId = raw.id; check();
      if (ownedFiles.has(rawId) || !privateRaw.has(rawId)) throw new MizarError('MEDIA_ERROR', 'Pixel staging reused another file owner');
      output = await physicalCall(operation, { fileId: rawId, width: options.width, height: options.height, rowStride: options.rowStride,
        pixelFormat: 'rgba8', alphaMode: 'straight', colorSpace: 'srgb', origin: 'top-left', requestId, timeout: Math.max(1, deadline - Date.now()) });
      check(); const image = validateWriteImagePixels(output, options.width, options.height);
      if (ownedFiles.has(image.id) || privateRaw.has(image.id) || image.id === rawId) throw new MizarError('MEDIA_ERROR', 'Pixel export did not return a new owned image');
      await retireRaw(rawId); rawId = undefined; check(); ownedFiles.add(image.id); return image;
    } catch (error) {
      if (output && (operation === 'writeImagePixels' || (operation === 'filterImagePixels' && outputId(output) !== input.fileId))) {
        try { await releaseLateOutput(output); } catch { /* Retain the original failure. */ }
      }
      throw error;
    } finally {
      clearTimeout(timer); input.signal?.removeEventListener('abort', abort);
      if (rawId) { try { await retireRaw(rawId); } catch { /* Native lease/journal retain the private raw obligation. */ } }
      if (operation === 'writeImagePixels') new Uint8Array(input.data).fill(0);
      pending.delete(requestId);
    }
  }
  return {
    async filterImagePixels(input) {
      active();
      if (preparing) throw new MizarError('RESOURCE_EXHAUSTED', 'A pixel job is already active');
      preparing = true;
      try { return await run('filterImagePixels', input); }
      finally { preparing = false; }
    },
    capabilities: () => Object.fromEntries(imagePixelsOperations.map(operation => [operation, available(operation)])) as Record<typeof imagePixelsOperations[number], boolean>,
    async getImagePixelCapabilities() { await ready; active(); if (!available('getImagePixelCapabilities')) throw new MizarError('UNSUPPORTED', 'Pixel metadata is not declared'); const value = validateImagePixelCapabilities(await metadata!.call('invoke', ['getImagePixelCapabilities', '{}'])); active(); const read = value.read && available('readImagePixels'), write = value.write && available('writeImagePixels'); return { ...value, available: read || write, read, write, supportedFormats: read ? value.supportedFormats : [] }; },
    async readImagePixels(input) { active(); if (preparing) throw new MizarError('RESOURCE_EXHAUSTED', 'This adapter retains pixel preparation or actual work'); preparing = true; try { const options = snapshotReadImagePixels(input), value = await run('readImagePixels', options); validateReadImagePixels(value, options.rect); return { ...sandboxFields(value, ['data', 'encoding', 'size', 'width', 'height', 'rowStride', 'pixelFormat', 'alphaMode', 'colorSpace', 'origin', 'source']) }; } finally { preparing = false; } },
    async writeImagePixels(input) { active(); if (preparing) throw new MizarError('RESOURCE_EXHAUSTED', 'This adapter retains pixel preparation or actual work'); preparing = true; try { return await run('writeImagePixels', snapshotWriteImagePixels(input)); } finally { preparing = false; } },
    dispose() { if (disposed) return; disposed = true; for (const job of pending.values()) job.cancel(); metadata?.dispose(); writer.dispose(); },
  };
}
