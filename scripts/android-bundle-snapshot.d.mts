export interface AndroidSnapshotAsset { name: string; bytes: number; sha256: string }
export interface AndroidCompilationSnapshot { sequence: number; files: Map<string, Buffer> }
export const ANDROID_SNAPSHOT_ASSET_MAX_BYTES: number;
export const ANDROID_SNAPSHOT_MAX_ASSETS: number;
export function validateAndroidSnapshotAssets(value: unknown): AndroidSnapshotAsset[];
export function readAndroidCompilationSnapshot(options: { origin: string; packet: { sequence: number; assets: AndroidSnapshotAsset[] }; signal?: AbortSignal; isCurrent?: () => boolean }): Promise<AndroidCompilationSnapshot | null>;
export function createAndroidBundleSnapshotServer(options: { session: string; signal?: AbortSignal }): Promise<{
  port: number;
  readonly revision: number | undefined;
  publish(snapshot: AndroidCompilationSnapshot, options?: { isCurrent?: () => boolean }): Promise<boolean>;
  close(): Promise<void>;
}>;
