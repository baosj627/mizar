import type { ImageSignatureStroke, ManagedImage } from '@mizar/core';
export interface MzSignatureProps {
  /** Logical document coordinates, independent of the measured display size. */
  modelValue?: ImageSignatureStroke[];
  width?: number;
  height?: number;
  /** Display height in CSS pixels; document is fitted without distortion. */
  surfaceHeight?: number;
  color?: string;
  lineWidth?: number;
  background?: string;
  disabled?: boolean;
  label?: string;
  timeout?: number;
}
export interface MzSignatureReceipt {
  /** Borrowed until take succeeds. An edit or release invalidates this receipt. */
  image: ManagedImage;
  take(): ManagedImage | null;
}
export interface MzSignatureSnapshot { busy: boolean; result: ManagedImage | null; cleanupPending: number; hidden: boolean; disposed: boolean }
export interface MzSignatureError { operation: 'input' | 'export' | 'release'; error: unknown }
export interface SignatureControlProps { strokes: ImageSignatureStroke[]; width: number; height: number; surfaceHeight: number; color: string; lineWidth: number; background: string; disabled?: boolean; label: string }
