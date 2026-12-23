import { MizarError } from './errors.ts';
import { sandboxUtf8Size } from './sandbox-files.mjs';
import { webViewFields } from './webview-context-validation.mjs';

export const MAX_EDITOR_ASSET_BYTES = 8 * 1024 * 1024;
export const MAX_EDITOR_ASSET_EDGE = 4096;
export const MAX_EDITOR_ASSET_PIXELS = 16 * 1024 * 1024;
/** Opaque immutable snapshot in this runtime's editor pool. No source path,
 * external URL or image bytes enter the document message transport. */
export interface EditorImageAsset { assetId: string; mimeType: 'image/png' | 'image/jpeg'; size: number; width: number; height: number; alt: string }
export function editorImageAsset(input: unknown, output = false): EditorImageAsset {
  const fail = (): never => { throw new MizarError(output ? 'SYSTEM_ERROR' : 'INVALID_ARGUMENT', 'Invalid immutable editor image asset'); };
  try {
    const raw = webViewFields(input, ['assetId', 'mimeType', 'size', 'width', 'height', 'alt'], output);
    if (Object.keys(raw).length !== 6 || typeof raw.assetId !== 'string' || !/^editor-asset-[a-f0-9]{32}$/.test(raw.assetId) ||
        !['image/png', 'image/jpeg'].includes(raw.mimeType as string) || !Number.isSafeInteger(raw.size) || Number(raw.size) < 1 || Number(raw.size) > MAX_EDITOR_ASSET_BYTES ||
        !Number.isSafeInteger(raw.width) || !Number.isSafeInteger(raw.height) || Number(raw.width) < 1 || Number(raw.height) < 1 || Number(raw.width) > MAX_EDITOR_ASSET_EDGE || Number(raw.height) > MAX_EDITOR_ASSET_EDGE || Number(raw.width) * Number(raw.height) > MAX_EDITOR_ASSET_PIXELS ||
        typeof raw.alt !== 'string' || /[\u0000-\u001f\u007f-\u009f]/.test(raw.alt) || sandboxUtf8Size(raw.alt) > 256) return fail();
    return Object.freeze({ assetId: raw.assetId, mimeType: raw.mimeType as EditorImageAsset['mimeType'], size: Number(raw.size), width: Number(raw.width), height: Number(raw.height), alt: raw.alt });
  } catch { return fail(); }
}
export function editorAssetIds(input: unknown): string[] {
  if (!Array.isArray(input) || input.length > 8 || Reflect.ownKeys(input).length !== input.length + 1) throw new MizarError('INVALID_ARGUMENT', 'At most eight exact editor asset IDs are accepted');
  const result: string[] = [];
  for (let n = 0; n < input.length; n++) {
    const property = Object.getOwnPropertyDescriptor(input, String(n));
    if (!property || !('value' in property) || typeof property.value !== 'string' || !/^editor-asset-[a-f0-9]{32}$/.test(property.value) || result.includes(property.value)) throw new MizarError('INVALID_ARGUMENT', 'Invalid or duplicate editor asset ID');
    result.push(property.value);
  }
  return result;
}
