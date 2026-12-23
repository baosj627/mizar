import { common } from '@kit.AbilityKit';
import { camera, cameraPicker } from '@kit.CameraKit';
import { photoAccessHelper } from '@kit.MediaLibraryKit';
import { media } from '@kit.MediaKit';
import { customScan, scanBarcode, scanCore } from '@kit.ScanKit';
import { fileIo, fileUri, picker } from '@kit.CoreFileKit';
import { router } from '@kit.ArkUI';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { MizarImageProcessor, MizarImageError, ImageFiles, ImageArgs } from './MizarImageProcessor';

export interface CaptureArgs { requestId?: string; timeout?: number; scanType?: string[]; onlyFromCamera?: boolean; count?: number; mediaType?: string[]; sourceType?: string[]; maxDuration?: number; extensions?: string[]; maxBytes?: number; maxVideoBytes?: number }
export interface CaptureFiles extends ImageFiles {
  ownedMediaDirectory(): string;
  reserveDownload(id: string, maximum: number, streaming?: boolean): boolean;
  registerDownload(id: string, path: string): boolean;
  cancelDownloadReservation(id: string): void;
  discardCaptureFile(id: string, path: string): void;
}
interface CapturedFile { id: string; path: string; type: string; size: number; name: string; mimeType?: string; duration?: number; width?: number; height?: number; hasAudio?: boolean }
interface CapturedVideoMetadata { duration: number; width: number; height: number; hasAudio: boolean; mimeType?: string }
interface CaptureResult { files: CapturedFile[] }
interface DocumentFile { id: string; path: string; size: number; name?: string }
interface DocumentResult { files: DocumentFile[]; source: string }
interface ScanResult { result: string; scanType: string; format: string }
export interface ScannerControls { albumAllowed: boolean; albumBusy: boolean; torchSupported: boolean; torchOn: boolean; torchPending: boolean; message: string }
export interface ScannerRoute { captureToken: string }
export class MizarCaptureError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

export interface CaptureOwner { disposed: boolean }
/** One process-wide owner for Scan Kit, system pickers and embedded CameraKit. */
export class MizarCaptureSession {
  static current: MizarCaptureSession | undefined = undefined;
  // A late native release failure can arrive after its output was detached.
  // Unlike a session field, this process-lifetime gate also protects new owners.
  static quarantined: boolean = false;
  owner: CaptureOwner;
  id: string;
  token: string = util.generateRandomUUID(false);
  scan: boolean;
  document: boolean = false;
  args: CaptureArgs;
  terminal: boolean = false;
  timer: number = -1;
  routePending: boolean = false;
  pickerPending: boolean = false;
  mounted: boolean = false;
  starting: boolean = false;
  stopping: boolean = false;
  initialized: boolean = false;
  dismiss: (() => void) | undefined = undefined;
  resolve: (value: Object) => void;
  reject: (error: MizarCaptureError) => void;
  albumBusy: boolean = false;
  albumVisible: boolean = false;
  albumCleanupUnknown: boolean = false;
  openAlbum: (() => Promise<void>) | undefined = undefined;
  cancelAlbumImage: (() => void) | undefined = undefined;
  controlsChanged: ((state: ScannerControls) => void) | undefined = undefined;
  private context: common.UIAbilityContext | undefined;
  private view: customScan.ViewControl | undefined;
  private liveGeneration: number = 0;
  private liveRunning: boolean = false;
  private scanQueue: Promise<void> = Promise.resolve();
  private pageVisible: boolean = true;
  private foregroundWait: ((ready: boolean) => void) | undefined = undefined;
  private torchManager: camera.CameraManager | undefined = undefined;
  private torchObserverPending: boolean = false;
  private torchSupported: boolean = false;
  private torchOn: boolean = false;
  private torchPending: boolean = false;
  private torchDesired: boolean | undefined = undefined;
  private torchTimer: number = -1;
  private message: string = '对准即可自动识别';
  private torchEvent: (error: BusinessError, state: camera.TorchStatusInfo) => void = (error: BusinessError, state: camera.TorchStatusInfo): void => {
    if (!this.active() || !this.initialized) return;
    if (error && error.code !== 0) { this.clearTorchWait(); this.torchSupported = false; this.fail('MEDIA_ERROR', 'Flashlight device state could not be confirmed.'); return; }
    if (!state || typeof state.isTorchActive !== 'boolean') return;
    // lightingFlash is only a dim-light hint. Only this actual device callback
    // may display an active flashlight; a setter return never lights the icon.
    this.torchOn = state.isTorchActive;
    if (this.torchDesired === state.isTorchActive) { this.clearTorchWait(); this.message = '对准即可自动识别'; }
    this.notifyControls();
  };
  constructor(owner: CaptureOwner, id: string, scan: boolean, args: CaptureArgs, resolve: (value: Object) => void, reject: (error: MizarCaptureError) => void, context?: common.UIAbilityContext) {
    this.owner = owner; this.id = id; this.scan = scan; this.args = args; this.resolve = resolve; this.reject = reject; this.context = context;
  }
  active(): boolean { return !this.terminal && !this.owner.disposed && MizarCaptureSession.current === this; }
  start(view: customScan.ViewControl): void {
    if (!this.active() || this.starting) return;
    this.starting = true;
    try {
      const options: scanBarcode.ScanOptions = { scanTypes: this.types(), enableMultiMode: false, enableAlbum: false };
      customScan.init(options); this.initialized = true; this.view = view;
      this.runLive(); this.observeTorch();
    } catch (error) { this.fail((error as BusinessError).code === 201 ? 'PERMISSION_DENIED' : 'SYSTEM_ERROR', 'Scanner could not start.'); }
  }
  private runLive(): void {
    if (!this.active() || !this.view || this.albumBusy || this.albumVisible) return;
    const generation = ++this.liveGeneration;
    this.liveRunning = true;
    try {
      customScan.start(this.view, (error: BusinessError, results: scanBarcode.ScanResult[]): void => {
        if (!this.active() || this.albumBusy || this.albumVisible || generation !== this.liveGeneration) return;
        if (error) { this.fail(error.code === 201 ? 'PERMISSION_DENIED' : 'SYSTEM_ERROR', 'Scanner failed.'); return; }
        if (!Array.isArray(results)) { this.fail('SYSTEM_ERROR', 'Scanner returned invalid candidates.'); return; }
        for (const value of results) {
          if (!value || typeof value.originalValue !== 'string') continue;
          const format = MizarCaptureSession.format(value.scanType);
          if (format.length === 0 || value.originalValue.length === 0) continue;
          const type = format === 'qr_code' ? 'qrCode' : 'barCode';
          if (!(this.args.scanType ?? ['qrCode', 'barCode']).includes(type)) continue;
          if (value.originalValue.length > 65536) { this.fail('RESOURCE_EXHAUSTED', 'Scanned text exceeds 65536 characters.'); return; }
          const result: ScanResult = { result: value.originalValue, scanType: type, format: format };
          this.finish(result); return;
        }
      });
    } catch (error) { this.fail((error as BusinessError).code === 201 ? 'PERMISSION_DENIED' : 'SYSTEM_ERROR', 'Scanner could not start.'); }
  }
  controls(): ScannerControls {
    const state: ScannerControls = { albumAllowed: this.scan && this.args.onlyFromCamera !== true && this.openAlbum !== undefined,
      albumBusy: this.albumBusy, torchSupported: this.torchSupported && this.initialized, torchOn: this.torchOn,
      torchPending: this.torchPending, message: this.message };
    return state;
  }
  private notifyControls(): void { if (this.active()) this.controlsChanged?.(this.controls()); }
  reportScannerMessage(message: string): void { if (this.active()) { this.message = message; this.notifyControls(); } }
  pageVisibility(visible: boolean): void {
    this.pageVisible = visible;
    if (visible && this.active() && AppStorage.get<boolean>('mizarLocationForeground') !== false) { const wait = this.foregroundWait; this.foregroundWait = undefined; wait?.(true); }
    if (!visible && !this.albumVisible) this.fail('CANCELLED', 'Scanner page hidden.');
  }
  private waitForForeground(): Promise<boolean> {
    if (!this.active()) return Promise.resolve(false);
    if (this.pageVisible && AppStorage.get<boolean>('mizarLocationForeground') !== false) return Promise.resolve(true);
    return new Promise<boolean>((resolve: (ready: boolean) => void): void => { this.foregroundWait = resolve; });
  }
  private enqueue(work: () => Promise<void>): Promise<void> {
    const pending = this.scanQueue.then(work);
    this.scanQueue = pending.then((): void => {}, (): void => {}); return pending;
  }
  async selectAlbum(): Promise<void> {
    if (!this.active() || this.albumBusy || this.args.onlyFromCamera === true || !this.openAlbum || !this.initialized) return;
    this.albumBusy = true; this.pickerPending = true; this.albumVisible = true; this.liveGeneration++;
    this.message = '选择一张包含二维码或条码的图片'; this.notifyControls();
    let paused = false;
    try {
      if (!this.closeTorch()) { this.fail('MEDIA_ERROR', 'Flashlight could not be closed before selecting an image.'); return; }
      await this.enqueue(async (): Promise<void> => { if (this.initialized && this.liveRunning) { await customScan.stop(); this.liveRunning = false; } });
      paused = true;
      if (this.active()) await this.openAlbum();
    } catch (_) { if (!paused) this.fail('SYSTEM_ERROR', 'Scanner could not pause for photo selection.'); else this.reportScannerMessage('暂时无法打开相册，请重试'); }
    finally {
      this.albumVisible = false;
      if (this.active()) {
        const ready = await this.waitForForeground();
        if (ready && this.active()) { this.albumBusy = false; this.notifyControls(); this.runLive(); }
      }
      this.albumBusy = false; if (!this.albumCleanupUnknown) this.pickerPending = false; this.cleanup();
    }
  }
  async albumReturned(): Promise<boolean> { this.albumVisible = false; return this.waitForForeground(); }
  private observeTorch(): void {
    if (!this.active() || !this.context) return;
    try {
      if (typeof customScan.openFlashLight !== 'function' || typeof customScan.closeFlashLight !== 'function' ||
        typeof customScan.getFlashLightStatus !== 'function') return;
      const manager = camera.getCameraManager(this.context);
      if (!manager.isTorchSupported()) return;
      manager.on('torchStatusChange', this.torchEvent);
      this.torchManager = manager; this.torchSupported = true;
    } catch (_) { this.torchSupported = false; }
    this.notifyControls();
  }
  private clearTorchWait(): void {
    if (this.torchTimer !== -1) clearTimeout(this.torchTimer); this.torchTimer = -1;
    this.torchDesired = undefined; this.torchPending = false;
  }
  toggleTorch(): void {
    if (!this.active() || !this.initialized || this.albumBusy || this.torchPending || !this.torchSupported) return;
    const wanted = !this.torchOn; this.torchDesired = wanted; this.torchPending = true; this.notifyControls();
    this.torchTimer = setTimeout((): void => {
      if (!this.active() || this.torchDesired === undefined) return;
      // No acknowledgement means unknown, never an optimistic lit icon.
      this.clearTorchWait(); this.torchSupported = false;
      // Unknown torch state cannot leave this scanner's camera running behind
      // a disabled icon. Terminate and await its own stop/release obligation.
      this.fail('MEDIA_ERROR', 'Flashlight device state could not be confirmed.');
    }, 2000);
    try { if (wanted) customScan.openFlashLight(); else customScan.closeFlashLight(); }
    catch (_) { this.clearTorchWait(); this.torchSupported = false; this.fail('MEDIA_ERROR', 'Flashlight request failed.'); }
  }
  private closeTorch(): boolean {
    this.clearTorchWait();
    if (!this.initialized) return true;
    // Missing torch APIs with no possible request are a truly unsupported
    // scanner, not a failed ON/OFF transaction. Never control a global owner.
    if (typeof customScan.closeFlashLight !== 'function' || typeof customScan.getFlashLightStatus !== 'function') return !this.torchSupported && !this.torchOn;
    try { customScan.closeFlashLight(); return customScan.getFlashLightStatus() === false; }
    catch (_) { return false; }
  }
  private types(): scanCore.ScanType[] {
    const output: scanCore.ScanType[] = [];
    const types = this.args.scanType ?? ['qrCode', 'barCode'];
    if (types.includes('qrCode')) output.push(scanCore.ScanType.QR_CODE);
    if (types.includes('barCode')) output.push(scanCore.ScanType.CODE128_CODE, scanCore.ScanType.CODE39_CODE, scanCore.ScanType.CODE93_CODE,
      scanCore.ScanType.CODABAR_CODE, scanCore.ScanType.EAN13_CODE, scanCore.ScanType.EAN8_CODE, scanCore.ScanType.ITF14_CODE,
      scanCore.ScanType.UPC_A_CODE, scanCore.ScanType.UPC_E_CODE);
    return output;
  }
  static format(type: scanCore.ScanType): string {
    switch (type) {
      case scanCore.ScanType.QR_CODE: return 'qr_code';
      case scanCore.ScanType.CODE128_CODE: return 'code_128';
      case scanCore.ScanType.CODE39_CODE: return 'code_39';
      case scanCore.ScanType.CODE93_CODE: return 'code_93';
      case scanCore.ScanType.CODABAR_CODE: return 'codabar';
      case scanCore.ScanType.EAN13_CODE: return 'ean_13';
      case scanCore.ScanType.EAN8_CODE: return 'ean_8';
      case scanCore.ScanType.ITF14_CODE: return 'itf';
      case scanCore.ScanType.UPC_A_CODE: return 'upc_a';
      case scanCore.ScanType.UPC_E_CODE: return 'upc_e';
      default: return '';
    }
  }
  fail(code: string, message: string): void { if (!this.terminal) { this.end(); this.reject(new MizarCaptureError(code, message)); } }
  finish(result: Object): void { if (this.active()) { this.end(); this.resolve(result); } }
  private end(): void {
    this.terminal = true; if (this.timer !== -1) clearTimeout(this.timer); this.timer = -1;
    this.liveGeneration++; this.closeTorch(); // Stop/release below is the fail-closed fallback even if OFF cannot be confirmed.
    const wait = this.foregroundWait; this.foregroundWait = undefined; wait?.(false);
    this.cancelAlbumImage?.(); this.controlsChanged = undefined;
    if (this.torchManager) {
      this.torchObserverPending = true;
      // CameraKit forbids unregistering inside the status callback itself.
      // Queue teardown after that callback returns and before scan release.
      void this.enqueue(async (): Promise<void> => {
        try { this.torchManager?.off('torchStatusChange', this.torchEvent); this.torchManager = undefined; }
        catch (_) { MizarCaptureSession.quarantined = true; } // Keep the real observer obligation; never claim full teardown.
        finally { this.torchObserverPending = false; this.cleanup(); }
      });
    }
    // Mark before dismissing: page disappearance can synchronously re-enter cleanup.
    if (this.initialized) this.stopping = true;
    const dismiss = this.dismiss; if (dismiss) { try { dismiss(); } catch (_) {} }
    if (this.initialized) void this.enqueue(async (): Promise<void> => { await this.shutdown(); });
    this.cleanup();
  }
  private async shutdown(): Promise<void> {
    try { await customScan.stop(); } catch (_) {}
    try { await customScan.release(); } catch (_) { return; } // Fail closed: never let another owner steal an unreleased singleton.
    this.initialized = false; this.stopping = false; this.cleanup();
  }
  detached(): void { this.mounted = false; this.dismiss = undefined; this.fail('CANCELLED', 'Scanner page closed.'); this.cleanup(); }
  cleanup(): void {
    if (this.terminal && !this.routePending && !this.pickerPending && !this.mounted && !this.stopping && !this.torchObserverPending && MizarCaptureSession.current === this) MizarCaptureSession.current = undefined;
  }
}

export class MizarCapture implements CaptureOwner {
  disposed: boolean = false;
  private context: common.UIAbilityContext;
  private files: CaptureFiles;
  private authorize: () => Promise<boolean>;
  private albumImages: MizarImageProcessor | undefined = undefined;
  constructor(context: common.UIAbilityContext, files: CaptureFiles, authorize: () => Promise<boolean>) { this.context = context; this.files = files; this.authorize = authorize; }
  static handles(action: string): boolean { return action === 'scanCode' || action === 'cancelCapture' || action === 'chooseMedia' || action === 'capturePhoto' || action === 'captureVideo' || action === 'chooseFile'; }
  static scannerAvailable(): boolean { return canIUse('SystemCapability.Multimedia.Scan.ScanBarcode'); }
  static cameraAvailable(): boolean { return canIUse('SystemCapability.Multimedia.Camera.Core'); }
  static videoAvailable(): boolean { return MizarCapture.cameraAvailable() && canIUse('SystemCapability.Multimedia.Media.AVMetadataExtractor'); }
  invoke(action: string, args: CaptureArgs): Promise<Object | null> {
    if (!args || typeof args !== 'object' || Array.isArray(args)) return Promise.reject(new MizarCaptureError('INVALID_ARGUMENT', 'Capture arguments must be an object.'));
    const id = args.requestId ?? util.generateRandomUUID(false);
    if (typeof id !== 'string' || id.length < 1 || id.length > 256 || (action === 'cancelCapture' && args.requestId === undefined)) return Promise.reject(new MizarCaptureError('INVALID_ARGUMENT', 'Invalid requestId.'));
    if (action === 'cancelCapture') { const pending = MizarCaptureSession.current; if (pending?.owner === this && pending.id === id) pending.fail('CANCELLED', 'Capture cancelled.'); return Promise.resolve(null); }
    const timeout = args.timeout ?? 120000;
    if (!Number.isInteger(timeout) || timeout < 1 || timeout > 600000) return Promise.reject(new MizarCaptureError('INVALID_ARGUMENT', 'Invalid capture timeout.'));
    const scan = action === 'scanCode';
    const document = action === 'chooseFile';
    if (document) {
      const count = args.count ?? 1, maximum = args.maxBytes ?? 50 * 1024 * 1024;
      if (typeof args.requestId !== 'string' || id.length > 160 || Object.keys(args).some((key: string): boolean => !['requestId', 'timeout', 'count', 'maxBytes', 'extensions'].includes(key)) || (args.count !== undefined && typeof args.count !== 'number') || (args.maxBytes !== undefined && typeof args.maxBytes !== 'number') || (args.timeout !== undefined && typeof args.timeout !== 'number') || !Number.isInteger(count) || count < 1 || count > 9 || !Number.isInteger(maximum) || maximum < 1 || maximum > 50 * 1024 * 1024) return Promise.reject(new MizarCaptureError('INVALID_ARGUMENT', 'Invalid document selection limits.'));
      if (args.extensions !== undefined && (!Array.isArray(args.extensions) || args.extensions.length < 1 || args.extensions.length > 20 || args.extensions.some((value: string): boolean => typeof value !== 'string' || !/^[a-z0-9]{1,16}$/.test(value) || /[^a-z0-9]/.test(value)))) return Promise.reject(new MizarCaptureError('INVALID_ARGUMENT', 'Invalid document extensions.'));
    } else if (scan) {
      if (!MizarCapture.scannerAvailable()) return Promise.reject(new MizarCaptureError('UNSUPPORTED', 'Scan Kit is unavailable on this device.'));
      if (args.onlyFromCamera !== undefined && typeof args.onlyFromCamera !== 'boolean') return Promise.reject(new MizarCaptureError('INVALID_ARGUMENT', 'Invalid onlyFromCamera.'));
      const types = args.scanType ?? ['qrCode', 'barCode'];
      if (!Array.isArray(types) || !types.length || types.some((type: string): boolean => type !== 'qrCode' && type !== 'barCode')) return Promise.reject(new MizarCaptureError('INVALID_ARGUMENT', 'Invalid scanType.'));
    } else {
      const sources = args.sourceType ?? ['album'], types = args.mediaType ?? ['image'], count = args.count ?? 1;
      if (args.maxVideoBytes !== undefined && (!Number.isSafeInteger(args.maxVideoBytes) || args.maxVideoBytes < 1 || args.maxVideoBytes > 100 * 1024 * 1024 || count !== 1 ||
        !Array.isArray(types) || types.length !== 1 || types[0] !== 'video' || action === 'capturePhoto')) return Promise.reject(new MizarCaptureError('INVALID_ARGUMENT', 'Invalid single-video size limit.'));
      if (Object.keys(args).some((key: string): boolean => !['requestId', 'timeout', 'count', 'mediaType', 'sourceType', 'maxDuration', 'maxVideoBytes'].includes(key)) ||
        !Array.isArray(sources) || !sources.length || sources.some((v: string): boolean => v !== 'album' && v !== 'camera') ||
        !Array.isArray(types) || !types.length || types.some((v: string): boolean => v !== 'image' && v !== 'video') || !Number.isInteger(count) || count < 1 || count > 9) return Promise.reject(new MizarCaptureError('INVALID_ARGUMENT', 'Invalid media selection options.'));
      const cameraOnly = sources.length === 1 && sources[0] === 'camera';
      const privateCameraAction = action === 'capturePhoto' || action === 'captureVideo';
      if (privateCameraAction && (!cameraOnly || types.length !== 1 || types[0] !== (action === 'captureVideo' ? 'video' : 'image') || count !== 1)) {
        return Promise.reject(new MizarCaptureError('INVALID_ARGUMENT', 'Camera action requires its declared media type, camera-only and count 1.'));
      }
      if (sources.includes('camera') && (!cameraOnly || types.length !== 1 || count !== 1)) return Promise.reject(new MizarCaptureError('UNSUPPORTED', 'Camera capture requires camera-only, one media type and count 1.'));
      if (args.maxDuration !== undefined && (!cameraOnly || types.length !== 1 || types[0] !== 'video')) return Promise.reject(new MizarCaptureError('INVALID_ARGUMENT', 'maxDuration applies only to camera video recording.'));
      if (cameraOnly && types[0] === 'video') {
        const duration = args.maxDuration ?? 10;
        if ((args.maxDuration !== undefined && typeof args.maxDuration !== 'number') || !Number.isInteger(duration) || duration < 3 || duration > 60) return Promise.reject(new MizarCaptureError('INVALID_ARGUMENT', 'maxDuration must be an integer from 3 to 60 seconds.'));
      }
      if (cameraOnly && !MizarCapture.cameraAvailable()) return Promise.reject(new MizarCaptureError('UNSUPPORTED', 'System camera picker is unavailable on this device.'));
      if (cameraOnly && types[0] === 'video' && !MizarCapture.videoAvailable()) return Promise.reject(new MizarCaptureError('UNSUPPORTED', 'System video metadata validation is unavailable on this device.'));
    }
    if (this.disposed) return Promise.reject(new MizarCaptureError('CANCELLED', 'Runtime disposed.'));
    if (MizarCaptureSession.current || MizarCaptureSession.quarantined) return Promise.reject(new MizarCaptureError('RESOURCE_EXHAUSTED', 'Another capture or media picker is active or requires an app restart.'));
    return new Promise<Object>((resolve: (value: Object) => void, reject: (error: MizarCaptureError) => void): void => {
      const session = new MizarCaptureSession(this, id, scan, args, resolve, reject, this.context); MizarCaptureSession.current = session;
      session.document = document;
      if (scan && args.onlyFromCamera !== true) session.openAlbum = (): Promise<void> => this.chooseScannerAlbum(session);
      session.timer = setTimeout((): void => { session.fail('TIMEOUT', 'Capture timed out.'); }, timeout);
      if (scan) this.openScanner(session); else if (document) this.chooseDocuments(session); else this.choose(session);
    });
  }
  private async chooseScannerAlbum(session: MizarCaptureSession): Promise<void> {
    let selected: CapturedFile | undefined = undefined;
    const imageRequestId = `scanner-image-${session.token}`;
    try {
      const options: photoAccessHelper.PhotoSelectOptions = { MIMEType: photoAccessHelper.PhotoViewMIMETypes.IMAGE_TYPE, maxSelectNumber: 1 };
      // System selection grants access only to the selected URI. Do not request
      // READ_IMAGEVIDEO, save into the album, upload or open scanned content.
      const result = await new photoAccessHelper.PhotoViewPicker().select(options);
      if (!session.active()) return;
      if (!await session.albumReturned() || !session.active()) return;
      if (!result.photoUris.length) { session.reportScannerMessage('已取消选择，继续扫一扫'); return; }
      if (result.photoUris.length !== 1 || typeof result.photoUris[0] !== 'string' || !result.photoUris[0]) {
        session.reportScannerMessage('未能读取选中的图片，请重新选择'); return;
      }
      selected = await this.copy(session, result.photoUris[0], util.generateRandomUUID(false), 'image', 'bin', 50 * 1024 * 1024, false);
      if (!session.active()) return;
      session.reportScannerMessage('正在识别图片…');
      if (!this.albumImages) this.albumImages = new MizarImageProcessor(this.files, this.files.ownedMediaDirectory(), this.context);
      const imageArgs: ImageArgs = { requestId: imageRequestId, fileId: selected.id, scanType: session.args.scanType ?? ['qrCode', 'barCode'], timeout: 30000 };
      const imageCancel: ImageArgs = { requestId: imageRequestId };
      session.cancelAlbumImage = (): void => { void this.albumImages?.invoke('cancelImageProcess', imageCancel).catch((_error: Error): void => {}); };
      // This is the existing EXIF-normalizing bounded ImageKit/ScanKit backend,
      // not a second capture invocation competing for the process camera slot.
      const receipt = await this.albumImages.scanImageForCapture(imageArgs);
      if (!receipt.physicalEnded) {
        session.albumCleanupUnknown = true; MizarCaptureSession.quarantined = true;
        session.fail('MEDIA_ERROR', 'Selected image cleanup was not acknowledged.'); return;
      }
      if (receipt.errorCode) throw new MizarImageError(receipt.errorCode, receipt.message ?? 'Selected image recognition did not complete.');
      const value = receipt.result;
      if (!session.active()) return;
      const accepted = ['qr_code', 'code_128', 'code_39', 'code_93', 'codabar', 'ean_13', 'ean_8', 'itf', 'upc_a', 'upc_e'];
      const requested = session.args.scanType ?? ['qrCode', 'barCode'];
      if (!value || typeof value.result !== 'string' || !value.result || value.result.length > 65536 ||
        !accepted.includes(value.format) || value.scanType !== (value.format === 'qr_code' ? 'qrCode' : 'barCode') || !requested.includes(value.scanType)) {
        session.reportScannerMessage('图片中未识别到所需二维码或条码'); return;
      }
      session.finish(value);
    } catch (error) {
      if (!session.active()) return;
      if (error instanceof MizarImageError && error.message === 'No requested code was detected in the image.') session.reportScannerMessage('图片中未识别到二维码或条码，请重新选择');
      else if ((error as BusinessError).code === 13900042) session.reportScannerMessage('已取消选择，继续扫一扫');
      else if (error instanceof MizarImageError && error.code === 'RESOURCE_EXHAUSTED') session.reportScannerMessage('图片较大或正在处理，请稍后重试');
      else session.reportScannerMessage('无法识别这张图片，请重新选择');
    } finally {
      session.cancelAlbumImage = undefined;
      if (selected && !session.albumCleanupUnknown) this.files.discardCaptureFile(selected.id, new fileUri.FileUri(selected.path).path);
    }
  }
  private async chooseDocuments(session: MizarCaptureSession): Promise<void> {
    const created: DocumentFile[] = [];
    session.pickerPending = true;
    try {
      const options = new picker.DocumentSelectOptions(); options.maxSelectNumber = session.args.count ?? 1;
      const extensions = session.args.extensions ?? [];
      if (extensions.length) options.fileSuffixFilters = ['Documents|' + Array.from(new Set<string>(extensions)).map((value: string): string => '.' + value).join(',')];
      const uris = await new picker.DocumentViewPicker(this.context).select(options);
      if (!session.active()) return;
      if (!uris.length) throw new MizarCaptureError('CANCELLED', 'No documents were selected.');
      if (uris.length > (session.args.count ?? 1)) throw new MizarCaptureError('MEDIA_ERROR', 'The selected batch exceeds count.');
      for (const uri of uris) {
        if (!session.active()) throw new MizarCaptureError('CANCELLED', 'Document selection cancelled.');
        let name = '';
        try { name = new fileUri.FileUri(uri).name; } catch (_) { /* A name is optional unless suffix filtering requires it. */ }
        if (name && (name.length > 1024 || /[\u0000-\u001f\u007f-\u009f]/.test(name))) throw new MizarCaptureError('MEDIA_ERROR', 'Invalid document name.');
        const dot = name ? name.lastIndexOf('.') : -1;
        if (extensions.length && (dot < 0 || !extensions.includes(name.substring(dot + 1).toLowerCase()))) throw new MizarCaptureError('MEDIA_ERROR', 'Document extension does not match.');
        const suffix = name.toLowerCase().endsWith('.pdf') ? 'pdf' : 'bin';
        const id = util.generateRandomUUID(false), path = `${this.files.ownedMediaDirectory()}/mizar-document-${id}.${suffix}`;
        let input: fileIo.File | undefined = undefined, output: fileIo.File | undefined = undefined;
        try {
          input = fileIo.openSync(uri, fileIo.OpenMode.READ_ONLY);
          const metadata = fileIo.statSync(input.fd), size = metadata.size;
          if (!metadata.isFile() || !Number.isSafeInteger(size) || size < 0) throw new MizarCaptureError('MEDIA_ERROR', 'Document is not a regular file with a valid size.');
          if (size > (session.args.maxBytes ?? 50 * 1024 * 1024)) throw new MizarCaptureError('RESOURCE_EXHAUSTED', 'Document exceeds maxBytes.');
          if (!this.files.reserveDownload(id, size)) throw new MizarCaptureError('RESOURCE_EXHAUSTED', 'Owned cache quota exhausted (256 MiB / 128 resources).');
          output = fileIo.openSync(path, fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.TRUNC | fileIo.OpenMode.NOFOLLOW);
          const buffer = new ArrayBuffer(65536); let total = 0;
          while (true) {
            const length = await fileIo.read(input.fd, buffer);
            if (!session.active()) throw new MizarCaptureError('CANCELLED', 'Document selection cancelled.');
            if (length === 0) break;
            if (length > size - total) throw new MizarCaptureError('MEDIA_ERROR', 'Document changed while copying.');
            let offset = 0;
            while (offset < length) {
              if (!session.active()) throw new MizarCaptureError('CANCELLED', 'Document selection cancelled.');
              const written = await fileIo.write(output.fd, buffer.slice(offset, length));
              if (written <= 0 || written > length - offset) throw new MizarCaptureError('MEDIA_ERROR', 'Document write failed.');
              offset += written;
            }
            total += length;
          }
          fileIo.closeSync(output); output = undefined;
          if (total !== size || !session.active() || !this.files.registerDownload(id, path)) throw new MizarCaptureError('MEDIA_ERROR', 'Document could not be registered.');
          const file: DocumentFile = { id: id, path: fileUri.getUriFromPath(path), size: total };
          if (name) file.name = name;
          created.push(file);
        } catch (error) {
          if (output) { try { fileIo.closeSync(output); } catch (_) {} output = undefined; }
          this.files.discardCaptureFile(id, path); throw error as Error;
        } finally {
          if (input) { try { fileIo.closeSync(input); } catch (_) {} }
          if (output) { try { fileIo.closeSync(output); } catch (_) {} }
        }
      }
      if (!session.active()) throw new MizarCaptureError('CANCELLED', 'Document selection cancelled.');
      const result: DocumentResult = { files: created, source: 'system' }; session.finish(result);
    } catch (error) {
      for (const file of created) this.files.discardCaptureFile(file.id, new fileUri.FileUri(file.path).path);
      if (error instanceof MizarCaptureError) session.fail(error.code, error.message);
      else session.fail((error as BusinessError).code === 201 ? 'PERMISSION_DENIED' : (error as BusinessError).code === 801 ? 'UNSUPPORTED' : 'MEDIA_ERROR', 'Document selection or private copy failed.');
    } finally { session.pickerPending = false; session.cleanup(); }
  }
  private async openScanner(session: MizarCaptureSession): Promise<void> {
    try {
      if (!await this.authorize()) { session.fail('PERMISSION_DENIED', 'Camera permission was denied.'); return; }
      if (!session.active()) return;
      if (AppStorage.get<boolean>('mizarLocationForeground') === false) { session.fail('CANCELLED', 'Host left the foreground.'); return; }
      session.routePending = true;
      const route: ScannerRoute = { captureToken: session.token };
      try { await router.pushUrl({ url: 'pages/Scanner', params: route }); }
      finally { session.routePending = false; session.cleanup(); }
    } catch (_) { session.fail('SYSTEM_ERROR', 'Scanner page could not open.'); }
  }
  private async choose(session: MizarCaptureSession): Promise<void> {
    const cameraOnly = session.args.sourceType?.includes('camera') === true;
    const created: CapturedFile[] = [];
    let cameraId: string | undefined = undefined;
    let cameraPath: string | undefined = undefined;
    let cameraRegistered: boolean = false;
    let nativeStage: string = 'prepare';
    try {
      if (cameraOnly) {
        // CameraPicker owns camera/audio access and user confirmation; unlike
        // our live scanner, it needs no direct camera/microphone permission.
        // https://github.com/openharmony/docs/blob/master/zh-cn/application-dev/media/camera/camera-picker.md
        if (!session.active()) return;
        const video = session.args.mediaType?.[0] === 'video';
        const mediaType = video ? cameraPicker.PickerMediaType.VIDEO : cameraPicker.PickerMediaType.PHOTO;
        cameraId = util.generateRandomUUID(false);
        const cameraLimit = video ? (session.args.maxVideoBytes ?? 50 * 1024 * 1024) : 50 * 1024 * 1024;
        if (!this.files.reserveDownload(cameraId, cameraLimit)) throw new MizarCaptureError('RESOURCE_EXHAUSTED', 'Owned cache quota exhausted (256 MiB / 128 resources).');
        nativeStage = 'owned-output';
        cameraPath = `${this.files.ownedMediaDirectory()}/mizar-camera-${cameraId}.${video ? 'mp4' : 'jpg'}`;
        const empty = fileIo.openSync(cameraPath, fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.TRUNC | fileIo.OpenMode.NOFOLLOW); fileIo.closeSync(empty);
        session.pickerPending = true;
        // System cameraPicker owns its UI. Cancellation stops our wait but cannot force-dismiss it.
        // A private saveUri is mandatory: omitting it persists photos/videos to the public media library.
        // PickerProfile is a data contract. Use the official typed-object
        // form rather than requiring a JavaScript constructor export from CameraKit.
        nativeStage = 'picker-profile';
        const cameraUri = fileUri.getUriFromPath(cameraPath);
        const profile: cameraPicker.PickerProfile = {
          cameraPosition: camera.CameraPosition.CAMERA_POSITION_BACK,
          saveUri: cameraUri
        };
        if (video) profile.videoDuration = session.args.maxDuration ?? 10; // Seconds, not the caller's timeout.
        nativeStage = 'picker-open';
        const result = await cameraPicker.pick(this.context, [mediaType], profile);
        nativeStage = 'result-validation';
        if (!session.active()) return;
        if (result && result.resultCode === -1) throw new MizarCaptureError('CANCELLED', 'Camera capture was not confirmed.');
        if (!result || result.resultCode !== 0 || typeof result.resultUri !== 'string' || !result.resultUri || result.mediaType !== mediaType) {
          const code = result && Number.isSafeInteger(result.resultCode) ? String(result.resultCode) : 'unknown';
          const type = result?.mediaType === cameraPicker.PickerMediaType.PHOTO ? 'photo'
            : result?.mediaType === cameraPicker.PickerMediaType.VIDEO ? 'video' : 'unknown';
          const hasUri = !!result && typeof result.resultUri === 'string' && result.resultUri.length > 0;
          throw new MizarCaptureError('MEDIA_ERROR', `Camera returned invalid or unrequested media (result=${code}, type=${type}, hasUri=${hasUri}).`);
        }
        if (new fileUri.FileUri(result.resultUri).path !== cameraPath) throw new MizarCaptureError('MEDIA_ERROR', 'Camera did not use the owned destination.');
        const metadata = fileIo.statSync(cameraPath), size = metadata.size;
        // The OS picker writes this file itself; this is an acceptance limit, not a streaming interception claim.
        if (!metadata.isFile() || !Number.isSafeInteger(size) || size <= 0) throw new MizarCaptureError('MEDIA_ERROR', 'Camera output is not a nonempty regular file.');
        if (size > cameraLimit) throw new MizarCaptureError('RESOURCE_EXHAUSTED', 'Camera output exceeds the configured size limit.');
        const videoMetadata = video ? await this.inspectVideo(session, cameraPath, size, session.args.maxDuration ?? 10) : undefined;
        if (!session.active()) return;
        const finalMetadata = fileIo.statSync(cameraPath);
        if (!finalMetadata.isFile() || finalMetadata.size !== size) throw new MizarCaptureError('MEDIA_ERROR', 'Camera output changed during validation.');
        if (!this.files.registerDownload(cameraId, cameraPath)) throw new MizarCaptureError('MEDIA_ERROR', 'Camera output could not be registered.');
        cameraRegistered = true;
        const captured: CapturedFile = { id: cameraId, path: cameraUri, type: video ? 'video' : 'image', size: size, name: cameraPath.substring(cameraPath.lastIndexOf('/') + 1) };
        if (videoMetadata) {
          captured.duration = videoMetadata.duration; captured.width = videoMetadata.width; captured.height = videoMetadata.height;
          captured.hasAudio = videoMetadata.hasAudio;
          if (videoMetadata.mimeType) captured.mimeType = videoMetadata.mimeType;
        }
        created.push(captured);
      } else {
        const types = session.args.mediaType ?? ['image']; session.pickerPending = true;
        const result = await new photoAccessHelper.PhotoViewPicker().select({ MIMEType: types.length > 1 ? photoAccessHelper.PhotoViewMIMETypes.IMAGE_VIDEO_TYPE : types[0] === 'video' ? photoAccessHelper.PhotoViewMIMETypes.VIDEO_TYPE : photoAccessHelper.PhotoViewMIMETypes.IMAGE_TYPE, maxSelectNumber: session.args.count ?? 1 });
        if (!session.active()) return;
        if (!result.photoUris.length) throw new MizarCaptureError('CANCELLED', 'Media selection cancelled.');
        for (const uri of result.photoUris) {
          const extension = uri.split('?')[0].match(/\.(mp4|mov|m4v|webm|3gp|mkv|avi|rmvb|wmv|asf|jpe?g|png|webp|gif|heic|heif|avif|bmp)$/i)?.[1]?.toLowerCase();
          const video = types.length === 1 ? types[0] === 'video' : /\/video\//i.test(uri) || /\.(mp4|mov|m4v|webm|3gp|mkv|avi|rmvb|wmv|asf)(\?|$)/i.test(uri);
          if (types.length > 1 && !video && !extension) throw new MizarCaptureError('MEDIA_ERROR', 'Selected media type is unknown.');
          const picked = await this.copy(session, uri, util.generateRandomUUID(false), video ? 'video' : 'image', extension ?? (video ? 'mp4' : 'jpg'), session.args.maxVideoBytes ?? 256 * 1024 * 1024, false);
          created.push(picked);
          if (video && session.args.maxVideoBytes !== undefined) {
            // 验证私有副本中的真实视频轨与时长；相册可含无声录像，不套用相机限时。
            const metadata = await this.inspectVideo(session, new fileUri.FileUri(picked.path).path, picked.size);
            picked.duration = metadata.duration; picked.width = metadata.width; picked.height = metadata.height;
            picked.hasAudio = metadata.hasAudio; if (metadata.mimeType) picked.mimeType = metadata.mimeType;
          }
        }
      }
      const result: CaptureResult = { files: created }; session.finish(result);
    } catch (error) {
      for (const file of created) this.files.discardCaptureFile(file.id, new fileUri.FileUri(file.path).path);
      if (error instanceof MizarCaptureError) session.fail(error.code, error.message);
      else {
        const nativeError = error as BusinessError;
        const nativeCode = Number.isSafeInteger(nativeError.code) ? String(nativeError.code) : 'unknown';
        // Only fixed stages/numeric OS codes and whitelisted exception kinds:
        // never expose the SDK message, private output path or selected media URI.
        const kind = nativeError.name === 'TypeError' ? 'TypeError' : nativeError.name === 'RangeError' ? 'RangeError' : 'Error';
        session.fail(nativeError.code === 201 ? 'PERMISSION_DENIED' : nativeError.code === 801 ? 'UNSUPPORTED' : 'MEDIA_ERROR',
          cameraOnly ? `Media capture or copy failed (stage=${nativeStage}, native=${nativeCode}, kind=${kind}).` : 'Media capture or copy failed.');
      }
    } finally {
      if (cameraId) {
        if (!cameraRegistered && cameraPath) this.files.discardCaptureFile(cameraId, cameraPath);
        else this.files.cancelDownloadReservation(cameraId);
      }
      session.pickerPending = false; session.cleanup();
    }
  }
  private async inspectVideo(session: MizarCaptureSession, path: string, size: number, maxDuration?: number): Promise<CapturedVideoMetadata> {
    let extractor: media.AVMetadataExtractor | undefined = undefined;
    let input: fileIo.File | undefined = undefined;
    try {
      // Validate bytes with the system demuxer, not the filename/PickerMediaType.
      // Keep this dedicated FD and session reservation until fetch AND release settle.
      extractor = await media.createAVMetadataExtractor();
      if (!extractor) throw new MizarCaptureError('MEDIA_ERROR', 'Video metadata could not be read.');
      if (!session.active()) throw new MizarCaptureError('CANCELLED', 'Video capture cancelled.');
      input = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY);
      extractor.fdSrc = { fd: input.fd, offset: 0, length: size };
      const metadata = await extractor.fetchMetadata();
      if (!session.active()) throw new MizarCaptureError('CANCELLED', 'Video capture cancelled.');
      if (!metadata || !['yes', 'true', '1'].includes(metadata.hasVideo ?? '')) throw new MizarCaptureError('MEDIA_ERROR', 'Captured file has no confirmed video track.');
      const width = this.positiveVideoNumber(metadata.videoWidth), height = this.positiveVideoNumber(metadata.videoHeight);
      const durationMs = this.positiveVideoNumber(metadata.duration);
      if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)) throw new MizarCaptureError('MEDIA_ERROR', 'Video dimensions are invalid.');
      if (width > 8192 || height > 8192 || width * height > 24000000) throw new MizarCaptureError('RESOURCE_EXHAUSTED', 'Video exceeds the 8192-pixel / 24-megapixel acceptance limit.');
      if (maxDuration !== undefined && durationMs > maxDuration * 1000 + 1000) throw new MizarCaptureError('RESOURCE_EXHAUSTED', 'Video exceeds maxDuration plus the one-second final-frame allowance.');
      const audio = metadata.hasAudio;
      const hasAudio = ['yes', 'true', '1'].includes(audio ?? '');
      // This public capture contract is sound recording, not a silent-video
      // fallback. The picker owns permissions; only its actual output proves audio.
      if (maxDuration !== undefined && !hasAudio) throw new MizarCaptureError('MEDIA_ERROR', 'Recorded video has no confirmed audio track.');
      const info: CapturedVideoMetadata = {
        duration: durationMs / 1000, width: width, height: height,
        hasAudio: hasAudio
      };
      if (metadata.mimeType !== undefined) {
        if (typeof metadata.mimeType !== 'string' || !/^video\/[a-z0-9.+-]{1,64}$/.test(metadata.mimeType)) throw new MizarCaptureError('MEDIA_ERROR', 'Captured file is not a supported video media type.');
        info.mimeType = metadata.mimeType;
      }
      return info;
    } catch (error) {
      if (error instanceof MizarCaptureError) throw error;
      throw new MizarCaptureError('MEDIA_ERROR', 'Video metadata could not be read.');
    } finally {
      let cleanupFailed: boolean = false;
      if (extractor) { try { await extractor.release(); } catch (_) { cleanupFailed = true; } }
      if (input) { try { fileIo.closeSync(input); } catch (_) { cleanupFailed = true; } }
      if (cleanupFailed) throw new MizarCaptureError('MEDIA_ERROR', 'Video metadata resources could not be released.');
    }
  }
  private positiveVideoNumber(value?: string): number {
    if (typeof value !== 'string' || value.length > 32 || !/^[0-9]+(?:\.[0-9]+)?$/.test(value)) throw new MizarCaptureError('MEDIA_ERROR', 'Video metadata contains an invalid metric.');
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) throw new MizarCaptureError('MEDIA_ERROR', 'Video metadata contains an invalid metric.');
    return number;
  }
  private async copy(session: MizarCaptureSession, uri: string, id: string, type: string, extension: string, maximum: number, reserved: boolean): Promise<CapturedFile> {
    const path = `${this.files.ownedMediaDirectory()}/mizar-media-${id}.${extension}`;
    let input: fileIo.File | undefined = undefined, output: fileIo.File | undefined = undefined;
    try {
      input = fileIo.openSync(uri, fileIo.OpenMode.READ_ONLY); const metadata = fileIo.statSync(input.fd), size = metadata.size;
      if (!metadata.isFile() || !Number.isSafeInteger(size) || size <= 0) throw new MizarCaptureError('MEDIA_ERROR', 'Invalid selected media.');
      if (size > maximum) throw new MizarCaptureError('RESOURCE_EXHAUSTED', 'Media file exceeds the allowed size.');
      if (!reserved && !this.files.reserveDownload(id, size)) throw new MizarCaptureError('RESOURCE_EXHAUSTED', 'Owned cache quota exhausted (256 MiB / 128 resources).');
      output = fileIo.openSync(path, fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.TRUNC | fileIo.OpenMode.NOFOLLOW);
      const buffer = new ArrayBuffer(65536); let total = 0;
      while (true) {
        const count = await fileIo.read(input.fd, buffer); if (count === 0) break;
        if (!session.active()) throw new MizarCaptureError('CANCELLED', 'Media selection cancelled.');
        if (count > size - total) throw new MizarCaptureError('MEDIA_ERROR', 'Media file changed while copying.');
        let offset = 0;
        while (offset < count) {
          if (!session.active()) throw new MizarCaptureError('CANCELLED', 'Media selection cancelled.');
          const written = await fileIo.write(output.fd, buffer.slice(offset, count)); if (written <= 0 || written > count - offset) throw new Error('File write failed'); offset += written;
        }
        total += count;
      }
      fileIo.closeSync(output); output = undefined;
      if (!session.active()) throw new MizarCaptureError('CANCELLED', 'Media selection cancelled.');
      if (total !== size || !this.files.registerDownload(id, path)) throw new MizarCaptureError('MEDIA_ERROR', 'Captured media could not be registered.');
      return { id: id, path: fileUri.getUriFromPath(path), type: type, size: total, name: path.substring(path.lastIndexOf('/') + 1) };
    } catch (error) {
      if (output) { try { fileIo.closeSync(output); } catch (_) {} output = undefined; }
      this.files.discardCaptureFile(id, path);
      throw error as Error;
    } finally {
      if (input) { try { fileIo.closeSync(input); } catch (_) {} }
      if (output) { try { fileIo.closeSync(output); } catch (_) {} }
    }
  }
  background(): void { const session = MizarCaptureSession.current; if (session?.owner === this && session.scan && !session.albumVisible) session.fail('CANCELLED', 'Scanner left the foreground.'); }
  dispose(): void { this.disposed = true; const session = MizarCaptureSession.current; if (session?.owner === this) session.fail('CANCELLED', 'Runtime disposed.'); this.albumImages?.dispose(); }
}
