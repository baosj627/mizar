import { MizarError } from '../../core/src/errors.ts';
import { sandboxBase64Size, sandboxFields, sandboxUtf8Size } from '../../core/src/sandbox-files.mjs';
import type { ManagedFile } from '../../core/src/types.ts';

/** Private byte-registration wire; it does not grant arbitrary path authority. */
export function managedFileWriteInput(input: unknown): { data: string; encoding: 'base64'; size: number } {
  try {
    const value = sandboxFields(input, ['data', 'encoding']);
    if (Object.keys(value).length !== 2 || value.encoding !== 'base64' || typeof value.data !== 'string') throw new Error();
    return { data: value.data, encoding: 'base64', size: sandboxBase64Size(value.data) };
  } catch (error) {
    if ((error as { code?: string })?.code === 'RESOURCE_EXHAUSTED') throw new MizarError('RESOURCE_EXHAUSTED', 'Managed bytes exceed 2 MiB');
    throw new MizarError('INVALID_ARGUMENT', 'Managed bytes require canonical base64');
  }
}
export function managedFileWriteId(input: unknown): string | undefined {
  if (!input || typeof input !== 'object') return;
  const descriptor = Object.getOwnPropertyDescriptor(input, 'id');
  if (!descriptor || !('value' in descriptor) || typeof descriptor.value !== 'string' || !descriptor.value || /[\u0000-\u001f\u007f-\u009f]/.test(descriptor.value)) return;
  try { return sandboxUtf8Size(descriptor.value) <= 256 ? descriptor.value : undefined; } catch { return; }
}
export function managedFileWriteReceipt(input: unknown, size: number): ManagedFile {
  try {
    const value = sandboxFields(input, ['id', 'path', 'size']);
    if (Object.keys(value).length !== 3 || !managedFileWriteId(value) || typeof value.path !== 'string' || !value.path || sandboxUtf8Size(value.path) > 8192 || /[\u0000-\u001f\u007f-\u009f]/.test(value.path) || value.size !== size) throw new Error();
    return { id: value.id as string, path: value.path, size };
  } catch { throw new MizarError('MEDIA_ERROR', 'Managed registration returned invalid or changed bytes'); }
}
