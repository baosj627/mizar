import { MizarError } from '../../core/src/errors.ts';
import { validateViewportCapture, viewportCaptureId } from '../../core/src/viewport-capture.ts';
import type { ViewportCapturePort } from '../../core/src/viewport-capture.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';
export function createLynxViewportCapture(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, ownedFiles: Set<string>): ViewportCapturePort & { available(): boolean; dispose(): void } {
  const caller = bridge ? createBridgeCaller(bridge, 5000) : undefined, pending = new Set<string>();
  const owner = `viewport-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`; let sequence = 0, disposed = false;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Viewport capture adapter was retired'); };
  const detached = (op: string, input: object) => { try { bridge?.invoke?.(op, JSON.stringify(input), () => undefined); } catch { /* Original native root teardown owns outstanding cleanup. */ } };
  const releaseLate = (raw: unknown) => { const id = viewportCaptureId(raw); if (id && !ownedFiles.has(id)) detached('releaseFiles', { ids: [id] }); };
  const available = () => !disposed && !!caller && ['captureViewport', 'cancelViewportCapture', 'releaseFiles'].every(op => operations.has(op));
  return {
    available,
    async captureViewport(input) {
      await ready; active(); if (!available()) throw new MizarError('UNSUPPORTED', 'Host viewport capture and cleanup are not declared');
      if (pending.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Too many viewport capture requests');
      const requestId = `${owner}-${++sequence}`; pending.add(requestId);
      try { const raw = await caller!.call('invoke', ['captureViewport', JSON.stringify({ requestId, timeout: input.timeout })], input.timeout + 1000, releaseLate);
        try { active(); const value = validateViewportCapture(raw); if (ownedFiles.has(value.image.id)) throw new MizarError('MEDIA_ERROR', 'Capture reused an existing resource identity'); ownedFiles.add(value.image.id); return value; }
        catch (error) { releaseLate(raw); throw error; }
      } catch (error) { detached('cancelViewportCapture', { requestId }); throw error; }
      finally { pending.delete(requestId); }
    },
    dispose() { if (disposed) return; disposed = true; for (const requestId of pending) detached('cancelViewportCapture', { requestId }); pending.clear(); caller?.dispose(); },
  };
}
