// Copyright 2026 Mizar. All rights reserved.
// Mizar adaptation of MizarCameraView: lifecycle generations, candidate camera
// graph, Photo identity/release barrier and retiring timed-out outputs. No old
// trust policy, cache ownership or base64. Hardware controls/AVRecorder are
// reused from the original camera plugin, with the common lease/file broker.
// Official scene/profile pairing: application-dev/media/camera/camera-shooting.md
// Photo has no capture request id; never reuse an output after timeout/cancel.
import { common } from '@kit.AbilityKit';
import { camera } from '@kit.CameraKit';
import { image } from '@kit.ImageKit';
import { fileIo, fileUri } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { IContext } from '@lynx/lynx';
import { display } from '@kit.ArkUI';
import { CaptureFiles, CaptureOwner, MizarCaptureError, MizarCaptureSession } from './MizarCapture';
import { CameraSurface, MizarCameraRegistry } from './MizarCameraRegistry';
import { MizarCameraRecording, CameraVideo } from './MizarCameraRecording';
import { MizarFaceDetector } from './MizarFaceDetector';

export interface CameraPreviewArgs { viewId: string; sessionId: string; devicePosition?: string; requestId?: string; timeout?: number; zoom?: number; mode?: string; x?: number; y?: number; maxDuration?: number; maxWidth?: number; maxHeight?: number; quality?: number }
interface Started { started: boolean }
interface Stopped { stopped: boolean }
interface CameraApplied { applied: boolean }
interface CameraZoomResult { zoom: number }
interface CameraImage { id: string; path: string; size: number; type: string; mimeType: string; width: number; height: number }
interface CameraPhotoResult { file: CameraImage | CameraVideo }
const MAX_BYTES: number = 50 * 1024 * 1024;

class CameraPhotoTask {
  id: string = util.generateRandomUUID(false);
  terminal: boolean = false; reserved: boolean = false; path: string = ''; timer: number = -1;
  photo: camera.Photo | undefined = undefined;
  frame: CameraPreviewArgs | undefined = undefined;
  dispatch: Promise<void> = Promise.resolve(); work: Promise<void> = Promise.resolve();
  resolve: (value: Object) => void; reject: (error: MizarCaptureError) => void;
  constructor(resolve: (value: Object) => void, reject: (error: MizarCaptureError) => void) { this.resolve = resolve; this.reject = reject; }
  fail(error: MizarCaptureError): void {
    if (this.terminal) return;
    this.terminal = true; if (this.timer >= 0) clearTimeout(this.timer); this.timer = -1; this.reject(error);
  }
}
class CameraPreviewSession {
  args: CameraPreviewArgs; surface: CameraSurface; lease: MizarCaptureSession;
  terminal: boolean = false; started: boolean = false; startAttempted: boolean = false; startTimer: number = -1;
  input: camera.CameraInput | undefined = undefined; preview: camera.PreviewOutput | undefined = undefined;
  device: camera.CameraDevice | undefined = undefined;
  errorCallback: ((error: BusinessError) => void) | undefined = undefined;
  photo: camera.PhotoOutput | undefined = undefined; graph: camera.PhotoSession | camera.VideoSession | undefined = undefined;
  pipeline: number = 0; controlBusy: boolean = false; controlWork: Promise<void> = Promise.resolve();
  recording: MizarCameraRecording | undefined; recordFinal: Promise<CameraVideo> | undefined;
  restoringPhoto: boolean = false;
  photoCallback: ((error: BusinessError, photo: camera.Photo) => void) | undefined = undefined;
  startWork: Promise<void> = Promise.resolve(); cleanup: Promise<void> | undefined = undefined;
  task: CameraPhotoTask | undefined = undefined; releases: Set<Promise<void>> = new Set();
  resolve: (value: Object) => void; reject: (error: MizarCaptureError) => void;
  abort: Promise<string>; abortResolve: (value: string) => void = (_value: string): void => {};
  constructor(owner: MizarCameraPreview, args: CameraPreviewArgs, surface: CameraSurface,
    resolve: (value: Object) => void, reject: (error: MizarCaptureError) => void) {
    this.args = args; this.surface = surface; this.resolve = resolve; this.reject = reject;
    this.abort = new Promise<string>((yes: (value: string) => void): void => { this.abortResolve = yes; });
    this.lease = new MizarCaptureSession(owner, args.sessionId, false, {}, (_value: Object): void => {}, (_error: MizarCaptureError): void => {});
    // Includes surface wait, authorization, camera graph, Photo and file I/O.
    this.lease.pickerPending = true; MizarCaptureSession.current = this.lease;
  }
}

export class MizarCameraPreview implements CaptureOwner {
  disposed: boolean = false;
  private owner: IContext | undefined; private context: common.UIAbilityContext; private files: CaptureFiles;
  private authorize: () => Promise<boolean>; private authorizeMicrophone: (() => Promise<boolean>) | undefined; private current: CameraPreviewSession | undefined = undefined;
  private photoReleases: WeakMap<camera.Photo, Promise<void>> = new WeakMap();
  constructor(context: common.UIAbilityContext, files: CaptureFiles, authorize: () => Promise<boolean>, owner?: IContext, authorizeMicrophone?: () => Promise<boolean>) {
    this.context = context; this.files = files; this.authorize = authorize; this.owner = owner; this.authorizeMicrophone = authorizeMicrophone;
  }
  static handles(action: string): boolean { return ['startCameraPreview', 'stopCameraPreview', 'takeCameraPhoto', 'getCameraControls', 'switchCameraPreview', 'setCameraZoom', 'setCameraFlash', 'focusCamera', 'startCameraRecording', 'stopCameraRecording', 'sampleCameraFrame'].includes(action); }
  static available(): boolean { return canIUse('SystemCapability.Multimedia.Camera.Core'); }
  async invoke(action: string, args: CameraPreviewArgs): Promise<Object> {
    if (!MizarCameraPreview.handles(action)) throw new MizarCaptureError('UNSUPPORTED', 'Unknown camera operation.');
    this.validate(action, args);
    if (action === 'stopCameraPreview') return this.stop(args.viewId, args.sessionId);
    if (this.disposed) throw new MizarCaptureError('CANCELLED', 'Camera runtime disposed.');
    if (action === 'getCameraControls') {
      if (!this.owner || !MizarCameraRegistry.get(this.owner, args.viewId)) throw new MizarCaptureError('INVALID_ARGUMENT', 'Camera view is not owned by this runtime.');
      return this.controls(this.current?.args.viewId === args.viewId && this.current?.args.sessionId === args.sessionId ? this.current : undefined);
    }
    if (action === 'startCameraPreview') return this.start(args);
    const session = this.current;
    if (!session || session.args.viewId !== args.viewId || session.args.sessionId !== args.sessionId || !this.active(session) || (!session.started && !(action === 'stopCameraRecording' && session.recordFinal))) throw new MizarCaptureError('CANCELLED', 'Camera session is not active.');
    if (session.task || session.controlBusy) throw new MizarCaptureError('RESOURCE_EXHAUSTED', 'A camera operation is still active.');
    if (action === 'takeCameraPhoto' || action === 'sampleCameraFrame') {
      if (session.recording) throw new MizarCaptureError('RESOURCE_EXHAUSTED', 'Finish recording before taking a photo.');
      return this.take(session, args, action === 'sampleCameraFrame');
    }
    return this.control(session, action, args);
  }
  private validate(action: string, args: CameraPreviewArgs): void {
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new MizarCaptureError('INVALID_ARGUMENT', 'Camera arguments must be an object.');
    const extra = action === 'switchCameraPreview' ? ['devicePosition'] : action === 'setCameraZoom' ? ['zoom'] : action === 'setCameraFlash' ? ['mode'] : action === 'focusCamera' ? ['x', 'y'] : action === 'startCameraRecording' ? ['maxDuration'] : action === 'sampleCameraFrame' ? ['maxWidth', 'maxHeight', 'quality'] : [];
    const keys = action === 'startCameraPreview' ? ['viewId', 'sessionId', 'devicePosition', 'timeout'] : action === 'stopCameraPreview' ? ['viewId', 'sessionId'] : ['viewId', 'sessionId', 'requestId', 'timeout'].concat(extra);
    if (Object.keys(args).some((key: string): boolean => !keys.includes(key)) || !this.validId(args.viewId) || (action !== 'getCameraControls' && !this.validId(args.sessionId)) ||
      (action === 'startCameraPreview' && !['front', 'back'].includes(args.devicePosition ?? '')) ||
      (action !== 'startCameraPreview' && action !== 'stopCameraPreview' && !this.validId(args.requestId)) ||
      (action !== 'stopCameraPreview' && args.timeout !== undefined && (!Number.isInteger(args.timeout) || (args.timeout as number) < 1 || (args.timeout as number) > 600000))) {
      throw new MizarCaptureError('INVALID_ARGUMENT', 'Invalid camera arguments.');
    }
    if (action === 'switchCameraPreview' && !['front', 'back'].includes(args.devicePosition ?? '') || action === 'setCameraZoom' && (typeof args.zoom !== 'number' || !Number.isFinite(args.zoom) || args.zoom <= 0 || args.zoom > 1000) || action === 'setCameraFlash' && !['off', 'on', 'auto', 'torch'].includes(args.mode ?? '') || action === 'focusCamera' && [args.x, args.y].some((value: number | undefined): boolean => typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) || action === 'startCameraRecording' && (!Number.isInteger(args.maxDuration) || (args.maxDuration as number) < 3 || (args.maxDuration as number) > 60) || action === 'sampleCameraFrame' && ([args.maxWidth, args.maxHeight].some((value: number | undefined): boolean => !Number.isInteger(value) || (value as number) < 16 || (value as number) > 1024) || !Number.isInteger(args.quality) || (args.quality as number) < 1 || (args.quality as number) > 100)) throw new MizarCaptureError('INVALID_ARGUMENT', 'Invalid camera control limits.');
  }
  private validId(value?: string): boolean { return typeof value === 'string' && value.length > 0 && value.length <= 160 && /^[A-Za-z0-9_-]+$/.test(value); }
  private active(session: CameraPreviewSession): boolean { return !this.disposed && !session.terminal && !session.lease.stopping && this.current === session && session.lease.active(); }
  private check(session: CameraPreviewSession): void { if (!this.active(session)) throw new MizarCaptureError('CANCELLED', 'Camera session ended.'); }
  private emit(session: CameraPreviewSession, state: string, error?: MizarCaptureError): void {
    try { session.surface.emit({ state: state, sessionId: session.args.sessionId, error: error ? { code: error.code, message: error.message } : undefined }); } catch (_) {}
  }
  private start(args: CameraPreviewArgs): Promise<Object> {
    if (!MizarCameraPreview.available() || !this.owner) return Promise.reject(new MizarCaptureError('UNSUPPORTED', 'Embedded camera is unavailable.'));
    const surface = MizarCameraRegistry.get(this.owner, args.viewId);
    if (!surface) return Promise.reject(new MizarCaptureError('INVALID_ARGUMENT', 'Camera view is not owned by this runtime.'));
    if (MizarCaptureSession.current || MizarCaptureSession.quarantined || this.current) return Promise.reject(new MizarCaptureError('RESOURCE_EXHAUSTED', 'Another capture or media picker is active or requires an app restart.'));
    return new Promise<Object>((resolve: (value: Object) => void, reject: (error: MizarCaptureError) => void): void => {
      const session = new CameraPreviewSession(this, args, surface, resolve, reject); this.current = session;
      surface.invalidated = (): void => { this.invalidate(session, new MizarCaptureError('CANCELLED', 'Camera surface disappeared.')); };
      this.emit(session, 'starting');
      session.startTimer = setTimeout((): void => { this.invalidate(session, new MizarCaptureError('TIMEOUT', 'Camera preview start timed out.')); }, args.timeout ?? 30000);
      session.startWork = this.open(session);
    });
  }
  private async open(session: CameraPreviewSession): Promise<void> {
    try {
      const surfaceId = await Promise.race([session.surface.ready(), session.abort]); this.check(session);
      if (!surfaceId) throw new MizarCaptureError('CANCELLED', 'Camera surface ended.');
      const granted = await this.authorize(); this.check(session);
      if (!granted) throw new MizarCaptureError('PERMISSION_DENIED', 'Camera permission denied.');
      const manager = camera.getCameraManager(this.context);
      const position = session.args.devicePosition === 'front' ? camera.CameraPosition.CAMERA_POSITION_FRONT : camera.CameraPosition.CAMERA_POSITION_BACK;
      const device = manager.getSupportedCameras().find((value: camera.CameraDevice): boolean => value.cameraPosition === position);
      const videoMode = !!session.recording && !session.restoringPhoto;
      const scene = videoMode ? camera.SceneMode.NORMAL_VIDEO : camera.SceneMode.NORMAL_PHOTO;
      if (!device || !manager.getSupportedSceneModes(device).includes(scene)) throw new MizarCaptureError('UNSUPPORTED', 'Requested camera scene is unavailable.');
      const capability = manager.getSupportedOutputCapability(device, scene);
      const previewProfile = this.profile(capability.previewProfiles, session.surface.size(), false);
      const photoProfile = videoMode ? undefined : this.profile(capability.photoProfiles, [1920, 1080], true);
      const pipeline = ++session.pipeline;
      session.device = device;
      session.errorCallback = (error: BusinessError): void => {
        if (this.active(session) && session.pipeline === pipeline) this.invalidate(session, this.error(error, 'Native camera pipeline failed.'));
      };
      session.input = manager.createCameraInput(device);
      session.input.on('error', device, session.errorCallback);
      await session.input.open(); this.check(session);
      session.preview = manager.createPreviewOutput(previewProfile, surfaceId);
      session.preview.on('error', session.errorCallback);
      if (photoProfile) {
        session.photo = manager.createPhotoOutput(photoProfile); session.photo.on('error', session.errorCallback);
        session.photoCallback = (error: BusinessError, photo: camera.Photo): void => { if (session.pipeline === pipeline) this.onPhoto(session, error, photo); else if (photo) this.releasePhoto(session, photo); };
        session.photo.on('photoAvailable', session.photoCallback);
      }
      session.graph = videoMode ? manager.createSession<camera.VideoSession>(camera.SceneMode.NORMAL_VIDEO) : manager.createSession<camera.PhotoSession>(camera.SceneMode.NORMAL_PHOTO);
      session.graph.on('error', session.errorCallback);
      session.graph.beginConfig();
      if (!session.graph.canAddInput(session.input)) throw new MizarCaptureError('UNSUPPORTED', 'Camera input is unsupported.');
      session.graph.addInput(session.input);
      const output = videoMode ? session.recording?.output : session.photo;
      if (!output || !session.graph.canAddOutput(session.preview) || !session.graph.canAddOutput(output)) throw new MizarCaptureError('UNSUPPORTED', 'Camera graph does not support requested preview scene.');
      session.graph.addOutput(session.preview); session.graph.addOutput(output);
      await session.graph.commitConfig(); this.check(session);
      session.startAttempted = true; await session.graph.start(); this.check(session);
      this.configurePreview(session, previewProfile);
      session.surface.relayout = (): void => {
        if (!this.active(session) || !session.started) return;
        try { this.configurePreview(session, previewProfile); }
        catch (error) { this.invalidate(session, this.error(error, 'Camera preview orientation could not be updated.')); }
      };
      session.started = true; if (session.startTimer >= 0) clearTimeout(session.startTimer); session.startTimer = -1;
      this.emit(session, 'previewing'); const result: Started = { started: true }; session.resolve(result);
    } catch (error) { if (!session.terminal) this.invalidate(session, this.error(error, 'Camera preview could not start.')); }
    finally { if (session.terminal) this.cleanup(session); }
  }
  private profile(profiles: camera.Profile[], target: number[], jpeg: boolean): camera.Profile {
    const supported = profiles.filter((profile: camera.Profile): boolean => this.validPixels(profile.size.width, profile.size.height) && (!jpeg || profile.format === camera.CameraFormat.CAMERA_FORMAT_JPEG));
    if (!supported.length) throw new MizarCaptureError('UNSUPPORTED', 'Bounded camera profile is unavailable.');
    const targetRatio = target[0] > 0 && target[1] > 0 ? target[0] / target[1] : 16 / 9;
    supported.sort((a: camera.Profile, b: camera.Profile): number => {
      const scoreA = Math.abs(Math.log((a.size.width / a.size.height) / targetRatio)) * 10 + Math.abs(Math.log((a.size.width * a.size.height) / (1920 * 1080)));
      const scoreB = Math.abs(Math.log((b.size.width / b.size.height) / targetRatio)) * 10 + Math.abs(Math.log((b.size.width * b.size.height) / (1920 * 1080)));
      return scoreA - scoreB;
    }); return supported[0];
  }
  private validPixels(width: number, height: number): boolean { return Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0 && width <= 8192 && height <= 8192 && width * height <= 24000000; }
  private configurePreview(session: CameraPreviewSession, profile: camera.Profile): void {
    const output = session.preview;
    if (!output) throw new MizarCaptureError('CANCELLED', 'Camera preview output ended.');
    // Actual CameraKit sensor/display rotation; dimensions are the selected
    // stream, not guessed screen geometry. The UI contains it on a black stage.
    const rotation = output.getPreviewRotation(display.getDefaultDisplaySync().rotation * 90);
    output.setPreviewRotation(rotation, false);
    const quarter = rotation === camera.ImageRotation.ROTATION_90 || rotation === camera.ImageRotation.ROTATION_270;
    session.surface.configure(quarter ? profile.size.height : profile.size.width, quarter ? profile.size.width : profile.size.height);
  }
  private controls(session?: CameraPreviewSession): CameraControls {
    const graph = session?.graph; let zoom: CameraZoom | null = null; const modes: string[] = [];
    if (graph && this.active(session as CameraPreviewSession)) {
      const range = graph.getZoomRatioRange(), actual = graph.getZoomRatio();
      if (range.length >= 2 && Number.isFinite(range[0]) && Number.isFinite(range[1]) && range[0] > 0 && range[1] >= range[0] && Number.isFinite(actual) && actual >= range[0] && actual <= range[1]) zoom = { min: range[0], max: range[1], value: actual };
      for (const mode of ['off', 'on', 'auto', 'torch']) if (graph.isFlashModeSupported(this.flash(mode))) modes.push(mode);
    }
    let recording = false;
    if (session?.device && this.authorizeMicrophone) {
      const manager = camera.getCameraManager(this.context);
      recording = manager.getSupportedSceneModes(session.device).includes(camera.SceneMode.NORMAL_VIDEO) && manager.getSupportedOutputCapability(session.device, camera.SceneMode.NORMAL_VIDEO).videoProfiles.some((profile: camera.VideoProfile): boolean => this.validPixels(profile.size.width, profile.size.height));
    }
    return { devicePosition: session?.device?.cameraPosition === camera.CameraPosition.CAMERA_POSITION_FRONT ? 'front' : session?.device?.cameraPosition === camera.CameraPosition.CAMERA_POSITION_BACK ? 'back' : null,
      zoom: zoom, flashModes: modes, focus: graph ? graph.isFocusModeSupported(camera.FocusMode.FOCUS_MODE_AUTO) : false,
      recording: recording, frames: !!session?.photo, faceDetection: MizarFaceDetector.available() };
  }
  private flash(mode: string): camera.FlashMode {
    return mode === 'on' ? camera.FlashMode.FLASH_MODE_OPEN : mode === 'auto' ? camera.FlashMode.FLASH_MODE_AUTO : mode === 'torch' ? camera.FlashMode.FLASH_MODE_ALWAYS_OPEN : camera.FlashMode.FLASH_MODE_CLOSE;
  }
  private control(session: CameraPreviewSession, action: string, args: CameraPreviewArgs): Promise<Object> {
    session.controlBusy = true;
    return new Promise<Object>((resolve: (value: Object) => void, reject: (error: MizarCaptureError) => void): void => {
      let settled = false;
      const timer = setTimeout((): void => { if (!settled) { settled = true; const error = new MizarCaptureError('TIMEOUT', 'Camera control timed out.'); reject(error); this.invalidate(session, error); } }, args.timeout ?? 30000);
      session.controlWork = Promise.resolve().then(async (): Promise<void> => {
        const applied: CameraApplied = { applied: true }; let result: Object = applied;
        try {
          this.check(session); const graph = session.graph as camera.PhotoSession | camera.VideoSession;
          if (!graph && action !== 'stopCameraRecording') throw new MizarCaptureError('CANCELLED', 'Camera graph ended.');
          if (action === 'setCameraZoom') {
            const range = graph.getZoomRatioRange(); if (range.length < 2 || (args.zoom as number) < range[0] || (args.zoom as number) > range[1]) throw new MizarCaptureError('INVALID_ARGUMENT', 'Zoom exceeds the actual camera range.');
            graph.setZoomRatio(args.zoom as number); const zoom = graph.getZoomRatio();
            if (!Number.isFinite(zoom) || zoom < range[0] || zoom > range[1]) throw new MizarCaptureError('MEDIA_ERROR', 'Camera did not report actual zoom.'); const zoomResult: CameraZoomResult = { zoom: zoom }; result = zoomResult;
          } else if (action === 'setCameraFlash') {
            const mode = this.flash(args.mode as string); if (!graph.isFlashModeSupported(mode)) throw new MizarCaptureError('UNSUPPORTED', 'This camera does not support the requested flash.');
            graph.setFlashMode(mode); if (graph.getFlashMode() !== mode) throw new MizarCaptureError('MEDIA_ERROR', 'Camera did not apply the requested flash.');
          } else if (action === 'focusCamera') {
            if (!graph.isFocusModeSupported(camera.FocusMode.FOCUS_MODE_AUTO)) throw new MizarCaptureError('UNSUPPORTED', 'Focus point is unavailable.');
            graph.setFocusMode(camera.FocusMode.FOCUS_MODE_AUTO); graph.setFocusPoint({ x: args.x as number, y: args.y as number });
            const actual = graph.getFocusPoint(); if (Math.abs(actual.x - (args.x as number)) > .001 || Math.abs(actual.y - (args.y as number)) > .001) throw new MizarCaptureError('MEDIA_ERROR', 'Camera did not apply the focus point.');
          } else if (action === 'switchCameraPreview') {
            if (session.recording) throw new MizarCaptureError('RESOURCE_EXHAUSTED', 'Finish recording before switching the lens.');
            await this.retireGraph(session); this.check(session); session.args.devicePosition = args.devicePosition; await this.open(session); this.check(session);
          } else if (action === 'startCameraRecording') {
            if (session.recording) throw new MizarCaptureError('RESOURCE_EXHAUSTED', 'Finish the current recording first.');
            if (!this.authorizeMicrophone || !this.controls(session).recording) throw new MizarCaptureError('UNSUPPORTED', 'Video recording is unavailable.');
            const granted = await this.authorizeMicrophone(); this.check(session); if (!granted) throw new MizarCaptureError('PERMISSION_DENIED', 'Microphone permission denied.');
            const manager = camera.getCameraManager(this.context), device = session.device as camera.CameraDevice;
            const profiles = manager.getSupportedOutputCapability(device, camera.SceneMode.NORMAL_VIDEO).videoProfiles.filter((profile: camera.VideoProfile): boolean => this.validPixels(profile.size.width, profile.size.height) && profile.size.width <= 1920 && profile.size.height <= 1920 && profile.frameRateRange.max >= 15);
            if (!profiles.length) throw new MizarCaptureError('UNSUPPORTED', 'Bounded video profile is unavailable.');
            profiles.sort((a: camera.VideoProfile, b: camera.VideoProfile): number => b.size.width * b.size.height - a.size.width * a.size.height);
            const recording = new MizarCameraRecording(this.context, this.files, args.maxDuration as number, (): void => this.check(session), (): void => this.quarantine(session));
            session.recording = recording; session.recordFinal = undefined; session.restoringPhoto = false;
            await recording.prepare(manager, profiles[0], (error: BusinessError): void => { if (this.active(session)) this.invalidate(session, this.error(error, 'Native recording failed.')); }); this.check(session);
            await this.retireGraph(session); this.check(session); await this.open(session); this.check(session);
            await recording.start((): void => { void this.finishRecord(session).catch((error: Error): void => { if (this.active(session)) this.invalidate(session, this.error(error, 'Recording finalization failed.')); }); }); this.check(session);
            this.emit(session, 'recording'); const started: Started = { started: true }; result = started;
          } else if (action === 'stopCameraRecording') {
            const recording = session.recording; if (!recording) throw new MizarCaptureError('INVALID_ARGUMENT', 'Start a recording first.');
            const file = await this.finishRecord(session); this.check(session); recording.claim(); session.recording = undefined; session.recordFinal = undefined; const stoppedRecord: CameraPhotoResult = { file: file }; result = stoppedRecord;
          }
          this.check(session); if (!settled) { settled = true; clearTimeout(timer); resolve(result); }
        } catch (error) {
          const failure = this.error(error, 'Camera control failed.');
          if (!settled) { settled = true; clearTimeout(timer); reject(failure); }
          if (!['UNSUPPORTED', 'INVALID_ARGUMENT', 'PERMISSION_DENIED', 'RESOURCE_EXHAUSTED'].includes(failure.code) || session.recording && action === 'startCameraRecording') this.invalidate(session, failure);
        } finally { session.controlBusy = false; }
      });
    });
  }
  private finishRecord(session: CameraPreviewSession): Promise<CameraVideo> {
    if (session.recordFinal) return session.recordFinal;
    const recording = session.recording; if (!recording) return Promise.reject(new MizarCaptureError('INVALID_ARGUMENT', 'Start recording first.'));
    session.recordFinal = recording.finish((): Promise<void> => this.retireGraph(session)).then(async (file: CameraVideo): Promise<CameraVideo> => {
      this.check(session);
      // Restore photo preview under the same process lease. Keep the recorder
      // object as an unclaimed-result ledger until stopRecord consumes the file.
      session.restoringPhoto = true; await this.open(session); this.check(session); this.emit(session, 'previewing'); return file;
    }); session.recordFinal.catch((_error: Error): void => {}); return session.recordFinal;
  }
  private take(session: CameraPreviewSession, args: CameraPreviewArgs, frame: boolean = false): Promise<Object> {
    return new Promise<Object>((resolve: (value: Object) => void, reject: (error: MizarCaptureError) => void): void => {
      const task = new CameraPhotoTask(resolve, reject);
      if (frame) task.frame = args;
      if (!this.files.reserveDownload(task.id, MAX_BYTES)) { reject(new MizarCaptureError('RESOURCE_EXHAUSTED', 'Managed media quota is exhausted.')); return; }
      task.reserved = true; session.task = task; this.emit(session, 'capturing');
      task.timer = setTimeout((): void => { this.invalidate(session, new MizarCaptureError('TIMEOUT', 'Camera photo timed out.')); }, args.timeout ?? 30000);
      const output = session.photo;
      task.dispatch = Promise.resolve().then(async (): Promise<void> => {
        this.check(session);
        if (!output) throw new MizarCaptureError('CANCELLED', 'Camera photo output ended.');
        // Front/back selects hardware, not an unsupported forced mirror mode.
        await output.capture({ quality: camera.QualityLevel.QUALITY_LEVEL_HIGH });
      }).catch((error: Error): void => { if (!task.terminal) this.invalidate(session, this.error(error, 'Camera photo could not be captured.')); });
    });
  }
  private onPhoto(session: CameraPreviewSession, error: BusinessError, photo: camera.Photo): void {
    // Never call off/release graph synchronously from an on() callback.
    if (photo && this.photoReleases.has(photo)) return;
    const task = session.task;
    if (photo && task?.photo === photo) return;
    if (!this.active(session) || !task || task.terminal || task.photo) { if (photo) this.releasePhoto(session, photo); return; }
    if (error || !photo) { if (photo) this.releasePhoto(session, photo); this.invalidate(session, new MizarCaptureError('MEDIA_ERROR', 'Camera did not provide a photo.')); return; }
    task.photo = photo; task.work = this.publish(session, task, photo);
  }
  private async publish(session: CameraPreviewSession, task: CameraPhotoTask, photo: camera.Photo): Promise<void> {
    let destination: fileIo.File | undefined = undefined; let registered: boolean = false;
    try {
      let width = photo.main.size.width, height = photo.main.size.height;
      if (!this.validPixels(width, height)) throw new MizarCaptureError('MEDIA_ERROR', 'Camera photo exceeds pixel limits.');
      const component = await photo.main.getComponent(image.ComponentType.JPEG); this.check(session);
      let bytes = component.byteBuffer;
      if (task.frame) { const frame = await this.frame(session, bytes, task.frame); bytes = frame.bytes; width = frame.width; height = frame.height; }
      const size = bytes.byteLength;
      if (!Number.isSafeInteger(size) || size < 4 || size > (task.frame ? 4 * 1024 * 1024 : MAX_BYTES)) throw new MizarCaptureError('MEDIA_ERROR', 'Camera photo exceeds media limits.');
      const header = new Uint8Array(bytes);
      if (header[0] !== 255 || header[1] !== 216 || header[size - 2] !== 255 || header[size - 1] !== 217) throw new MizarCaptureError('MEDIA_ERROR', 'Camera photo is not a complete JPEG.');
      task.path = `${this.files.ownedMediaDirectory()}/mizar-camera-photo-${task.id}.jpg.part`;
      destination = fileIo.openSync(task.path, fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.TRUNC | fileIo.OpenMode.NOFOLLOW);
      let offset = 0;
      while (offset < size) {
        this.check(session); const count = await fileIo.write(destination.fd, bytes.slice(offset, Math.min(size, offset + 65536))); this.check(session);
        if (!Number.isInteger(count) || count <= 0 || count > Math.min(size - offset, 65536)) throw new MizarCaptureError('MEDIA_ERROR', 'Camera photo write failed.');
        offset += count;
      }
      fileIo.closeSync(destination); destination = undefined;
      this.check(session); const stat = fileIo.statSync(task.path);
      if (!stat.isFile() || stat.size !== size) throw new MizarCaptureError('MEDIA_ERROR', 'Camera photo file is incomplete.');
      const finalPath = task.path.slice(0, -5); fileIo.renameSync(task.path, finalPath); task.path = finalPath;
      // Native Photo release is part of operation completion and lease retention.
      await this.releasePhoto(session, photo); this.check(session);
      const finalStat = fileIo.statSync(task.path);
      if (!finalStat.isFile() || finalStat.size !== size) throw new MizarCaptureError('MEDIA_ERROR', 'Camera photo file changed before registration.');
      if (!this.files.registerDownload(task.id, task.path)) throw new MizarCaptureError('RESOURCE_EXHAUSTED', 'Camera photo could not be registered.');
      task.reserved = false; registered = true;
      const result: CameraPhotoResult = { file: { id: task.id, path: fileUri.getUriFromPath(task.path), size: size, type: 'image', mimeType: 'image/jpeg', width: width, height: height } };
      task.terminal = true; if (task.timer >= 0) clearTimeout(task.timer); task.timer = -1;
      session.task = undefined; this.emit(session, 'previewing'); task.resolve(result);
    } catch (error) { if (!task.terminal) this.invalidate(session, this.error(error, 'Camera photo could not be saved.')); }
    finally {
      if (destination) { try { fileIo.closeSync(destination); } catch (_) { this.quarantine(session); } }
      try { await this.releasePhoto(session, photo); } catch (_) {}
      if (!registered) this.discard(task);
    }
  }
  private releasePhoto(session: CameraPreviewSession, photo: camera.Photo): Promise<void> {
    const previous = this.photoReleases.get(photo); if (previous) return previous;
    const release = Promise.resolve().then((): Promise<void> => photo.release()).catch((): void => {
      this.quarantine(session); throw new MizarCaptureError('MEDIA_ERROR', 'Native photo could not be released.');
    }).finally((): void => { session.releases.delete(release); });
    this.photoReleases.set(photo, release); session.releases.add(release);
    // Discarded late photos have no caller, but still participate in the barrier.
    release.catch((_error: Error): void => {}); return release;
  }
  private async frame(session: CameraPreviewSession, bytes: ArrayBuffer, args: CameraPreviewArgs): Promise<CameraFrameBytes> {
    let source: image.ImageSource | undefined, pixel: image.PixelMap | undefined, packer: image.ImagePacker | undefined;
    try {
      source = image.createImageSource(bytes); const size = source.getImageInfoSync().size;
      if (!this.validPixels(size.width, size.height)) throw new MizarCaptureError('RESOURCE_EXHAUSTED', 'Frame source exceeds the pixel budget.');
      const scale = Math.min(1, (args.maxWidth as number) / size.width, (args.maxHeight as number) / size.height);
      const width = Math.max(1, Math.floor(size.width * scale)), height = Math.max(1, Math.floor(size.height * scale));
      pixel = await source.createPixelMap({ desiredSize: { width: width, height: height } }); this.check(session);
      const actual = pixel.getImageInfoSync().size;
      if (actual.width > (args.maxWidth as number) || actual.height > (args.maxHeight as number) || actual.width * actual.height > 1048576) throw new MizarCaptureError('MEDIA_ERROR', 'Frame decoder did not honor bounded dimensions.');
      packer = image.createImagePacker(); const encoded = await packer.packing(pixel, { format: 'image/jpeg', quality: args.quality as number }); this.check(session);
      return { bytes: encoded, width: actual.width, height: actual.height };
    } finally {
      let failed = false;
      if (packer) { try { await packer.release(); } catch (_) { failed = true; } }
      if (pixel) { try { await pixel.release(); } catch (_) { failed = true; } }
      if (source) { try { await source.release(); } catch (_) { failed = true; } }
      if (failed) { this.quarantine(session); throw new MizarCaptureError('MEDIA_ERROR', 'Frame decoder resources could not be released.'); }
    }
  }
  private discard(task: CameraPhotoTask): void {
    if (task.path) this.files.discardCaptureFile(task.id, task.path);
    else if (task.reserved) this.files.cancelDownloadReservation(task.id);
    task.reserved = false; task.path = '';
  }
  private invalidate(session: CameraPreviewSession, error: MizarCaptureError): void {
    if (session.terminal) return;
    session.terminal = true; session.abortResolve('');
    session.surface.cancelWait();
    if (session.startTimer >= 0) clearTimeout(session.startTimer); session.startTimer = -1;
    session.task?.fail(error); if (!session.started) session.reject(error);
    this.emit(session, error.code === 'CANCELLED' ? 'stopping' : 'error', error.code === 'CANCELLED' ? undefined : error);
    this.cleanup(session);
  }
  private quarantine(session: CameraPreviewSession): void {
    MizarCaptureSession.quarantined = true;
    session.lease.stopping = true;
    if (!session.terminal) this.invalidate(session, new MizarCaptureError('MEDIA_ERROR', 'Native camera resources could not be released.'));
  }
  private cleanup(session: CameraPreviewSession): Promise<void> {
    if (session.cleanup) return session.cleanup;
    session.cleanup = Promise.resolve().then(async (): Promise<void> => {
      await session.startWork;
      await session.controlWork;
      const task = session.task;
      if (task) { await task.dispatch; await task.work; this.discard(task); }
      if (session.recording) {
        if (session.recordFinal) { try { await session.recordFinal; } catch (_) {} }
        try { await session.recording.finish((): Promise<void> => this.retireGraph(session), true); } catch (_) { if (session.recording.unsafe()) this.quarantine(session); }
        session.recording.discardUnclaimed();
      }
      await this.retireGraph(session);
      session.surface.invalidated = undefined;
      session.surface.relayout = undefined;
      session.lease.terminal = true; session.lease.pickerPending = false; session.lease.cleanup();
      if (session.lease.stopping) {
        this.emit(session, 'error', new MizarCaptureError('MEDIA_ERROR', 'Camera resources could not be released; restart the app.'));
        throw new MizarCaptureError('MEDIA_ERROR', 'Camera resources could not be released; restart the app.');
      }
      if (this.current === session) this.current = undefined;
      this.emit(session, 'idle');
    });
    session.cleanup.catch((_error: Error): void => {}); return session.cleanup;
  }
  private async retireGraph(session: CameraPreviewSession): Promise<void> {
      session.pipeline++; session.started = false; session.surface.relayout = undefined;
      if (session.photo && session.photoCallback) { try { session.photo.off('photoAvailable', session.photoCallback); } catch (_) { this.quarantine(session); } }
      if (session.errorCallback) {
        if (session.input && session.device) { try { session.input.off('error', session.device, session.errorCallback); } catch (_) { this.quarantine(session); } }
        if (session.preview) { try { session.preview.off('error', session.errorCallback); } catch (_) { this.quarantine(session); } }
        if (session.photo) { try { session.photo.off('error', session.errorCallback); } catch (_) { this.quarantine(session); } }
        if (session.graph) { try { session.graph.off('error', session.errorCallback); } catch (_) { this.quarantine(session); } }
      }
      while (session.releases.size) await Promise.all(Array.from(session.releases).map((value: Promise<void>): Promise<void> => value.catch((_error: Error): void => {})));
      if (session.graph) {
        if (session.startAttempted) { try { await session.graph.stop(); } catch (_) { this.quarantine(session); } }
        try { await session.graph.release(); } catch (_) { this.quarantine(session); }
      }
      if (session.preview) { try { await session.preview.release(); } catch (_) { this.quarantine(session); } }
      if (session.photo) { try { await session.photo.release(); } catch (_) { this.quarantine(session); } }
      if (session.input) { try { await session.input.close(); } catch (_) { this.quarantine(session); } }
      while (session.releases.size) await Promise.all(Array.from(session.releases).map((value: Promise<void>): Promise<void> => value.catch((_error: Error): void => {})));
      session.input = undefined; session.preview = undefined; session.photo = undefined; session.graph = undefined; session.photoCallback = undefined; session.errorCallback = undefined; session.startAttempted = false;
      if (session.lease.stopping) throw new MizarCaptureError('MEDIA_ERROR', 'Camera graph release failed; restart the app.');
  }
  private async stop(viewId: string, sessionId: string): Promise<Object> {
    const session = this.current;
    if (session && session.args.viewId === viewId && session.args.sessionId === sessionId) {
      this.invalidate(session, new MizarCaptureError('CANCELLED', 'Camera preview stopped.')); await this.cleanup(session);
    }
    const result: Stopped = { stopped: true }; return result;
  }
  background(): void { if (this.current) this.invalidate(this.current, new MizarCaptureError('CANCELLED', 'Camera left the foreground.')); }
  dispose(): void { this.disposed = true; this.background(); if (this.owner) MizarCameraRegistry.clear(this.owner); }
  private error(value: Object, message: string): MizarCaptureError {
    if (value instanceof MizarCaptureError) return value;
    return new MizarCaptureError((value as BusinessError)?.code === 201 ? 'PERMISSION_DENIED' : (value as BusinessError)?.code === 801 ? 'UNSUPPORTED' : 'MEDIA_ERROR', message);
  }
}
interface CameraZoom { min: number; max: number; value: number }
interface CameraControls { devicePosition: string | null; zoom: CameraZoom | null; flashModes: string[]; focus: boolean; recording: boolean; frames: boolean; faceDetection: boolean }
interface CameraFrameBytes { bytes: ArrayBuffer; width: number; height: number }
