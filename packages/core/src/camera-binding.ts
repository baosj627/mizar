import { MizarError } from './errors.ts';
import type { createCameraAPI, CameraViewBinding, CameraViewSnapshot } from './camera.ts';
type Registry = ReturnType<typeof createCameraAPI>;
let configured: Registry | undefined;
/** UI/bootstrap-private; deliberately absent from the public package barrel. */
export function setCameraRegistry(registry: Registry | undefined) { configured = registry; }
export function bindCameraView(cameraId: string, listener: (value: CameraViewSnapshot) => void): CameraViewBinding {
  if (!configured) throw new MizarError('NOT_INITIALIZED', 'Configure Mizar before mounting MzCamera');
  return configured.bind(cameraId, listener);
}
