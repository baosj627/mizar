import type { DownloadFileOptions, DownloadFileResult, UploadFileOptions, UploadFileResult, TransferProgress, LocationInfo, LocationListener, LocationOptions, LocationUnsubscribe, LocationWatchOptions, NetworkInfo, NetworkStatusListener, NetworkStatusUnsubscribe, SystemOperation, WindowInfo, KeyboardInfo } from '../../core/src/types.ts';
import type { MapContextEventWire } from '../../core/src/map-context.ts';
import type { ImageCompositionCapabilities } from '../../core/src/image-composition-features.ts';
import type { CryptoTaskCapabilities } from '../../core/src/crypto-tasks.ts';
export function createWebSystemRuntime(browser: Window | undefined, getWindowInfo?: (() => WindowInfo | Promise<WindowInfo>) | null, options?: {
  getViewBounds?: () => { top: number; height: number; width: number };
  getCameraRoot?: () => ParentNode;
  faceModuleURL?: string;
  faceWasmURL?: string;
  faceModelURL?: string;
  onKeyboardChange?: (info: { height: number; duration: number; viewportResized: boolean }) => void;
  onNetworkChange?: (info: NetworkInfo & { subscriptionId: string }) => void;
  onLocationChange?: (info: { subscriptionId: string; location?: LocationInfo; error?: { code: string; message: string } }) => void;
  onTransferProgress?: (info: TransferProgress & { taskId: string }) => void;
  onMapContextEvent?: (info: MapContextEventWire) => void;
  onRuntimeEvent?: (name: string, event: unknown) => void;
}): {
  operations: string[];
  ownsManagedFile(id: string): boolean;
  subscribeRuntimeEvent(name: string, listener: (event: unknown) => void): () => void;
  cryptoTaskCapabilities(): CryptoTaskCapabilities | null;
  keyboardCapabilities(): { read: boolean; subscribe: boolean };
  subscribeKeyboard(publish: (info: KeyboardInfo) => void): () => void;
  subscribeMapContext(publish: (info: MapContextEventWire) => void): () => void;
  /** Private transport. Runtime allowlists action names and validates each payload. */
  invoke(operation: 'getImageCompositionCapabilities', payload?: Record<string, never>): Promise<ImageCompositionCapabilities>;
  invoke(operation: string, payload?: unknown): Promise<unknown>;
  onNetworkStatusChange(listener: NetworkStatusListener): Promise<NetworkStatusUnsubscribe>;
  getLocation(options?: LocationOptions): Promise<LocationInfo>;
  watchLocation(listener: LocationListener, options?: LocationWatchOptions): Promise<LocationUnsubscribe>;
  downloadFile(options: DownloadFileOptions): Promise<DownloadFileResult>;
  uploadFile(options: UploadFileOptions): Promise<UploadFileResult>;
  dispose(): void;
};
