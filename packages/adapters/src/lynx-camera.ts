import { MizarError } from '../../core/src/errors.ts';
import type { CameraViewPort } from '../../core/src/types.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';
import type { CameraOperation } from '../../core/src/camera-types.ts';
export const cameraControlOperations: CameraOperation[] = ['getCameraControls', 'switchCameraPreview', 'setCameraZoom', 'setCameraFlash', 'focusCamera', 'startCameraRecording', 'stopCameraRecording', 'sampleCameraFrame'];
export const cameraOperations = ['startCameraPreview', 'stopCameraPreview', 'takeCameraPhoto', 'releaseFiles'] as const;
export function createLynxCameraViews(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, ownedFiles: Set<string>) {
  let disposed = false; const callers = new Set<ReturnType<typeof createBridgeCaller>>();
  const sessions = new Map<string, { id: string; cancelled: boolean; dispatched: boolean }>();
  const stopDetached = (viewId: string, sessionId: string) => { try { bridge?.invoke?.('stopCameraPreview', JSON.stringify({ viewId, sessionId }), () => undefined); } catch { /* Native destroy also closes the scoped preview. */ } };
  const late = (value: unknown) => {
    const id = (value as { file?: { id?: unknown } })?.file?.id;
    if (typeof id === 'string' && id) { try { bridge?.invoke?.('releaseFiles', JSON.stringify({ ids: [id] }), () => undefined); } catch { /* Native ledger retains failed deletion. */ } }
  };
  return {
    available: () => !!bridge?.invoke && cameraOperations.every(name => operations.has(name)),
    createView(viewId: string): CameraViewPort {
      const caller = bridge ? createBridgeCaller(bridge, 5000) : undefined; if (caller) callers.add(caller);
      const check = async () => { await ready; if (disposed) throw new MizarError('CANCELLED', 'Camera adapter was disposed'); if (!caller || !cameraOperations.every(name => operations.has(name))) throw new MizarError('UNSUPPORTED', 'Embedded camera transport is not declared by this host'); };
      return {
        async start(payload) {
          if (sessions.has(viewId)) throw new MizarError('RESOURCE_EXHAUSTED', 'Camera transport is already active or closing');
          const session = { id: payload.sessionId, cancelled: false, dispatched: false }; sessions.set(viewId, session);
          try { await check(); if (session.cancelled || sessions.get(viewId) !== session) throw new MizarError('CANCELLED', 'Camera start was stopped before native dispatch'); session.dispatched = true;
            return await caller!.call('invoke', ['startCameraPreview', JSON.stringify(payload)], payload.timeout + 1000, () => stopDetached(viewId, payload.sessionId));
          } catch (error) { if (!session.dispatched && sessions.get(viewId) === session) sessions.delete(viewId); throw error; }
        },
        async stop(payload) {
          const session = sessions.get(viewId);
          if (!session || session.id !== payload.sessionId) return { stopped: true };
          session.cancelled = true;
          if (!session.dispatched) { if (sessions.get(viewId) === session) sessions.delete(viewId); return { stopped: true }; }
          await ready; if (!caller || !operations.has('stopCameraPreview')) throw new MizarError('UNSUPPORTED', 'Camera stop transport is unavailable');
          const result = await caller.call('invoke', ['stopCameraPreview', JSON.stringify(payload)], 600000);
          if ((result as { stopped?: boolean })?.stopped === true && sessions.get(viewId) === session) sessions.delete(viewId); return result;
        },
        async takePhoto(payload) { await check(); const session = sessions.get(viewId); if (!session || session.id !== payload.sessionId || session.cancelled || !session.dispatched) throw new MizarError('CANCELLED', 'Camera preview transport is inactive'); const value = await caller!.call('invoke', ['takeCameraPhoto', JSON.stringify(payload)], payload.timeout + 1000, late); const id = (value as { file?: { id?: unknown } })?.file?.id; if (typeof id === 'string' && id) ownedFiles.add(id); return value; },
        async invoke(action: string, payload: Record<string, unknown>) {
          await check();
          if (!cameraControlOperations.includes(action as CameraOperation) || !operations.has(action)) throw new MizarError('UNSUPPORTED', 'Requested camera control is not declared by this host');
          const session = sessions.get(viewId);
          if (action !== 'getCameraControls' && (!session || session.id !== payload.sessionId || session.cancelled || !session.dispatched)) throw new MizarError('CANCELLED', 'Camera preview transport is inactive');
          const value = await caller!.call('invoke', [action, JSON.stringify(payload)], (payload.timeout as number) + 1000, late);
          const id = (value as { file?: { id?: unknown } })?.file?.id;
          if (typeof id === 'string' && id) ownedFiles.add(id);
          return value;
        },
        dispose() { const session = sessions.get(viewId); if (session) { session.cancelled = true; if (session.dispatched) stopDetached(viewId, session.id); } sessions.delete(viewId); if (caller) { callers.delete(caller); caller.dispose(); } },
      };
    },
    dispose() { if (disposed) return; disposed = true; for (const [viewId, session] of sessions) { session.cancelled = true; if (session.dispatched) stopDetached(viewId, session.id); } sessions.clear(); for (const caller of callers) caller.dispose(); callers.clear(); },
  };
}
