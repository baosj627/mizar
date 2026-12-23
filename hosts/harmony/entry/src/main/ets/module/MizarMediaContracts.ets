import { DocumentFileLease } from './MizarDocumentAccess';

/** File ownership contracts do not import optional codecs or playback engines. */
export interface MizarAudioFiles {
  acquireTransferFile(id: string): string | undefined;
  releaseTransferFile(id: string): void;
  ownedMediaDirectory(): string;
  reserveDownload(id: string, bytes: number): boolean;
  registerDownload(id: string, path: string): boolean;
  discardOwnedManagedFile(id: string, path: string): void;
}
export interface VideoFiles {
  acquireDocumentFileLease(id: string): DocumentFileLease | undefined;
  releaseDocumentFileLease(token: string): boolean;
}
export interface PixelFiles {
  active(): boolean;
  acquireDocumentFileLease(id: string): DocumentFileLease | undefined;
  releaseDocumentFileLease(token: string): boolean;
  ownedMediaDirectory(): string;
  reserveDownload(id: string, size: number): boolean;
  registerDownload(id: string, path: string): boolean;
  discardCaptureFile(id: string, path: string): void;
  releaseCapturedFile(id: string): boolean;
}
