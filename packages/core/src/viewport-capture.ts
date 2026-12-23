import { MizarError } from './errors.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
import { imageResult } from './image-processing.ts';
import { snapshotViewportCaptureOptions } from './viewport-capture-options.ts';
export { snapshotViewportCaptureOptions } from './viewport-capture-options.ts';
import type { ManagedImage, MizarAdapter, MizarErrorCode } from './types.ts';
export type ViewportCaptureSource = 'android-view-draw' | 'ios-view-hierarchy' | 'harmony-component-snapshot';
export interface ViewportCapture {
  image: ManagedImage;
  /** Current Lynx root local logical dp/pt/vp. Origin is (0,0), not screen coordinates. */
  viewport: { width: number; height: number };
  scaleX: number; scaleY: number;
  source: ViewportCaptureSource; scope: 'framework-viewport'; nativeSurfaces: 'not-guaranteed';
}
export interface ViewportCaptureAPI { captureViewport(options?: { timeout?: number }): Promise<ViewportCapture> }
export interface ViewportCapturePort { captureViewport?(options: { timeout: number }): Promise<unknown> }
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
function fields(value: unknown, keys: string[], code: MizarErrorCode) { try { return sandboxFields(value, keys); } catch { throw new MizarError(code, 'Invalid viewport capture fields'); } }
export function viewportCaptureId(value: unknown): string | undefined { try { const image = value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, 'image') : undefined; const descriptor = image && 'value' in image && image.value && typeof image.value === 'object' ? Object.getOwnPropertyDescriptor(image.value, 'id') : undefined; const id = descriptor && 'value' in descriptor ? descriptor.value : undefined; return typeof id === 'string' && !!id && sandboxUtf8Size(id) <= 256 && !/[\u0000-\u001f\u007f]/.test(id) ? id : undefined; } catch { return undefined; } }
export function validateViewportCapture(value: unknown): ViewportCapture {
  const raw = fields(value, ['image', 'viewport', 'scaleX', 'scaleY', 'source', 'scope', 'nativeSurfaces'], 'MEDIA_ERROR');
  const frame = fields(raw.viewport, ['width', 'height'], 'MEDIA_ERROR'), image = fields(raw.image, ['id', 'path', 'size', 'type', 'mimeType', 'width', 'height'], 'MEDIA_ERROR');
  let valid = false;
  try { valid = !!viewportCaptureId(raw) && typeof image.path === 'string' && !!image.path && sandboxUtf8Size(image.path) <= 8192 && !/[\u0000-\u001f\u007f]/.test(image.path) && image.mimeType === 'image/png' && Number(image.size) <= 2097152; } catch { /* Invalid Unicode cannot become a native file receipt. */ }
  if (!valid) throw new MizarError('MEDIA_ERROR', 'Viewport capture must return a bounded owned PNG');
  const owned = imageResult('compressImage', image) as ManagedImage;
  if (typeof frame.width !== 'number' || !Number.isFinite(frame.width) || frame.width <= 0 || frame.width > 100000 || typeof frame.height !== 'number' || !Number.isFinite(frame.height) || frame.height <= 0 || frame.height > 100000
    || typeof raw.scaleX !== 'number' || !Number.isFinite(raw.scaleX) || raw.scaleX <= 0 || Math.abs(raw.scaleX - owned.width / frame.width) > 1e-6
    || typeof raw.scaleY !== 'number' || !Number.isFinite(raw.scaleY) || raw.scaleY <= 0 || Math.abs(raw.scaleY - owned.height / frame.height) > 1e-6
    || typeof raw.source !== 'string' || !['android-view-draw', 'ios-view-hierarchy', 'harmony-component-snapshot'].includes(raw.source) || raw.scope !== 'framework-viewport' || raw.nativeSurfaces !== 'not-guaranteed') throw new MizarError('MEDIA_ERROR', 'Viewport capture changed its coordinate or coverage boundary');
  return { image: owned, viewport: { width: frame.width, height: frame.height }, scaleX: raw.scaleX, scaleY: raw.scaleY, source: raw.source as ViewportCaptureSource, scope: 'framework-viewport', nativeSurfaces: 'not-guaranteed' };
}
export function createViewportCaptureAPI(adapter: MizarAdapter | undefined, run: Runner, assertActive: () => void): ViewportCaptureAPI {
  return { async captureViewport(input = {}) {
    assertActive(); const { timeout } = snapshotViewportCaptureOptions(input);
    return run('captureViewport', 'MEDIA_ERROR', async () => {
      if (!adapter?.captureViewport || !adapter.releaseFiles) throw new MizarError('UNSUPPORTED', 'This target has no owned viewport capture backend');
      let value: unknown;
      try { value = await adapter.captureViewport({ timeout: timeout as number }); }
      catch (error) { const d = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined; const code = d && 'value' in d && ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'MEDIA_ERROR', 'PERMISSION_DENIED', 'SYSTEM_ERROR'].includes(d.value) ? d.value as MizarErrorCode : 'MEDIA_ERROR'; throw new MizarError(code, 'The owned viewport was not captured'); }
      try { assertActive(); return validateViewportCapture(value); }
      catch (error) { const id = viewportCaptureId(value); if (id) { try { await adapter.releaseFiles({ ids: [id] }); } catch { /* Native cleanup obligations remain owned by the original runtime. */ } } throw error; }
    });
  } };
}
