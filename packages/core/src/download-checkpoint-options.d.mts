export const CHECKPOINT_DEFAULT_TTL: number;
export const CHECKPOINT_MAX_TTL: number;
export interface SaveDownloadCheckpointOptions { bindingId: string; ttlMs?: number; timeout?: number; signal?: AbortSignal }
export interface ReleaseDownloadCheckpointOptions { token: string; timeout?: number; signal?: AbortSignal }
export function checkpointBindingId(input: unknown): string;
export function checkpointToken(input: unknown, code?: string): string;
export function checkpointSignal(input: unknown): AbortSignal | undefined;
export function snapshotSaveDownloadCheckpointOptions(input: unknown): Readonly<SaveDownloadCheckpointOptions & { ttlMs: number; timeout: number }>;
export function snapshotReleaseDownloadCheckpointOptions(input: unknown): Readonly<ReleaseDownloadCheckpointOptions & { timeout: number }>;
export function checkpointHasCredentials(headers: Record<string, string>): boolean;
export function checkpointNonCredentialHeaders(headers: Record<string, string>): [string, string][];
export function checkpointRestoreEnvelope(input: unknown): { token: string; bindingId: string; request: unknown; refreshCredentials: boolean; timeout: number; signal?: AbortSignal; onProgress?: import('./types.ts').DownloadFileOptions['onProgress'] };
