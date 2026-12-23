import type { ScanType, ScanCodeResult } from '../../core/src/types.ts';
export const imageBarcodeFormats: string[];
export function imageScanTypes(input?: { scanType?: ScanType[] }): ScanType[];
export function imageScanCandidate(text: unknown, format: string, types: ScanType[]): ScanCodeResult | null;
export function readCanvasQRCode(canvas: unknown, decode: (data: Uint8ClampedArray, width: number, height: number, options?: { inversionAttempts: 'attemptBoth' }) => { data: string } | null): ScanCodeResult | null;
