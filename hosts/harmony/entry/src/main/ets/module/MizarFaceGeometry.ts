// Copyright 2026 Mizar. All rights reserved.
// Reused from MizarFaceGeometry: ImageKit canonical EXIF labels, flip before rotate.
export interface FaceImageTransform { flipHorizontal: boolean; rotation: number }
export function faceImageTransform(orientation: string): FaceImageTransform {
  const label = orientation.trim();
  const flipHorizontal = ['Top-right', '2', 'Bottom-left', '4', 'Left-top', '5', 'Right-bottom', '7'].includes(label);
  const rotation = ['Bottom-right', '3', 'Bottom-left', '4'].includes(label) ? 180 :
    ['Right-top', '6', 'Right-bottom', '7'].includes(label) ? 90 : ['Left-bottom', '8', 'Left-top', '5'].includes(label) ? 270 : 0;
  return { flipHorizontal: flipHorizontal, rotation: rotation };
}
