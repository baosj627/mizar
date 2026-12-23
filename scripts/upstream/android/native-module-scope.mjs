import assert from 'node:assert/strict';
import { resolveModulePlan } from '../../../toolchains/modules/config.cjs';

const faceCoordinate = 'com.google.mediapipe:tasks-vision:0.10.32';
const cameraCoordinate = 'androidx.camera:camera-core:1.4.2';
/** Fixed optional SDKs change the inventory. Each selected SDK retains its ABIs. */
export function selectAndroidNativeArtifacts(lock, plan) {
  const checked = resolveModulePlan({ schema: 1, modules: plan?.enabled });
  assert.deepEqual(plan, checked, 'Native inventory requires a validated common module plan');
  assert.ok(lock.artifacts.some(item => item.coordinate === faceCoordinate && item.family === 'mediapipe'), 'Review optional MediaPipe pin boundary before changing native inventory');
  assert.ok(lock.artifacts.some(item => item.coordinate === cameraCoordinate && item.family === 'camera'), 'Review optional CameraX pin boundary before changing native inventory');
  return lock.artifacts.filter(item => (plan.enabled.faceDetection || item.coordinate !== faceCoordinate) && (plan.enabled.camera || plan.enabled.scan || item.coordinate !== cameraCoordinate));
}

/** Inspect package bytes, not merely runtime flags. Shared media/file codecs stay. */
export function assertDisabledAndroidPayloadAbsent(names, dexBuffers, plan) {
  const forbiddenAssets = [...(!plan.enabled.faceDetection ? ['assets/mizar-face/'] : []), ...(!plan.enabled.map ? ['assets/local-map/'] : []), ...(!plan.enabled.videoProcessing ? ['assets/mizar-video-transcoder-notices.txt'] : [])];
  for (const prefix of forbiddenAssets) assert.ok(!names.some(name => name.startsWith(prefix)), 'Disabled module resource still packaged: ' + prefix);
  const forbiddenDescriptors = [
    ...(!plan.enabled.faceDetection ? ['Lcom/google/mediapipe/'] : []),
    ...(!plan.enabled.svga ? ['Lcom/opensource/svgaplayer/', 'Lcom/squareup/wire/', 'Lorg/mizar/playground/MizarSvgaAudio', 'Lorg/mizar/playground/SvgaAudioTimeline', 'Lorg/mizar/playground/SvgaAudioBytes', 'Lorg/mizar/playground/MizarSvgaUI$$MethodInvoker'] : []),
    ...(!plan.enabled.map ? ['Lorg/mizar/playground/MizarMapContextChannel', 'Lorg/mizar/playground/MizarMapPolicy'] : []),
    ...(!plan.enabled.nativeTasks && !plan.enabled.database ? ['Lorg/mizar/tasks/NativeTaskCoordinator'] : []),
    ...(!plan.enabled.nativeTasks ? ['Lorg/mizar/tasks/AndroidDigestBackend$'] : []),
    // AndroidX Core's retained Kotlin extensions reference OS SQLite too.
    // Audit our real database engine and private store, not that shared OS API.
    ...(!plan.enabled.database ? ['Lorg/mizar/tasks/AndroidDatabaseBackend$', 'mizar-databases-v1'] : []),
    ...(!plan.enabled.audio ? ['Lorg/mizar/playground/MizarAudio$Session;', 'Lorg/mizar/playground/MizarAudioRouting'] : []),
    ...(!plan.enabled.videoPlayer ? ['Lorg/mizar/playground/MizarVideoUI$VideoSurface;', 'Lorg/mizar/playground/MizarVideoPlayer$1;', 'Lorg/mizar/playground/MizarVideoFullscreen'] : []),
    ...(!plan.enabled.videoProcessing ? ['Lorg/mizar/playground/MizarVideoProcessing$Job;', 'Lcom/otaliastudios/transcoder/', 'Lcom/otaliastudios/opengl/'] : []),
    ...(!plan.enabled.camera ? ['Lorg/mizar/playground/MizarCameraView', 'Landroidx/camera/video/'] : []),
    ...(!plan.enabled.scan ? ['Lcom/google/zxing/', 'Lorg/mizar/playground/MizarBarcodeDecoder', 'Lorg/mizar/playground/CaptureScanState', 'Lorg/mizar/playground/CaptureScanAlbumPolicy'] : []),
    ...(!plan.enabled.imageProcessing ? ['Lorg/mizar/playground/MizarImagePixels$Job;', 'Lorg/mizar/playground/MizarImageProcessor$Compose'] : []),
    ...(!plan.enabled.camera && !plan.enabled.scan ? ['Landroidx/camera/', 'Lorg/mizar/playground/MizarCaptureActivity', 'Lorg/mizar/playground/MizarCaptureUi'] : []),
  ];
  for (const descriptor of forbiddenDescriptors) {
    assert.ok(!dexBuffers.some(bytes => bytes.includes(Buffer.from(descriptor))), 'Disabled module implementation/SDK still packaged: ' + descriptor);
  }
}
