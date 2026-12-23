import type { CaptureOptions } from './types.ts';
/** Geometry only: no identity, matching, biometric storage or liveness claim. */
export interface DetectFacesOptions extends CaptureOptions { fileId: string; maxFaces?: number }
export interface FaceBox { x: number; y: number; width: number; height: number }
export interface FacePoint { x: number; y: number; kind?: string }
export interface FacePose { pitch?: number; yaw?: number; roll?: number; unit: 'degrees' | 'normalized' }
export interface DetectedFace { box: FaceBox; points?: FacePoint[]; confidence?: number; pose?: FacePose }
export interface FaceDetectionResult {
  faces: DetectedFace[];
  image: { width: number; height: number };
  coordinateSpace: 'image-normalized';
  backend: string;
}
export interface FaceDetectionCapabilities { image: boolean; stream: boolean }
