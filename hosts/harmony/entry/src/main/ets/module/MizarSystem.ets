import { abilityAccessCtrl, bundleManager, common, Permissions } from '@kit.AbilityKit';
import { readHarmonyWindow, HarmonyWindowInfo } from './MizarFoldWindow';
import { deviceInfo } from '@kit.BasicServicesKit';
import { connection } from '@kit.NetworkKit';
import { pasteboard } from '@kit.BasicServicesKit';
import { fileIo, fileUri } from '@kit.CoreFileKit';
import { notificationManager } from '@kit.NotificationKit';
import { Router, window, display } from '@kit.ArkUI';
import { i18n } from '@kit.LocalizationKit';
import { inputMethod } from '@kit.IMEKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { MizarLocation, MizarLocationError, LocationArgs, LocationEvent } from './MizarLocation';
import { MizarTransfer, MizarTransferError, TransferArgs, TransferFiles, TransferProgress, MizarTransferBudget } from './MizarTransfer';
import { MizarResumableDownload, MizarResumableDownloadError, DownloadTaskEvent } from './MizarResumableDownload';
import { MizarCapture, MizarCaptureError, CaptureArgs, CaptureFiles } from './MizarCapture';
import { MizarImageProcessor, MizarImageError, ImageArgs, ImageFiles } from './MizarImageProcessor';
import { MizarImagePixels, MizarImagePixelError } from './MizarImagePixels';
import { MizarAudioFiles, VideoFiles, PixelFiles } from './MizarMediaContracts';
import { MizarUploadSnapshots, MizarUploadSnapshotError, UploadSnapshotFiles } from './MizarUploadSnapshots';
import { MizarSystemBackgroundDownload, MizarSystemBackgroundDownloadError, SystemBackgroundDownloadFiles } from './MizarSystemBackgroundDownload';
import { MizarAlbumSave, MizarAlbumError } from './MizarAlbumSave';
import { MizarSystemActions, MizarSystemActionError, SystemActionArgs } from './MizarSystemActions';
import { MizarSandboxFiles, MizarSandboxError, SandboxArgs } from './MizarSandboxFiles';
import { MizarAppBaseInfo, MizarAppBaseInfoError } from './MizarAppBaseInfo';
import { IContext } from '@lynx/lynx';
import { MizarCameraPreview, CameraPreviewArgs } from './MizarCameraPreview';
import { MizarFaceDetector, MizarFaceError, FaceArgs } from './MizarFaceDetector';
import { util } from '@kit.ArkTS';
import { MizarMediaOwner, MizarMediaRecovery } from './MizarMediaRecovery';
import { MizarPermissions, MizarPermissionError, PermissionInfo } from './MizarPermissions';
import { MizarManagedFileWriter, MizarManagedWriteError, ManagedWriteFiles } from './MizarManagedFileWriter';
import { MizarClipboardImage, MizarClipboardError, ClipboardImageFiles } from './MizarClipboardImage';
import { MizarPasteboardRead, MizarPasteboardReadError } from './MizarPasteboardRead';
import { MizarAppLauncher, MizarAppLauncherError } from './MizarAppLauncher';
import { MizarMapNavigation, MizarMapNavigationError } from './MizarMapNavigation';
import { MizarFontFace, MizarFontError } from './MizarFontFace';
import { MizarDocumentAccess, MizarDocumentError, DocumentFileLease } from './MizarDocumentAccess';
import { MizarDocumentShare, MizarDocumentShareError } from './MizarDocumentShare';
import { MizarFileLocations, MizarFileLocationError } from './MizarFileLocations';
import { MizarViewportCapture, MizarViewportSources, MizarViewportError } from './MizarViewportCapture';
import { LynxContext } from '@lynx/lynx';

interface Args { name?: string; data?: string; count?: number; mediaType?: string[]; sourceType?: string[]; ids?: string[]; urls?: string[]; current?: number; subscriptionId?: string }
interface DeviceInfo { brand: string; model: string; platform: string; systemVersion: string }
interface NetworkInfo { networkType: string; isConnected: boolean }
export interface NetworkStatusEvent extends NetworkInfo { subscriptionId: string }
interface NetworkSubscribed { subscribed: boolean }
interface ClipboardInfo { data: string }
interface ManagedReadArgs { fileId: string; maxBytes: number; purpose?: string }
interface ManagedReadResult { base64: string; size: number }
interface DocumentLeaseRecord {fileId:string;decremented:boolean}
export interface KeyboardInfo { height: number; duration: number; viewportResized: boolean }
interface SystemInfo extends DeviceInfo, HarmonyWindowInfo { language: string; supportsMaterialBackdrop: boolean; supportsLightMaterialBackdrop: boolean; supportsLiveMaterialBackdrop: boolean }

// 推流时要为采集和编码留出余量。只采用系统明确的高性能分级；未知等级不猜机型。
function allowsLiveMaterial(): boolean {
  try {
    if (deviceInfo.sdkApiVersion < 19) return false;
    const tier = deviceInfo.performanceClass;
    return typeof tier === 'number' && tier === deviceInfo.PerformanceClassLevel.CLASS_LEVEL_HIGH;
  } catch (_) { return false; }
}
export class MizarPreviewSession {
  static current: MizarPreviewSession | undefined = undefined;
  private static routes:Map<LynxContext,Router>=new Map();
  static bindRoute(context:LynxContext,route:Router):void{if(!MizarPreviewSession.routes.has(context)&&MizarPreviewSession.routes.size>=32)throw new Error('Too many preview route owners.');MizarPreviewSession.routes.set(context,route);}
  static unbindRoute(context:LynxContext):void{MizarPreviewSession.routes.delete(context);}
  static route(context:LynxContext|undefined):Router|undefined{return context?MizarPreviewSession.routes.get(context):undefined;}
  urls: string[];
  index: number;
  close: () => void;
  dismiss: (() => boolean) | undefined = undefined;
  closing: boolean = false;
  closed: boolean = false;
  uiClosed:boolean=false;
  id:string=util.generateRandomUUID(false);
  route:Router;
  private waiters:PreviewCloseWaiter[]=[];
  constructor(urls: string[], index: number, route:Router,close: () => void) { this.urls = urls; this.index = index; this.route=route;this.close = close; }
  completed(code?:string):void{const waiting=this.waiters;this.waiters=[];for(const item of waiting){clearTimeout(item.timer);if(code)item.reject(new MizarSystemError(code,'Owned preview did not close.'));else item.resolve(null);}}
  requestClose():Promise<Object|null>{
    if(this.closed)return Promise.resolve(null);if(this.waiters.length>=8)return Promise.reject(new MizarSystemError('RESOURCE_EXHAUSTED','Too many preview close requests.'));
    return new Promise<Object|null>((resolve:(value:Object|null)=>void,reject:(error:MizarSystemError)=>void):void=>{
      const waiter:PreviewCloseWaiter={resolve:resolve,reject:reject,timer:-1};this.waiters.push(waiter);waiter.timer=setTimeout(():void=>{const index=this.waiters.indexOf(waiter);if(index>=0)this.waiters.splice(index,1);reject(new MizarSystemError('TIMEOUT','Owned preview close was not acknowledged.'));},120000);this.closing=true;
      if(this.uiClosed){this.close();return;}if(this.dismiss&&!this.dismiss())this.completed('CANCELLED');
    });
  }
}
interface PreviewCloseWaiter {resolve:(value:Object|null)=>void;reject:(error:MizarSystemError)=>void;timer:number}
export class MizarSystemError extends Error {
  code: string;
  physicalPending:boolean=false;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

function networkInfo(capabilities: connection.NetCapabilities | null): NetworkInfo {
  const type = capabilities === null ? 'none' : capabilities.bearerTypes.includes(connection.NetBearType.BEARER_WIFI) ? 'wifi' :
    capabilities.bearerTypes.includes(connection.NetBearType.BEARER_CELLULAR) ? 'cellular' :
    capabilities.bearerTypes.includes(connection.NetBearType.BEARER_ETHERNET) ? 'ethernet' : 'unknown';
  // A default network is a connection signal, not proof that a service is reachable.
  return { networkType: type, isConnected: capabilities !== null };
}

/** One default-network observer per module, including during async stop/start. */
class MizarNetworkObserver {
  private subscriptions: Map<string, NetworkInfo | null> = new Map();
  private observer: connection.NetConnection | null = null;
  private queue: Promise<void> = Promise.resolve();
  private disposed: boolean = false;
  private stopFailed: boolean = false;
  private generation: number = 0;
  private revision: number = 0;
  private currentNetId: number | null = null;
  private snapshot: NetworkInfo | null = null;
  private emit: (event: NetworkStatusEvent) => void;

  constructor(emit: (event: NetworkStatusEvent) => void) { this.emit = emit; }

  private serialize(operation: () => Promise<void>): Promise<void> {
    const result = this.queue.then(operation);
    this.queue = result.then((): void => {}, (): void => {});
    return result;
  }

  subscribe(id: string): Promise<void> {
    return this.serialize(async (): Promise<void> => {
      if (this.disposed) throw new MizarSystemError('CANCELLED', 'Runtime disposed.');
      if (this.subscriptions.has(id)) throw new MizarSystemError('INVALID_ARGUMENT', 'subscriptionId is already active.');
      // Do not create a second observer if a previous unregister failed.
      if (this.stopFailed) await this.stop();
      this.subscriptions.set(id, null);
      try {
        if (this.observer === null) await this.start();
        if (this.disposed) throw new MizarSystemError('CANCELLED', 'Runtime disposed.');
        const snapshot = this.snapshot;
        if (snapshot !== null) this.deliver(id, snapshot);
      } catch (error) {
        this.subscriptions.delete(id);
        if (this.subscriptions.size === 0) await this.stop();
        if (error instanceof MizarSystemError) throw error;
        throw new MizarSystemError((error as BusinessError).code === 201 ? 'PERMISSION_DENIED' : 'SYSTEM_ERROR', 'Network observer could not start.');
      }
    });
  }

  unsubscribe(id: string): Promise<void> {
    return this.serialize(async (): Promise<void> => {
      this.subscriptions.delete(id);
      if (this.subscriptions.size === 0) await this.stop();
    });
  }

  private deliver(id: string, snapshot: NetworkInfo): void {
    if (this.disposed || !this.subscriptions.has(id)) return;
    const previous = this.subscriptions.get(id);
    if (previous && previous.networkType === snapshot.networkType && previous.isConnected === snapshot.isConnected) return;
    this.subscriptions.set(id, snapshot);
    const event: NetworkStatusEvent = { subscriptionId: id, networkType: snapshot.networkType, isConnected: snapshot.isConnected };
    // A dead native event consumer must not stop delivery to other subscriptions.
    try { this.emit(event); } catch (_) {}
  }

  private publish(snapshot: NetworkInfo): void {
    this.snapshot = snapshot; this.revision++;
    for (const id of this.subscriptions.keys()) this.deliver(id, snapshot);
  }

  private active(generation: number): boolean { return !this.disposed && generation === this.generation && this.subscriptions.size > 0; }

  private async start(): Promise<void> {
    const observer = connection.createNetConnection(); // No specifier: observe the default network.
    this.observer = observer;
    const generation = ++this.generation;
    observer.on('netAvailable', (handle: connection.NetHandle): void => {
      if (!this.active(generation)) return;
      if (this.currentNetId !== handle.netId) {
        this.currentNetId = handle.netId;
        this.publish({ networkType: 'unknown', isConnected: true });
      }
    });
    observer.on('netCapabilitiesChange', (info: connection.NetCapabilityInfo): void => {
      if (!this.active(generation)) return;
      this.currentNetId = info.netHandle.netId; this.publish(networkInfo(info.netCap));
    });
    observer.on('netLost', (handle: connection.NetHandle): void => {
      if (!this.active(generation) || this.currentNetId !== handle.netId) return;
      this.currentNetId = null; this.publish(networkInfo(null));
    });
    observer.on('netUnavailable', (): void => {
      if (!this.active(generation)) return;
      this.currentNetId = null; this.publish(networkInfo(null));
    });
    await new Promise<void>((resolve: () => void, reject: (error: BusinessError) => void): void => {
      observer.register((error: BusinessError): void => { if (error) reject(error); else resolve(); });
    });
    if (!this.active(generation)) return;
    const revision = this.revision;
    // Seed initially disconnected subscriptions once. OS events supersede this
    // async read, so a late snapshot cannot roll newer network state backwards.
    let timer: number = -1;
    const timeout = new Promise<void>((_resolve: () => void, reject: (error: MizarSystemError) => void): void => {
      timer = setTimeout((): void => { reject(new MizarSystemError('TIMEOUT', 'Initial network status timed out.')); }, 4000);
    });
    try { await Promise.race([this.seed(generation, revision), timeout]); }
    finally { if (timer !== -1) clearTimeout(timer); }
  }

  private async seed(generation: number, revision: number): Promise<void> {
    const connected = await connection.hasDefaultNet();
    if (!this.active(generation) || revision !== this.revision) return;
    const handle = connected ? await connection.getDefaultNet() : null;
    if (!this.active(generation) || revision !== this.revision) return;
    const capabilities = handle === null ? null : await connection.getNetCapabilities(handle);
    if (!this.active(generation) || revision !== this.revision) return;
    this.currentNetId = handle === null ? null : handle.netId;
    this.publish(networkInfo(capabilities));
  }

  private async stop(): Promise<void> {
    this.generation++; this.snapshot = null; this.currentNetId = null;
    const observer = this.observer;
    if (observer === null) return;
    try {
      await new Promise<void>((resolve: () => void, reject: (error: BusinessError) => void): void => {
        observer.unregister((error: BusinessError): void => {
          if (error && error.code !== 2101007) reject(error); else resolve();
        });
      });
      this.observer = null; this.stopFailed = false;
    } catch (error) {
      if ((error as BusinessError).code === 2101007) {
        this.observer = null; this.stopFailed = false; return;
      }
      this.stopFailed = true;
      throw new MizarSystemError('SYSTEM_ERROR', 'Network observer could not stop.');
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.generation++; this.subscriptions.clear();
    // An in-flight registration must settle before unregister; serialized cleanup
    // also prevents a new registration from overlapping the old observer.
    this.serialize(async (): Promise<void> => { await this.stop(); }).catch((): void => {});
  }
}

/** Actual system capabilities. The album picker grants only user-selected files. */
export class MizarSystem implements TransferFiles, CaptureFiles, ImageFiles, ClipboardImageFiles, MizarAudioFiles, VideoFiles {
  static operations: string[] = ['measureText', 'getVibrationCapabilities', 'vibratePattern', 'getFontCapabilities', 'loadFontFace', 'getAppLauncherCapabilities', 'canOpenApp', 'launchApp', 'writeManagedFile', 'getAppDirectories', 'resolveManagedFile', 'openDocument', 'share', 'cancelDocumentShare', 'exportManagedFile', 'chooseFileAccess', 'cancelFileAccess', 'listFileAccess', 'importFileAccess', 'releaseFileAccess', 'getHostAppInfo', 'getDeviceInfo', 'getNetworkType', 'onNetworkStatusChange', 'getLocation', 'watchLocation', 'getLocationState', 'getLastKnownLocation', 'reverseGeocode', 'cancelReverseGeocode', 'setClipboardData', 'getClipboardData', 'getClipboardTypes', 'getClipboardImage', 'setClipboardImage',
    'navigateToLocation', 'cancelMapNavigation',
    'checkPermission', 'requestPermission', 'getPermissionCapabilities', 'openAppSettings', 'chooseMedia', 'capturePhoto', 'captureVideo', 'startCameraPreview', 'stopCameraPreview', 'takeCameraPhoto', 'getCameraControls', 'switchCameraPreview', 'setCameraZoom', 'setCameraFlash', 'focusCamera', 'startCameraRecording', 'stopCameraRecording', 'sampleCameraFrame', 'chooseFile', 'readManagedFile', 'scanCode', 'cancelCapture', 'getImageInfo', 'compressImage', 'cropImage', 'scanImage', 'saveImageToPhotosAlbum', 'saveVideoToPhotosAlbum', 'cancelAlbumSave', 'composeImage', 'cancelImageProcess', 'previewImage', 'closePreviewImage', 'releaseMedia', 'releaseFiles', 'downloadFile', 'uploadFile', 'getSystemInfo', 'getKeyboardInfo', 'hideKeyboard',
    'openURL', 'makePhoneCall', 'composeEmail', 'composeSMS', 'openSystemSettings', 'getBatteryInfo', 'setKeepScreenOn', 'getHapticCapabilities', 'vibrateShort', 'vibrateLong', 'vibrate', 'selectionFeedback', 'notificationFeedback', 'getScreenBrightness', 'setScreenBrightness', 'restoreScreenBrightness', 'writeFile', 'appendFile', 'readFile', 'getFileInfo', 'listFiles', 'removeFile','createDirectory','listDirectory','removeDirectory','fileExists','copyFile','renameFile','detectFaces','cancelFaceDetection'];
  private context: common.UIAbilityContext;
  private files: Map<string, string> = new Map();
  private held: Set<string> = new Set();
  private deferred: Set<string> = new Set();
  private transferLeases: Map<string, number> = new Map();
  private reservations: Map<string, number> = new Map();
  private mediaOwner: MizarMediaOwner;
  private disposed: boolean = false;
  private preview: MizarPreviewSession | undefined = undefined;
  private network: MizarNetworkObserver;
  private location: MizarLocation;
  private transfers: MizarTransfer;
  private resumableDownloads: MizarResumableDownload;
  private downloadTaskConfigured: boolean;
  private capture: MizarCapture;
  private cameraPreview: MizarCameraPreview;
  private faceDetector: MizarFaceDetector;
  private images: MizarImageProcessor;
  private imagePixels:MizarImagePixels|undefined=undefined;
  private uploadSnapshots:MizarUploadSnapshots|undefined=undefined;
  private albumSave:MizarAlbumSave|undefined=undefined;
  private systemActions: MizarSystemActions;
  private sandboxFiles: MizarSandboxFiles;
  private appBaseInfo: MizarAppBaseInfo;
  private permissions: MizarPermissions;
  private managedFileWriter:MizarManagedFileWriter|undefined=undefined;
  private clipboardImages:MizarClipboardImage|undefined=undefined;
  private pasteboardRead: MizarPasteboardRead;
  private appLauncher:MizarAppLauncher|undefined=undefined;
  private mapNavigation:MizarMapNavigation|undefined=undefined;
  private fontFace:MizarFontFace|undefined=undefined;
  private fileLocations:MizarFileLocations|undefined=undefined;
  private viewportCapture:MizarViewportCapture|undefined=undefined;
  private viewportOwner:LynxContext|undefined=undefined;
  private documentAccess:MizarDocumentAccess|undefined=undefined;
  private documentShare:MizarDocumentShare|undefined=undefined;
  private documentForeground:()=>boolean;
  private documentLeases:Map<string,DocumentLeaseRecord>=new Map();
  constructor(context: common.UIAbilityContext, emitNetwork: (event: NetworkStatusEvent) => void, emitLocation: (event: LocationEvent) => void, emitTransfer: (event: TransferProgress) => void, runtimeOwner?: IContext, emitDownload?: (event: DownloadTaskEvent) => void, downloadForeground?: () => boolean) {
    this.context = context; this.network = new MizarNetworkObserver(emitNetwork);
    if(runtimeOwner)this.viewportOwner=runtimeOwner as LynxContext;
    this.documentForeground=downloadForeground??(():boolean=>false);
    this.pasteboardRead = new MizarPasteboardRead((): boolean => !this.disposed && this.documentForeground());
    this.permissions = new MizarPermissions(context);
    this.mediaOwner = MizarMediaRecovery.shared(context.cacheDir).owner();
    this.appBaseInfo = new MizarAppBaseInfo(context, (): boolean => this.disposed);
    this.systemActions = new MizarSystemActions(context);
    this.sandboxFiles = new MizarSandboxFiles(context.filesDir);
    this.location = new MizarLocation(async (): Promise<boolean> => {
      return this.permissions.ensureForegroundLocation();
    }, emitLocation, async (): Promise<boolean> => {
      const permission = await this.permission('location', false);
      return permission.status === 'granted' || permission.status === 'limited';
    });
    const transferBudget = new MizarTransferBudget();
    this.transfers = new MizarTransfer(this, this.ownedMediaDirectory(), emitTransfer, transferBudget);
    this.downloadTaskConfigured = typeof emitDownload === 'function' && typeof downloadForeground === 'function';
    this.resumableDownloads = new MizarResumableDownload(this, this.ownedMediaDirectory(), transferBudget, (event: DownloadTaskEvent): void => { if (!this.disposed) emitDownload?.(event); }, downloadForeground ?? ((): boolean => false));
    this.resumableDownloads.configureCheckpoints(context);
    this.images = new MizarImageProcessor(this, this.ownedMediaDirectory(), context);
    this.capture = new MizarCapture(context, this, async (): Promise<boolean> => {
      const result = await this.permission('camera', true); return result.status === 'granted';
    });
    this.cameraPreview = new MizarCameraPreview(context, this, async (): Promise<boolean> => {
      const result = await this.permission('camera', true); return result.status === 'granted';
    }, runtimeOwner, async (): Promise<boolean> => {
      const result = await this.permission('microphone', true); return result.status === 'granted';
    });
    this.faceDetector = new MizarFaceDetector(this);
  }
  locationBackground(): void { this.pasteboardRead.background(); this.systemActions.releaseScreen(); this.mapNavigation?.background(); this.location.background(); this.capture.background(); this.cameraPreview.background(); }
  downloadBackground(): void { this.viewportCapture?.background();this.documentAccess?.background(); this.resumableDownloads.background(); }
  viewportCaptureOperations():string[]{return !this.disposed&&this.viewportOwner&&MizarViewportSources.get(this.viewportOwner)?MizarViewportCapture.operations:[];}
  downloadTaskOperations(): string[] { return this.downloadTaskConfigured && !this.disposed ? this.resumableDownloads.availableOperations() : []; }
  downloadCheckpointOperations():string[]{return this.downloadTaskConfigured&&!this.disposed?this.resumableDownloads.checkpointAvailableOperations():[];}
  uploadSnapshotOperations():string[]{return this.disposed?[]:MizarUploadSnapshots.operations;}
  systemBackgroundDownloadOperations():string[]{return !this.disposed&&MizarSystemBackgroundDownload.available()?MizarSystemBackgroundDownload.operations:[];}
  /** Exact original pixel/managed-media source, not an arbitrary file port. */
  editorPixelFiles():PixelFiles{return new MizarSystemPixelFiles(this,():boolean=>!this.disposed&&this.documentForeground());}
  async audioRecordingPermission():Promise<boolean>{if(this.disposed||!this.documentForeground())throw new MizarSystemError('CANCELLED','Audio recording owner is not foreground.');const result=await this.permission('microphone',true);return result.status==='granted';}
  /** Fetch only through the real system PasteButton's user-confirmed callback. */
  async clipboardReadData():Promise<pasteboard.PasteData>{
    if(this.disposed||!this.documentForeground())throw new MizarSystemError('CANCELLED','Clipboard owner is not foreground.');
    let data: pasteboard.PasteData;
    try { data = await this.pasteboardRead.read(); }
    catch (error) { throw new MizarSystemError(error instanceof MizarPasteboardReadError ? error.code : 'SYSTEM_ERROR', 'Clipboard read did not complete.'); }
    if(this.disposed||!this.documentForeground())throw new MizarSystemError('CANCELLED','Clipboard owner is not foreground.');
    return data;
  }
  static availableOperations(): string[] {
    const scanner = MizarCapture.scannerAvailable(), camera = MizarCapture.cameraAvailable(), video = MizarCapture.videoAvailable();
    return MizarSystem.operations.filter((value: string): boolean =>
      (!MizarDocumentAccess.handles(value)||MizarDocumentAccess.availableOperations().includes(value)) &&
      (!MizarDocumentShare.handles(value)||MizarDocumentShare.availableOperations().includes(value)) &&
      (value !== 'scanCode' || scanner) && (value !== 'capturePhoto' || camera) && (value !== 'captureVideo' || video) && (!MizarCameraPreview.handles(value) || MizarCameraPreview.available()) && (!MizarFaceDetector.handles(value) || MizarFaceDetector.available()));
  }
  static keyboardInfo(): KeyboardInfo {
    const host = AppStorage.get<window.Window>('mizarMainWindow');
    if (!host) throw new MizarSystemError('UNSUPPORTED', 'Host window is unavailable.');
    return { height: host.getWindowAvoidArea(window.AvoidAreaType.TYPE_KEYBOARD).bottomRect.height / display.getDefaultDisplaySync().densityPixels,
      duration: 0, viewportResized: false };
  }
  async invoke(action: string, json: string): Promise<Object | null> {
    if(MizarSystemBackgroundDownload.handles(action)){
      // The OS coordinator is installation/process-owned, not this page's
      // ordinary RCP/media owner. Cleanup remains reachable after disposal.
      try{return await MizarSystemBackgroundDownload.shared(this.context).invoke(action,json,new MizarSystemPixelFiles(this,():boolean=>!this.disposed&&this.documentForeground()));}
      catch(error){throw new MizarSystemError(error instanceof MizarSystemBackgroundDownloadError?error.code:'MEDIA_ERROR','Original system download source did not settle.');}
    }
    if(MizarUploadSnapshots.handles(action)){
      if(!this.uploadSnapshots){if(this.disposed)throw new MizarSystemError('CANCELLED','Original upload source owner ended.');this.uploadSnapshots=new MizarUploadSnapshots(this.context.cacheDir,new MizarSystemPixelFiles(this,():boolean=>!this.disposed));}
      try{return await this.uploadSnapshots.invoke(action,json);}catch(error){const failure=new MizarSystemError(error instanceof MizarUploadSnapshotError?error.code:'MEDIA_ERROR','Owned disk upload snapshot did not complete.');failure.physicalPending=error instanceof MizarUploadSnapshotError?error.physicalPending:true;throw failure;}
    }
    if(MizarImagePixels.handles(action)){
      if(!this.imagePixels)this.imagePixels=new MizarImagePixels(new MizarSystemPixelFiles(this,():boolean=>!this.disposed&&this.documentForeground()));
      try{return await this.imagePixels.invoke(action,json);}catch(error){throw new MizarSystemError(error instanceof MizarImagePixelError?error.code:'MEDIA_ERROR','Owned pixel operation did not complete.');}
    }
    if (action === 'dispose') { this.dispose(); return null; }
    if (MizarResumableDownload.checkpointOperations.includes(action)) {
      if (!this.downloadTaskConfigured) throw new MizarSystemError('UNSUPPORTED', 'No original checkpoint lifecycle source.');
      try { return await this.resumableDownloads.invokeCheckpoint(action,json); }
      catch (error) { throw new MizarSystemError(error instanceof MizarResumableDownloadError ? error.code : 'NETWORK_ERROR', 'Original checkpoint work or actual cleanup did not complete.'); }
    }
    if (MizarResumableDownload.operations.includes(action)) {
      if (!this.downloadTaskConfigured) throw new MizarSystemError('UNSUPPORTED', 'No owned resumable download lifecycle source.');
      try { return await this.resumableDownloads.invoke(action, json); }
      catch (error) { throw new MizarSystemError(error instanceof MizarResumableDownloadError ? error.code : 'NETWORK_ERROR', 'Owned download or physical cleanup did not complete.'); }
    }
    if (action === 'getHostAppInfo') {
      try { return await this.appBaseInfo.get(json); }
      catch (error) {
        if (error instanceof MizarAppBaseInfoError) throw new MizarSystemError(error.code, error.message);
        throw new MizarSystemError('SYSTEM_ERROR', 'Application metadata could not be read.');
      }
    }
    if (MizarCameraPreview.handles(action)) {
      let cameraArgs: CameraPreviewArgs;
      try { cameraArgs = JSON.parse(json) as CameraPreviewArgs; }
      catch (_) { throw new MizarSystemError('INVALID_ARGUMENT', 'Camera arguments must be an object.'); }
      try { return await this.cameraPreview.invoke(action, cameraArgs); }
      catch (error) { if (error instanceof MizarCaptureError) throw new MizarSystemError(error.code, error.message); throw new MizarSystemError('MEDIA_ERROR', 'Camera operation failed.'); }
    }
    if (MizarFaceDetector.handles(action)) {
      let faceArgs: FaceArgs; try { faceArgs = JSON.parse(json) as FaceArgs; } catch (_) { throw new MizarSystemError('INVALID_ARGUMENT', 'Face arguments must be an object.'); }
      try { return await this.faceDetector.invoke(action, faceArgs); }
      catch (error) { if (error instanceof MizarFaceError) throw new MizarSystemError(error.code, error.message); throw new MizarSystemError('MEDIA_ERROR', 'Face geometry operation failed.'); }
    }
    if (this.disposed) throw new MizarSystemError('CANCELLED', 'Runtime disposed.');
    if(MizarAlbumSave.handles(action)){
      if(!this.albumSave)this.albumSave=new MizarAlbumSave(this.context,this,():boolean=>!this.disposed&&this.documentForeground());
      try{return await this.albumSave.invoke(action,json);}catch(error){throw new MizarSystemError(error instanceof MizarAlbumError?error.code:'MEDIA_ERROR','Owned video album save did not complete.');}
    }
    if(MizarMapNavigation.handles(action)){
      if(!this.mapNavigation)this.mapNavigation=new MizarMapNavigation(this.context,():boolean=>!this.disposed&&this.documentForeground(),(operation:string,args:LocationArgs):Promise<Object|null>=>this.location.invoke(operation,args));
      try{return await this.mapNavigation.invoke(action,json);}catch(error){throw new MizarSystemError(error instanceof MizarMapNavigationError?error.code:'SYSTEM_ERROR',error instanceof MizarMapNavigationError?error.message:'地图导航未能完成。');}
    }
    if(MizarAppLauncher.handles(action)){
      if(!this.appLauncher)this.appLauncher=new MizarAppLauncher(this.context,():boolean=>!this.disposed&&this.documentForeground());
      try{return await this.appLauncher.invoke(action,json);}catch(error){throw new MizarSystemError(error instanceof MizarAppLauncherError?error.code:'SYSTEM_ERROR','Configured app operation did not complete.');}
    }
    if(MizarFontFace.handles(action)){
      if(!this.fontFace)this.fontFace=new MizarFontFace(this,():boolean=>!this.disposed&&this.documentForeground());
      try{return await this.fontFace.invoke(action,json);}catch(error){throw new MizarSystemError(error instanceof MizarFontError?error.code:'MEDIA_ERROR','Owned font registration did not complete.');}
    }
    if(action==='captureViewport'||action==='cancelViewportCapture'){
      if(!this.viewportOwner)throw new MizarSystemError('UNSUPPORTED','Owned framework viewport is unavailable.');
      if(!this.viewportCapture)this.viewportCapture=new MizarViewportCapture(this.viewportOwner,this,():boolean=>!this.disposed&&this.documentForeground());
      try{return await this.viewportCapture.invoke(action,json);}catch(error){throw new MizarSystemError(error instanceof MizarViewportError?error.code:'MEDIA_ERROR','Viewport capture could not complete.');}
    }
    if(action==='getAppDirectories'||action==='resolveManagedFile'){
      if(!this.fileLocations)this.fileLocations=new MizarFileLocations(this.context,this,():boolean=>!this.disposed);
      try{return this.fileLocations.invoke(action,json);}catch(error){throw new MizarSystemError(error instanceof MizarFileLocationError?error.code:action==='getAppDirectories'?'STORAGE_ERROR':'MEDIA_ERROR','Controlled application location is unavailable.');}
    }
    if (action === 'readManagedFile') return this.readManagedFile(json);
    if (MizarClipboardImage.handles(action)) {
      if(!this.managedFileWriter)this.managedFileWriter=new MizarManagedFileWriter(this.managedWriterFiles(),():boolean=>!this.disposed);
      if(!this.clipboardImages)this.clipboardImages=new MizarClipboardImage(this,this.managedFileWriter,this.images,():boolean=>!this.disposed&&this.documentForeground(),():Promise<pasteboard.PasteData>=>this.clipboardReadData());
      try{return await this.clipboardImages.invoke(action,json);}catch(error){throw new MizarSystemError(error instanceof MizarClipboardError?error.code:'MEDIA_ERROR','Clipboard image operation did not complete.');}
    }
    if (MizarDocumentAccess.handles(action)) {if(!this.documentAccess)this.documentAccess=new MizarDocumentAccess(this.context,this,this.documentForeground);try{return await this.documentAccess.invoke(action,json);}catch(error){throw new MizarSystemError(error instanceof MizarDocumentError?error.code:'MEDIA_ERROR','Document access could not complete.');}}
    if (MizarDocumentShare.handles(action)) {if(!this.documentShare)this.documentShare=new MizarDocumentShare(this.context,this,this.documentForeground);try{return await this.documentShare.invoke(action,json);}catch(error){throw new MizarSystemError(error instanceof MizarDocumentShareError?error.code:'SYSTEM_ERROR','System handoff did not complete.');}}
    if (action === 'writeManagedFile') {if(!this.managedFileWriter)this.managedFileWriter=new MizarManagedFileWriter(this.managedWriterFiles(),():boolean=>!this.disposed);try{return await this.managedFileWriter.invoke(json);}catch(error){throw new MizarSystemError(error instanceof MizarManagedWriteError?error.code:'MEDIA_ERROR','Managed file bytes could not be retained.');}}
    if (MizarSandboxFiles.handles(action)) {
      let args: SandboxArgs;
      try { args = JSON.parse(json) as SandboxArgs; } catch (_) { throw new MizarSystemError('INVALID_ARGUMENT', 'Sandbox arguments must be an object.'); }
      try { return await this.sandboxFiles.invoke(action, args); }
      catch (error) { if (error instanceof MizarSandboxError) throw new MizarSystemError(error.code, error.message); throw new MizarSystemError('STORAGE_ERROR', 'Sandbox file operation failed.'); }
    }
    if (MizarSystemActions.handles(action)) {
      let args: SystemActionArgs;
      try { args = JSON.parse(json) as SystemActionArgs; }
      catch (_) { throw new MizarSystemError('INVALID_ARGUMENT', 'System arguments must be an object.'); }
      try { return await this.systemActions.invoke(action, args); }
      catch (error) { if (error instanceof MizarSystemActionError) throw new MizarSystemError(error.code, error.message); throw new MizarSystemError('SYSTEM_ERROR', 'System operation failed.'); }
    }
    if (MizarImageProcessor.handles(action)) {
      let imageArgs: ImageArgs;
      try { imageArgs = JSON.parse(json) as ImageArgs; }
      catch (_) { throw new MizarSystemError('INVALID_ARGUMENT', 'Image arguments must be an object.'); }
      try { return await this.images.invoke(action, imageArgs); }
      catch (error) {
        if (error instanceof MizarImageError) throw new MizarSystemError(error.code, error.message);
        throw new MizarSystemError('MEDIA_ERROR', 'Image processing failed.');
      }
    }
    if (MizarCapture.handles(action)) {
      let captureArgs: CaptureArgs;
      try { captureArgs = JSON.parse(json) as CaptureArgs; if (!captureArgs || Array.isArray(captureArgs) || typeof captureArgs !== 'object') throw new Error('Invalid args'); }
      catch (_) { throw new MizarSystemError('INVALID_ARGUMENT', 'Capture arguments must be an object.'); }
      try { return await this.capture.invoke(action, captureArgs); }
      catch (error) {
        if (error instanceof MizarCaptureError) throw new MizarSystemError(error.code, error.message);
        throw new MizarSystemError('SYSTEM_ERROR', 'Capture failed.');
      }
    }
    if (MizarTransfer.handles(action)) {
      let transferArgs: TransferArgs;
      try { transferArgs = JSON.parse(json) as TransferArgs; }
      catch (_) { throw new MizarSystemError('INVALID_ARGUMENT', 'Transfer arguments must be an object.'); }
      try { return await this.transfers.invoke(action, transferArgs); }
      catch (error) {
        if (error instanceof MizarTransferError) throw new MizarSystemError(error.code, error.message);
        throw new MizarSystemError('NETWORK_ERROR', 'Transfer failed.');
      }
    }
    if (MizarLocation.handles(action)) {
      let locationArgs: LocationArgs;
      try { locationArgs = JSON.parse(json) as LocationArgs; }
      catch (_) { throw new MizarSystemError('INVALID_ARGUMENT', 'Location arguments must be a JSON object.'); }
      try { return await this.location.invoke(action, locationArgs); }
      catch (error) {
        if (error instanceof MizarLocationError) throw new MizarSystemError(error.code, error.message);
        throw new MizarSystemError('SYSTEM_ERROR', 'Location operation failed.');
      }
    }
    if (MizarPermissions.handles(action)) {
      try { return await this.permissions.invoke(action, json); }
      catch (error) {
        if (error instanceof MizarPermissionError) throw new MizarSystemError(error.code, error.message);
        throw new MizarSystemError('SYSTEM_ERROR', 'Permission operation failed.');
      }
    }
    const args: Args = JSON.parse(json) as Args;
    if (action === 'onNetworkStatusChange' || action === 'offNetworkStatusChange') {
      const id = args?.subscriptionId;
      if (typeof id !== 'string' || id.length === 0 || id.length > 128) throw new MizarSystemError('INVALID_ARGUMENT', 'subscriptionId must contain 1 to 128 characters.');
      if (action === 'offNetworkStatusChange') { await this.network.unsubscribe(id); return null; }
      await this.network.subscribe(id);
      const subscribed: NetworkSubscribed = { subscribed: true }; return subscribed;
    }
    if (action === 'finishBackNavigation') { await this.context.terminateSelf(); return null; }
    if (action === 'getKeyboardInfo') return MizarSystem.keyboardInfo();
    if (action === 'hideKeyboard') { await inputMethod.getController().hideTextInput(); return null; }
    if (action === 'getSystemInfo') {
      const host = AppStorage.get<window.Window>('mizarMainWindow');
      if (!host) throw new MizarSystemError('UNSUPPORTED', 'Host window is unavailable.');
      const metrics = readHarmonyWindow(host);
      const info: SystemInfo = { brand: deviceInfo.brand, model: deviceInfo.productModel, platform: 'harmony', systemVersion: deviceInfo.displayVersion,
        language: i18n.System.getSystemLanguage(), windowWidth: metrics.windowWidth, windowHeight: metrics.windowHeight,
        pixelRatio: metrics.pixelRatio, safeAreaInsets: metrics.safeAreaInsets, supportsMaterialBackdrop: true, supportsLightMaterialBackdrop: true,
        supportsLiveMaterialBackdrop: allowsLiveMaterial() };
      if (metrics.foldPosture) info.foldPosture = metrics.foldPosture;
      if (metrics.safeAreaOcclusions) info.safeAreaOcclusions = metrics.safeAreaOcclusions;
      if (metrics.trailingBarRegion) info.trailingBarRegion = metrics.trailingBarRegion;
      return info;
    }
    if (action === 'getDeviceInfo') {
      const device: DeviceInfo = { brand: deviceInfo.brand, model: deviceInfo.productModel, platform: 'harmony', systemVersion: deviceInfo.displayVersion };
      return device;
    }
    if (action === 'getNetworkType') {
      const connected = await connection.hasDefaultNet();
      let type = 'none';
      if (connected) {
        const capabilities = await connection.getNetCapabilities(await connection.getDefaultNet());
        type = capabilities.bearerTypes.includes(connection.NetBearType.BEARER_WIFI) ? 'wifi' :
          capabilities.bearerTypes.includes(connection.NetBearType.BEARER_CELLULAR) ? 'cellular' :
          capabilities.bearerTypes.includes(connection.NetBearType.BEARER_ETHERNET) ? 'ethernet' : 'unknown';
      }
      const info: NetworkInfo = { networkType: type, isConnected: connected }; return info;
    }
    if (action === 'getClipboardData') {
      const data = await this.clipboardReadData();
      const value: ClipboardInfo = { data: data.getPrimaryText() }; return value;
    }
    if (action === 'setClipboardData') { await pasteboard.getSystemPasteboard().setData(pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, args.data ?? '')); return null; }
    if (action === 'openAppSettings') {
      await this.context.startAbility({ bundleName: 'com.huawei.hmos.settings', abilityName: 'com.huawei.hmos.settings.MainAbility', uri: 'application_info_entry',
        // The OS route reads pushParams, not bundleName, for the target app.
        parameters: { pushParams: bundleManager.getBundleInfoForSelfSync(0).name } }); return null;
    }
    if (action === 'releaseMedia' || action === 'releaseFiles') {
      if (!Array.isArray(args.ids) || args.ids.length > 1000 || args.ids.some((id: string): boolean => typeof id !== 'string' || !id.length || id.length > 256)) throw new MizarSystemError('INVALID_ARGUMENT', 'Release requires owned file ids.');
      let released = true;
      for (const id of args.ids) if (!this.release(id)) released = false;
      if (!released) throw new MizarSystemError('MEDIA_ERROR', 'Some owned files could not be removed; release may be retried.');
      return null;
    }
    if(action==='closePreviewImage'){
      if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length)throw new MizarSystemError('INVALID_ARGUMENT','Preview close takes no arguments.');
      const session=this.preview;if(!session)return null;return await session.requestClose();
    }
    if (action === 'previewImage') {
      const urls = args.urls ?? []; const current = args.current ?? 0;
      if (!urls.length || current < 0 || current >= urls.length) throw new MizarSystemError('INVALID_ARGUMENT', 'Invalid image preview.');
      if (MizarPreviewSession.current) throw new MizarSystemError('SYSTEM_ERROR', 'An image preview is already open.');
      const route=MizarPreviewSession.route(this.viewportOwner);if(!route)throw new MizarSystemError('UNSUPPORTED','Owned preview route is unavailable.');
      if(!this.documentForeground())throw new MizarSystemError('CANCELLED','Preview owner is not foreground.');
      for (const url of urls) {
        if (!url.startsWith('https://') && !Array.from(this.files.entries()).some((entry: [string, string]): boolean => !this.deferred.has(entry[0]) && fileUri.getUriFromPath(entry[1]) === url)) throw new MizarSystemError('INVALID_ARGUMENT', 'Preview allows HTTPS or owned media only.');
      }
      for (const entry of this.files.entries()) if (urls.includes(fileUri.getUriFromPath(entry[1]))) this.held.add(entry[0]);
      const session = new MizarPreviewSession(urls, current,route, (): void => {
        if (session.closed) return;session.uiClosed=true;
        this.held.clear();let released=true;for (const id of Array.from(this.deferred))try{if(!this.release(id))released=false;}catch(_){released=false;}
        if(!released){session.completed('MEDIA_ERROR');return;}session.closed=true;
        if (MizarPreviewSession.current === session) MizarPreviewSession.current = undefined;
        if (this.preview === session) this.preview = undefined;
        session.completed();
      });
      MizarPreviewSession.current = session; this.preview = session;
      try { await route.pushUrl({ url: 'pages/MediaPreview',params:{mizarPreviewSession:session.id} }); }
      catch (_) { session.close(); throw new MizarSystemError('MEDIA_ERROR', 'Image preview could not open.'); }
      return null;
    }
    throw new MizarSystemError('UNSUPPORTED', 'Unknown system operation.');
  }
  private async permission(name: string, request: boolean): Promise<PermissionInfo> {
    try {
      if (this.disposed) throw new MizarSystemError('CANCELLED', 'Runtime disposed.');
      const result = await this.permissions.permission(name, request);
      if (this.disposed) throw new MizarSystemError('CANCELLED', 'Runtime disposed.');
      return result;
    }
    catch (error) {
      if (error instanceof MizarSystemError) throw error;
      if (error instanceof MizarPermissionError) throw new MizarSystemError(error.code, error.message);
      throw new MizarSystemError('SYSTEM_ERROR', 'Permission operation failed.');
    }
  }
  acquireTransferFile(id: string): string | undefined {
    const path = this.files.get(id);
    if (this.disposed || this.deferred.has(id) || !path) return undefined;
    this.transferLeases.set(id, (this.transferLeases.get(id) ?? 0) + 1); return path;
  }
  acquireDocumentFileLease(id:string):DocumentFileLease|undefined{
    if(this.documentLeases.size>=32)return undefined;const token=util.generateRandomUUID(false);if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(token)||this.documentLeases.has(token))return undefined;const path=this.acquireTransferFile(id);if(!path)return undefined;this.documentLeases.set(token,{fileId:id,decremented:false});return {token:token,path:path};
  }
  releaseDocumentFileLease(token:string):boolean{
    const record=this.documentLeases.get(token);if(!record)return true;
    if(!record.decremented){const count=this.transferLeases.get(record.fileId);if(count===undefined||count<1)return false;if(count===1)this.transferLeases.delete(record.fileId);else this.transferLeases.set(record.fileId,count-1);record.decremented=true;}
    try{if(this.deferred.has(record.fileId)&&!this.release(record.fileId))return false;this.retireMediaIfIdle();}catch(_){return false;}
    this.documentLeases.delete(token);return true;
  }
  releaseTransferFile(id: string): void {
    const count = this.transferLeases.get(id) ?? 0;
    if (count <= 1) this.transferLeases.delete(id); else this.transferLeases.set(id, count - 1);
    if (this.deferred.has(id)) this.release(id);
    this.retireMediaIfIdle();
  }
  private async readManagedFile(json: string): Promise<ManagedReadResult> {
    let parsed: Object;
    try { parsed = JSON.parse(json) as Object; } catch (_) { throw new MizarSystemError('INVALID_ARGUMENT', 'Invalid managed read.'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new MizarSystemError('INVALID_ARGUMENT', 'Invalid managed read.');
    const args = parsed as ManagedReadArgs;
    const keys = Object.keys(parsed), svga = keys.length === 3 && args.purpose === 'svga';
    const limit = (svga ? 8 : 2) * 1024 * 1024;
    if ((!svga && keys.length !== 2) || typeof args.fileId !== 'string' || args.fileId.length < 1 || args.fileId.length > 256 || args.maxBytes !== limit) throw new MizarSystemError('INVALID_ARGUMENT', 'Invalid managed read.');
    const path = this.acquireTransferFile(args.fileId);
    if (!path) throw new MizarSystemError('INVALID_ARGUMENT', 'Managed read requires a live owned file.');
    let file: fileIo.File | undefined = undefined;
    try {
      file = await fileIo.open(path, fileIo.OpenMode.READ_ONLY);
      const stat = await fileIo.stat(file.fd);
      if (!stat.isFile() || stat.size < 0 || stat.size > limit) throw new MizarSystemError('RESOURCE_EXHAUSTED', 'Managed input exceeds the read budget.');
      const bytes = new ArrayBuffer(stat.size);
      const length = await fileIo.read(file.fd, bytes, { length: stat.size });
      if (length !== stat.size || (await fileIo.stat(file.fd)).size !== stat.size) throw new MizarSystemError('MEDIA_ERROR', 'Managed file changed while reading.');
      if (this.disposed) throw new MizarSystemError('CANCELLED', 'Managed read owner disposed.');
      return { base64: new util.Base64Helper().encodeToStringSync(new Uint8Array(bytes)), size: length };
    } catch (error) {
      if (error instanceof MizarSystemError) throw error;
      throw new MizarSystemError('MEDIA_ERROR', 'Owned file could not be read.');
    } finally { if (file) await fileIo.close(file.fd); this.releaseTransferFile(args.fileId); }
  }
  reserveDownload(id: string, maximum: number, streaming: boolean = false): boolean {
    for (const pending of Array.from(this.deferred)) this.release(pending);
    if (this.disposed || !this.mediaOwner.reserve(id, maximum, streaming)) return false;
    this.reservations.set(id, maximum); return true;
  }
  ownedMediaDirectory(): string { return this.mediaOwner.directory; }
  registerDownload(id: string, path: string): boolean {
    const maximum = this.reservations.get(id);
    if (this.disposed || maximum === undefined || !this.mediaOwner.commit(id, path)) return false;
    this.reservations.delete(id);
    this.files.set(id, path); return true;
  }
  cancelDownloadReservation(id: string): void { if (!this.files.has(id)) this.mediaOwner.cancel(id); this.reservations.delete(id); this.retireMediaIfIdle(); }
  finishDownloadCleanup(id: string): boolean {
    if (this.files.has(id) || !this.mediaOwner.release(id)) return false;
    this.reservations.delete(id); this.retireMediaIfIdle(); return true;
  }
  discardCaptureFile(id: string, path: string): void {
    this.files.set(id, path); this.release(id);
  }
  private managedWriterFiles():ManagedWriteFiles {
    return new MizarSystemManagedWriterFiles(this);
  }
  discardOwnedManagedFile(id:string,path:string):void{this.files.set(id,path);if(!this.release(id))throw new MizarManagedWriteError('MEDIA_ERROR');}
  private release(id: string): boolean {
    if (this.held.has(id) || this.transferLeases.has(id)) { this.deferred.add(id); return true; }
    const path = this.files.get(id);
    if (path) {
      if (!this.mediaOwner.release(id, path)) { this.deferred.add(id); return false; }
      this.files.delete(id);
    } else this.mediaOwner.cancel(id);
    this.reservations.delete(id); this.deferred.delete(id); this.retireMediaIfIdle(); return true;
  }
  retireClipboardFile(id:string):boolean{return this.release(id);}
  releaseCapturedFile(id:string):boolean{return this.release(id);}
  private retireMediaIfIdle(): void { if (this.disposed && !this.files.size && !this.reservations.size && !this.transferLeases.size) this.mediaOwner.retire(); }
  dispose(): void {
    if (this.disposed) { for (const id of Array.from(this.deferred)) this.release(id); this.retireMediaIfIdle(); return; }
    const preview = this.preview;
    this.disposed = true; if (!preview) this.held.clear();
    // Mark the owner closing; actual reservations/read leases keep its journal
    // live until late native callbacks discard/release their real outputs.
    this.permissions.dispose();
    this.pasteboardRead.dispose();
    this.clipboardImages?.dispose();
    this.appLauncher?.dispose();
    this.mapNavigation?.dispose();
    this.fontFace?.dispose();
    this.documentAccess?.dispose();
    this.documentShare?.dispose();
    this.fileLocations?.dispose();
    this.viewportCapture?.dispose();
    this.managedFileWriter?.dispose();
    this.uploadSnapshots?.dispose();
    this.resumableDownloads.dispose();
    this.mediaOwner.retire();
    this.systemActions.dispose();
    this.sandboxFiles.dispose();
    this.capture.dispose();
    this.cameraPreview.dispose();
    this.faceDetector.dispose();
    this.images.dispose();
    this.imagePixels?.dispose();
    this.albumSave?.dispose();
    this.transfers.dispose();
    this.network.dispose();
    this.location.dispose();
    // An open preview owns real Image readers. Page disappearance, not the
    // business dispose call, acknowledges the UI end and releases held files.
    if (preview) { preview.closing = true; const dismiss = preview.dismiss; if (dismiss) dismiss(); }
    for (const id of this.files.keys()) this.release(id);
    this.retireMediaIfIdle();
  }
}

/** Narrow concrete ports: ArkTS does not accept structural method literals.
 * Both retain the original System owner and its existing journal/lease store.
 */
class MizarSystemPixelFiles implements PixelFiles, UploadSnapshotFiles, SystemBackgroundDownloadFiles {
  private owner:MizarSystem;private foreground:()=>boolean;
  constructor(owner:MizarSystem,foreground:()=>boolean){this.owner=owner;this.foreground=foreground;}
  active():boolean{return this.foreground();}
  acquireDocumentFileLease(id:string):DocumentFileLease|undefined{return this.owner.acquireDocumentFileLease(id);}
  releaseDocumentFileLease(token:string):boolean{return this.owner.releaseDocumentFileLease(token);}
  ownedMediaDirectory():string{return this.owner.ownedMediaDirectory();}
  reserveDownload(id:string,size:number):boolean{return this.owner.reserveDownload(id,size);}
  registerDownload(id:string,path:string):boolean{return this.owner.registerDownload(id,path);}
  discardCaptureFile(id:string,path:string):void{this.owner.discardCaptureFile(id,path);}
  releaseCapturedFile(id:string):boolean{return this.owner.releaseCapturedFile(id);}
}

class MizarSystemManagedWriterFiles implements ManagedWriteFiles {
  private owner:MizarSystem;
  constructor(owner:MizarSystem){this.owner=owner;}
  ownedMediaDirectory():string{return this.owner.ownedMediaDirectory();}
  reserveDownload(id:string,maximum:number):boolean{return this.owner.reserveDownload(id,maximum);}
  registerDownload(id:string,path:string):boolean{return this.owner.registerDownload(id,path);}
  discardCaptureFile(id:string,path:string):void{this.owner.discardOwnedManagedFile(id,path);}
}
