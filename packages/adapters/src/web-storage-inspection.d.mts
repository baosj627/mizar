import type { StorageInspectionResult } from '../../core/src/types.ts';
import type { WebStorage } from './web.ts';
export function createWebStorageInspection(storage: WebStorage | null | undefined): {
  supported: boolean;
  inspect(options: { namespace: string; includeValues: boolean }): StorageInspectionResult;
  clear(input:unknown):{removedCount:number;scope:'namespace'};
  dispose(): void;
};
