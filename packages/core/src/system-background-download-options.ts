import { MizarError } from './errors.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
import { normalizeDownloadTaskOptions } from './download-task.ts';
export const systemBackgroundDownloadOperations = ['getSystemBackgroundDownloadCapabilities','startSystemBackgroundDownload','querySystemBackgroundDownload','cancelSystemBackgroundDownload','claimSystemBackgroundDownload','releaseSystemBackgroundDownload'] as const;
export const systemBackgroundToken = /^sbd1\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[0-9a-f]{64}$/;
export const systemBackgroundError = (code: 'INVALID_ARGUMENT' | 'NETWORK_ERROR' | 'MEDIA_ERROR' | 'UNSUPPORTED' | 'CANCELLED' = 'INVALID_ARGUMENT') => new MizarError(code, 'Explicit OS-owned download did not complete');
export function systemBackgroundBinding(input: unknown): string {
  if (typeof input !== 'string' || !input || input.length > 512 || /[\u0000-\u001f\u007f]/.test(input)) throw systemBackgroundError();
  if (sandboxUtf8Size(input) > 512) throw systemBackgroundError(); return input;
}
export function snapshotSystemBackgroundReference(input: unknown) {
  const raw = sandboxFields(input, ['token','bindingId']);
  if (Object.keys(raw).length !== 2 || typeof raw.token !== 'string' || !systemBackgroundToken.test(raw.token)) throw systemBackgroundError();
  return { token: raw.token, bindingId: systemBackgroundBinding(raw.bindingId) };
}
export function snapshotSystemBackgroundOptions(input: unknown) {
  const raw = sandboxFields(input, ['url','bindingId','maxBytes','userInitiated','acceptSystemPersistence','acceptSoftByteLimit','acceptSystemRedirects']);
  if (raw.userInitiated !== true || raw.acceptSystemPersistence !== true || raw.acceptSoftByteLimit !== true || raw.acceptSystemRedirects !== true || typeof raw.url !== 'string' || !/^https:\/\/[^/?#@]+(?:\/[^?#]*)?$/.test(raw.url)) throw systemBackgroundError();
  const request = normalizeDownloadTaskOptions({ url: raw.url, maxBytes: raw.maxBytes as number | undefined });
  return { url: request.url, maxBytes: request.maxBytes, bindingId: systemBackgroundBinding(raw.bindingId), userInitiated: true as const, acceptSystemPersistence: true as const, acceptSoftByteLimit: true as const, acceptSystemRedirects: true as const };
}
