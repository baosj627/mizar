import type { CaptureOptions, ManagedImage, ManagedMedia } from './types.ts';
import type { FaceDetectionResult } from './face-types.ts';
export type CameraFlashMode = 'off' | 'on' | 'auto' | 'torch';
export interface CameraSwitchOptions extends CaptureOptions { devicePosition: 'back' | 'front' }
export interface CameraZoomOptions extends CaptureOptions { zoom: number }
export interface CameraFlashOptions extends CaptureOptions { mode: CameraFlashMode }
export interface CameraFocusOptions extends CaptureOptions { x: number; y: number }
export interface CameraRecordOptions extends CaptureOptions { maxDuration?: number }
export interface CameraFrameOptions extends CaptureOptions { maxWidth?: number; maxHeight?: number; quality?: number }
export interface CameraSamplingOptions extends CameraFrameOptions { interval?: number }
export interface CameraFrame { file: ManagedImage; sequence: number }
/** Frames expire after the async callback settles; call takePhoto to retain a photo. */
export interface CameraFrameSubscription { stop(): Promise<void>; readonly active: boolean }
export interface CameraFaceOptions extends CameraSamplingOptions { maxFaces?: number }
export interface CameraCapabilities {
  devicePosition: 'front' | 'back' | null;
  zoom: { min: number; max: number; step?: number; value: number } | null;
  flashModes: CameraFlashMode[];
  focus: boolean; recording: boolean; frames: boolean; faceDetection: boolean;
}
/** Commands belong to an explicitly started MzCamera; never acquire another owner's device. */
export interface CameraContextExtensions {
  getCapabilities(options?: CaptureOptions): Promise<CameraCapabilities>;
  switchCamera(options: CameraSwitchOptions): Promise<void>;
  setZoom(options: CameraZoomOptions): Promise<{ zoom: number }>;
  setFlash(options: CameraFlashOptions): Promise<void>;
  /** Completion acknowledges a metering request, not a guarantee of optical focus. */
  focus(options: CameraFocusOptions): Promise<void>;
  startRecord(options?: CameraRecordOptions): Promise<void>;
  stopRecord(options?: CaptureOptions): Promise<ManagedMedia>;
  sampleFrame(options?: CameraFrameOptions): Promise<ManagedImage>;
  subscribeFrames(options: CameraSamplingOptions, callback: (frame: CameraFrame) => void | Promise<void>): CameraFrameSubscription;
  startFaceDetection(options: CameraFaceOptions, callback: (result: FaceDetectionResult) => void | Promise<void>): CameraFrameSubscription;
}
export type CameraOperation = 'getCameraControls' | 'switchCameraPreview' | 'setCameraZoom' | 'setCameraFlash' | 'focusCamera' | 'startCameraRecording' | 'stopCameraRecording' | 'sampleCameraFrame';
