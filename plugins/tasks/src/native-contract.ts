import type { DatabaseStatement } from '../../../packages/core/src/types.ts';
export interface NativeDatabasePayload {
  taskId: string; namespace: string; database: string; readOnly: boolean;
  statements: DatabaseStatement[]; timeout: number;
}
export interface NativeDatabaseMigrationPayload extends NativeDatabasePayload { fromVersion: number; toVersion: number }
export interface NativeDigestPayload {
  taskId: string; type: 'sha256'; data: string; encoding: 'base64'; timeout: number;
}
