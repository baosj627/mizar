import type { StorageInspectionResult, StorageInfo } from './types.ts';
export const STORAGE_INSPECTION_KEYS: number;
export const STORAGE_INSPECTION_BYTES: number;
export function storageInspectionNamespace(namespace: unknown): string;
export function storageInspectionOptions(input: unknown, includeValues?: boolean): { namespace: string; includeValues?: boolean };
export function storageInspectionKeys(keys: unknown, namespace: string): string[];
export function storageInspectionValueBytes(value: unknown): number;
export function storageInspectionPacket(entries: StorageInspectionResult['entries'], backend: StorageInspectionResult['backend']): StorageInspectionResult;
export function storageInspectionResult(value: unknown, namespace: string, includeValues: boolean): StorageInfo;
