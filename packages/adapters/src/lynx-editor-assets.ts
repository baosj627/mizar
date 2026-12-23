import { MizarError } from '../../core/src/errors.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import { editorAssetIds, editorImageAsset } from '../../core/src/editor-assets.ts';
import type { EditorAssetPort } from '../../core/src/editor-asset-port.ts';
import type { MizarRuntimeBridge } from './shared.ts';

const actions = ['prepareEditorImage', 'bindEditorImages', 'releaseEditorImages'];
/** Keep original native ACKs observable after retirement; logical cancellation
 * must not refund native file/decoder/stream leases or discard a late image. */
export function createLynxEditorAssets(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, declared: Set<string>, files: Set<string>): EditorAssetPort & { dispose(): void } {
  let disposed = false;
  const owned = new Set<string>(), released = new Set<string>();
  const available = () => !disposed && typeof bridge?.invoke === 'function' && actions.every(action => declared.has(action));
  const cancelled = () => new MizarError('CANCELLED', 'The original editor image adapter retired');
  const unknown = () => new MizarError('MEDIA_ERROR', 'Original editor image dispatch or physical acknowledgement is unknown');
  const invoke = (action: string, value: unknown): Promise<unknown> => new Promise((resolve, reject) => {
    if (typeof bridge?.invoke !== 'function' || !actions.every(name => declared.has(name))) { reject(new MizarError('UNSUPPORTED', 'Immutable editor images are not registered')); return; }
    let settled = false;
    try { bridge.invoke(action, JSON.stringify(value), raw => {
      if (settled) return; settled = true;
      try {
        const packet = sandboxFields(raw, ['data', 'error']);
        if (packet.error !== undefined) {
          const failure = sandboxFields(packet.error, ['code', 'message']);
          if (typeof failure.code !== 'string' || !['UNSUPPORTED','INVALID_ARGUMENT','RESOURCE_EXHAUSTED','MEDIA_ERROR','SYSTEM_ERROR','CANCELLED','TIMEOUT'].includes(failure.code)) throw unknown();
          throw new MizarError(failure.code as 'MEDIA_ERROR', 'Owned editor image operation failed');
        }
        if (!Object.prototype.hasOwnProperty.call(packet, 'data')) throw unknown();
        resolve(packet.data);
      } catch (error) { reject(error instanceof MizarError ? error : unknown()); }
    }); } catch { reject(unknown()); }
  });
  const owns = (ids: string[]) => { if (ids.some(id => !owned.has(id) && !released.has(id))) throw new MizarError('INVALID_ARGUMENT', 'Editor image IDs must belong to this exact adapter'); };
  return {
    editorAssetAvailable: available,
    async prepareEditorImage(input) {
      const wire = sandboxFields(input, ['requestId', 'fileId']);
      if (Object.keys(wire).length !== 2 || typeof wire.requestId !== 'string' || !/^[A-Za-z0-9._:-]{1,256}$/.test(wire.requestId) || typeof wire.fileId !== 'string') throw new MizarError('INVALID_ARGUMENT', 'Exact editor and owned file identities are required');
      if (disposed) throw cancelled(); await ready;
      if (disposed) throw cancelled();
      if (!available()) throw new MizarError('UNSUPPORTED', 'Immutable editor image port is unavailable');
      if (!files.has(wire.fileId)) throw new MizarError('INVALID_ARGUMENT', 'Only a currently owned source may become an editor image');
      if (owned.size + released.size >= 256) throw new MizarError('RESOURCE_EXHAUSTED', 'Original editor image identity budget exhausted');
      const raw = sandboxFields(await invoke('prepareEditorImage', wire), ['assetId', 'mimeType', 'size', 'width', 'height']);
      const value = editorImageAsset({ ...raw, alt: '' }, true);
      if (owned.has(value.assetId) || released.has(value.assetId)) throw unknown();
      owned.add(value.assetId);
      // Even after dispose, deliver the exact late identity to core so it can
      // release it after the original editing window's real close barrier.
      return raw;
    },
    async bindEditorImages(input) {
      const wire = sandboxFields(input, ['requestId', 'assetIds']);
      if (Object.keys(wire).length !== 2 || typeof wire.requestId !== 'string' || !/^[A-Za-z0-9._:-]{1,256}$/.test(wire.requestId)) throw new MizarError('INVALID_ARGUMENT', 'Exact editor identity is required');
      const ids = editorAssetIds(wire.assetIds); owns(ids);
      if (disposed) throw cancelled(); await ready; if (disposed) throw cancelled();
      return invoke('bindEditorImages', { requestId: wire.requestId, assetIds: ids });
    },
    releaseEditorImages(input) {
      const wire = sandboxFields(input, ['assetIds']);
      if (Object.keys(wire).length !== 1) return Promise.reject(new MizarError('INVALID_ARGUMENT', 'Only exact editor image IDs may be released'));
      const ids = editorAssetIds(wire.assetIds); owns(ids);
      return invoke('releaseEditorImages', { assetIds: ids }).then(raw => {
        const result = sandboxFields(raw, ['released']);
        if (Object.keys(result).length !== 1 || result.released !== true) throw unknown();
        ids.forEach(id => { owned.delete(id); released.add(id); });
        return result;
      });
    },
    dispose() { disposed = true; /* Original release transport remains live. */ },
  };
}
