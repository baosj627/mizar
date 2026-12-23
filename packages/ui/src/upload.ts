import type { ChooseMediaOptions, ManagedMedia, TransferProgress, UploadFileOptions, UploadFileResult } from '@mizar/core';
export type MzUploadStatus = 'selected' | 'queued' | 'uploading' | 'transferred' | 'error' | 'cancelled';
export type MzUploadRequest = Omit<UploadFileOptions, 'fileId' | 'signal' | 'onProgress'>;
export interface MzUploadItem { file: ManagedMedia; status: MzUploadStatus; progress: TransferProgress | null; response?: UploadFileResult; error?: { code: string; message: string } }
export interface MzUploadSnapshot { items: MzUploadItem[]; choosing: boolean; hidden: boolean; disposed: boolean; cleanupPending: number }
export interface MzUploadError { operation: 'choose' | 'upload' | 'preview' | 'release'; fileId?: string; error: unknown }
export interface MzUploadProps {
  upload?: MzUploadRequest; choose?: Omit<ChooseMediaOptions, 'count' | 'signal'>;
  maxCount?: number; maxFileBytes?: number; maxTotalBytes?: number; concurrency?: number; maxPending?: number;
  disabled?: boolean; cancelOnHide?: boolean; title?: string;
}
