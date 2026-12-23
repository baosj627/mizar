import { MizarError } from '../../core/src/errors.ts';
import { clipboardFileId, clipboardImageOperations, validateClipboardImage, validateClipboardTypes } from '../../core/src/clipboard-images.ts';
import type { ClipboardImagesPort } from '../../core/src/clipboard-images.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';
export function createLynxClipboardImages(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, ownedFiles: Set<string>): ClipboardImagesPort & { capabilities(): Record<typeof clipboardImageOperations[number], boolean>; dispose(): void } {
  const caller = bridge ? createBridgeCaller(bridge, 5000) : undefined; let disposed = false;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Image clipboard adapter was retired'); };
  const available = (op: typeof clipboardImageOperations[number]) => !disposed && !!caller && operations.has(op) && (op !== 'getClipboardImage' || operations.has('releaseFiles'));
  const gate = async (op: typeof clipboardImageOperations[number]) => { await ready; active(); if (!available(op)) throw new MizarError('UNSUPPORTED', 'Host image clipboard operation is not declared'); };
  const releaseLate = (input: unknown) => { const d = input && typeof input === 'object' ? Object.getOwnPropertyDescriptor(input, 'image') : undefined; const id = d && 'value' in d ? clipboardFileId(d.value) : undefined; if (id && !ownedFiles.has(id)) { try { bridge?.invoke?.('releaseFiles', JSON.stringify({ ids: [id] }), () => undefined); } catch { /* Native teardown retains cleanup obligations. */ } } };
  return {
    capabilities: () => Object.fromEntries(clipboardImageOperations.map(op => [op, available(op)])) as Record<typeof clipboardImageOperations[number], boolean>,
    async getClipboardTypes() { await gate('getClipboardTypes'); const raw = await caller!.call('invoke', ['getClipboardTypes', '{}']); active(); return validateClipboardTypes(raw); },
    async getClipboardImage(input) {
      await gate('getClipboardImage'); const raw = await caller!.call('invoke', ['getClipboardImage', JSON.stringify(input)], input.timeout + 1000, releaseLate);
      try { active(); const value = validateClipboardImage(raw, input.maxBytes); if (value.image) { if (ownedFiles.has(value.image.id)) throw new MizarError('MEDIA_ERROR', 'Clipboard import reused an existing fileId'); ownedFiles.add(value.image.id); } return value; }
      catch (error) { releaseLate(raw); throw error; }
    },
    async setClipboardImage(input) { await gate('setClipboardImage'); if (!ownedFiles.has(input.fileId)) throw new MizarError('INVALID_ARGUMENT', 'Clipboard source is foreign or released'); const raw = await caller!.call('invoke', ['setClipboardImage', JSON.stringify(input)], 31000); active(); return raw; },
    dispose() { if (disposed) return; disposed = true; caller?.dispose(); },
  };
}
