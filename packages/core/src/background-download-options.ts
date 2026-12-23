import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import { normalizeDownloadTaskOptions } from './download-task.ts';
import type { DownloadFileOptions, MizarErrorCode } from './types.ts';

/** Shared strict request/reference contract. Both the actual UIDT source and
 * the WeChat unsupported leaf use this exact original download normalizer. */
export const backgroundDownloadOperations = ['getBackgroundDownloadCapabilities', 'startBackgroundDownload', 'queryBackgroundDownload', 'cancelBackgroundDownload', 'claimBackgroundDownload', 'releaseBackgroundDownload'] as const;
export const backgroundDownloadToken = /^bd1\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[0-9a-f]{64}$/;
export const backgroundDownloadError = (code: MizarErrorCode = 'INVALID_ARGUMENT') => new MizarError(code, 'Owned background download operation did not complete');
export function backgroundDownloadFields(input: unknown, names: string[], code: MizarErrorCode = 'INVALID_ARGUMENT') {
  try { return sandboxFields(input, names); } catch { throw backgroundDownloadError(code); }
}
function binding(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 512 || /[\u0000-\u001f\u007f]/.test(value)) throw backgroundDownloadError();
  for (let index = 0; index < value.length; index++) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) { const low = value.charCodeAt(++index); if (!(low >= 0xdc00 && low <= 0xdfff)) throw backgroundDownloadError(); }
    else if (unit >= 0xdc00 && unit <= 0xdfff) throw backgroundDownloadError();
  }
  return value;
}
export function snapshotBackgroundDownloadReference(input: unknown) {
  const raw = backgroundDownloadFields(input, ['token', 'bindingId']);
  if (Object.keys(raw).length !== 2 || typeof raw.token !== 'string' || !backgroundDownloadToken.test(raw.token)) throw backgroundDownloadError();
  return { token: raw.token, bindingId: binding(raw.bindingId) };
}
export function snapshotBackgroundDownloadOptions(input: unknown, development = false) {
  const raw = backgroundDownloadFields(input, ['request', 'bindingId', 'userInitiated']);
  if (Object.keys(raw).length !== 3 || raw.userInitiated !== true) throw backgroundDownloadError();
  const description = backgroundDownloadFields(raw.request, ['url', 'headers', 'timeout', 'maxBytes', 'allowInsecureLocalhost']);
  const request = normalizeDownloadTaskOptions(description as unknown as DownloadFileOptions);
  if (request.allowInsecureLocalhost && !development) throw backgroundDownloadError();
  return { request, bindingId: binding(raw.bindingId), userInitiated: true as const };
}
