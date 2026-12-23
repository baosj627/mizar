import type { NativeTaskAdapterAPI } from './types.ts';
export const TASK_INPUT_BYTES: number;
export function databaseValue(value: unknown): import('./types.ts').DatabaseValue;
export function databaseSQL(sql: unknown, kind: unknown, parameterCount?: number): string;
export function nativeTaskTimeout(value: unknown): number;
export function databaseOptions(input: unknown, namespace: string): Parameters<NativeTaskAdapterAPI['executeDatabase']>[0];
export function nativeDigestOptions(input: unknown): Parameters<NativeTaskAdapterAPI['runNativeTask']>[0];
export function databaseVersionOptions(input: unknown, namespace: string): Parameters<NativeTaskAdapterAPI['getDatabaseVersion']>[0];
export function databaseMigrationOptions(input: unknown, namespace: string): Parameters<NativeTaskAdapterAPI['migrateDatabase']>[0];
