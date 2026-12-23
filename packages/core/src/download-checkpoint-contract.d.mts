export const CHECKPOINT_FILES: 16;
export const CHECKPOINT_FILE_BYTES: number;
export const CHECKPOINT_METADATA_BYTES: number;
export { CHECKPOINT_DEFAULT_TTL, CHECKPOINT_MAX_TTL, checkpointBindingId, checkpointToken, checkpointSignal, snapshotSaveDownloadCheckpointOptions, snapshotReleaseDownloadCheckpointOptions, checkpointHasCredentials, checkpointNonCredentialHeaders, checkpointRestoreEnvelope } from './download-checkpoint-options.mjs';
export type { SaveDownloadCheckpointOptions, ReleaseDownloadCheckpointOptions } from './download-checkpoint-options.mjs';
export const CHECKPOINT_PHYSICAL_TASKS: 4;
export type DownloadCheckpointSource = 'android-owned-checkpoint' | 'ios-owned-checkpoint' | 'harmony-owned-checkpoint';
export const CHECKPOINT_SOURCES: readonly DownloadCheckpointSource[];
export const checkpointOperations: readonly string[];
export const checkpointProtectedFields: readonly string[];
export interface DownloadCheckpointCapabilities { version: 1; save: boolean; restore: boolean; release: boolean; source: DownloadCheckpointSource; scope: 'process-restart'; authentication: 'os-vault'; background: false; maxCheckpoints: 16; maxFileBytes: number; metadataReservationBytes: number; defaultTtlMs: number; maxTtlMs: number; maxPhysicalTasks: 4 }
export interface DownloadCheckpointReceipt { token: string; expiresAt: number; receivedBytes: number; totalBytes: number; maxBytes: number; source: DownloadCheckpointSource }
export interface ProtectedDownloadCheckpoint { format: 'MIZAR-DOWNLOAD-CHECKPOINT-2'; checkpointId: string; namespaceHash: string; productHash: string; ownerId: string; resourceId: string; bindingHash: string; urlHash: string; headersHash: string; hadCredentials: boolean; maximumBytes: number; receivedBytes: number; totalBytes: number; strongETag: string; prefixHash: string; fileInode: string; fileDevice: string | null; createdAt: number; expiresAt: number; chargedBytes: number; tokenHash: string; state: 'preparing' | 'ready' | 'claimed' | 'retiring'; claimEpoch: string | null; claimOwnerId: string | null; claimResourceId: string | null; revision: number }
export function checkpointRequestId(input: unknown, code?: string): string;
export function validateDownloadCheckpointCapabilities(input: unknown): DownloadCheckpointCapabilities;
export function validateDownloadCheckpointReceipt(input: unknown, source: DownloadCheckpointSource, now?: number): DownloadCheckpointReceipt;
export function validateProtectedDownloadCheckpoint(input: unknown): ProtectedDownloadCheckpoint;
