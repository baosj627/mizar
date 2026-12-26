import { common } from '@kit.AbilityKit';
import { readHarmonyWindow } from './MizarFoldWindow';
import accessibility from '@ohos.accessibility';
import settings from '@ohos.settings';
import { deviceInfo, pasteboard } from '@kit.BasicServicesKit';
import { MizarMmkvStore, MizarStorageInspectionError, validateMizarStorageNamespace, MizarEncryptedStorageOwner } from './MizarMmkvStore';
import { window, Router } from '@kit.ArkUI';
import { LynxContext, LynxModule } from '@lynx/lynx';
import { MizarSystem, MizarSystemError, NetworkStatusEvent, MizarPreviewSession } from './MizarSystem';
import {MizarMapOwner,MizarMapError} from './MizarMapOwner';
import { MapContextNativeEvent } from './MizarMapContextChannel';
import { MizarWifi, MizarWifiError } from './MizarWifi';
import { MizarWifiJoin, MizarWifiJoinError } from './MizarWifiJoin';
import { MizarWebViewOwner, MizarWebViewError, PackagedWebViewNativeEvent } from './MizarWebViewOwner';
import { MizarMemoryWarning, MizarMemoryWarningError, MemoryWarningEvent } from './MizarMemoryWarning';
import { MizarImageCache, MizarImageCacheError } from './MizarImageCache';
import { MizarImageSourceCache, MizarImageSourceCacheError } from './MizarImageSourceCache';
import { MizarClipboardHTML, MizarClipboardHTMLError } from './MizarClipboardHTML';
import { MizarScreenReaderEvents, MizarScreenReaderEventsError, ScreenReaderInvalidation } from './MizarScreenReaderEvents';
import { MizarPerformance, MizarPerformanceError, PerformanceFrameEvent } from './MizarPerformance';
import { LocationEvent } from './MizarLocation';
import { TransferProgress } from './MizarTransfer';
import { MizarRequest, MizarRequestError, RequestStreamEvent } from './MizarRequest';
import { MizarNativeTasks } from './MizarNativeTasks';
import { MizarNativeTaskError } from './MizarTaskPolicy';
import { MizarPolicy } from './MizarPolicy';
import { MizarWindowGrey, MizarWindowGreyError } from './MizarWindowGrey';
import { MizarBundleBridge } from './MizarBundleBridge';
import { MizarBundleBridgeError } from './MizarBundleResumePolicy';
import { MizarSockets, MizarSocketError, MizarSocketEvent } from './MizarSockets';
import { MizarAppState, MizarAppStateError, AppStateEvent } from './MizarAppState';
import { MizarSystemPreferences, MizarSystemPreferencesError, SystemPreferencesEvent } from './MizarSystemPreferences';
import { MizarAppEnter, MizarAppEnterError, AppEnterEvent } from './MizarAppEnter';
import { MizarAccessibility, MizarAccessibilityError } from './MizarAccessibility';
import { MizarSecureStorage, MizarSecureStorageError } from './MizarSecureStorage';
import { MizarEncryptedMaintenance,MizarEncryptedMaintenanceError,EMPhysicalPacket } from './MizarEncryptedMaintenance';
import { MizarCrypto, MizarCryptoError } from './MizarCrypto';
import { MizarCryptoTasks, MizarCryptoTaskError, CryptoTaskCapabilities } from './MizarCryptoTasks';
import { MizarAppControl, MizarAppControlError } from './MizarAppControl';
import { MizarWindowControls, MizarWindowControlError } from './MizarWindowControls';
import { MizarResumableDownload, DownloadTaskEvent } from './MizarResumableDownload';
import { MizarUploadSnapshots } from './MizarUploadSnapshots';
import { MizarSystemBackgroundDownload } from './MizarSystemBackgroundDownload';
import { MizarEditorAssets } from './MizarEditorAssets';
import { MizarViewportSources } from './MizarViewportCapture';
import { MizarAudio, MizarAudioError, AudioNativeEvent } from './MizarAudio';
import { MizarPhysicalSensors, MizarPhysicalSensorError, PhysicalSensorEvent } from './MizarPhysicalSensors';
import { MizarScreenPrivacy, MizarScreenPrivacyError, ScreenPrivacyEvent } from './MizarScreenPrivacy';
import { MizarVideoProcessing, MizarVideoProcessingError } from './MizarVideoProcessing';
import { MizarVideoPlayer, MizarVideoError } from './MizarVideoPlayer';
import { MizarLocalNotifications, MizarNotificationError, LocalNotificationClick } from './MizarLocalNotifications';

interface NativeModuleDescriptor { key: string; version: string; scope: string; operations: string[] }
interface NativeModuleCatalog { schema: number; bridgeVersion: string; metadataOnly: boolean; source: string; modules: NativeModuleDescriptor[] }
interface EditorContextCapabilities { create: boolean }
interface Capabilities { version: string; storage: string; window: boolean; operations: string[]; nativeCatalog?: NativeModuleCatalog; cryptoTasks?: CryptoTaskCapabilities; editorContext?: EditorContextCapabilities }
interface BridgeError { code: string; message: string; physicalPending?:boolean }
type BridgeData = Object | null;
interface BridgeResult { data: BridgeData; error?: BridgeError; maintenancePhysicalComplete?:boolean; navigationPending?: boolean }
interface StorageInspectionArgs { namespace: string; includeValues?: boolean }
type Callback = (result: BridgeResult) => void;

export class MizarSDKFileLease {
  readonly path:string; private token:string; private source:MizarSystem;
  constructor(source:MizarSystem,token:string,path:string){this.source=source;this.token=token;this.path=path;}
  release():boolean{if(!this.token)return true;const result=this.source.releaseDocumentFileLease(this.token);if(result)this.token='';return result;}
}

export class MizarRuntime extends LynxModule {
  private static instances: Map<LynxContext, MizarRuntime> = new Map();
  /** Native SDK glue only; the exact acquiring system remains the release owner. */
  static acquireSDKFile(context:LynxContext,id:string):MizarSDKFileLease|undefined {
    const owner=MizarRuntime.instances.get(context);if(!owner||owner.disposed)return undefined;
    const lease=owner.system.acquireDocumentFileLease(id);if(!lease)return undefined;
    return new MizarSDKFileLease(owner.system,lease.token,lease.path);
  }
  private static downloadStates: Map<common.UIAbilityContext, boolean> = new Map();
  private storage: MizarMmkvStore | null = null;
  private encryptedStorage:MizarEncryptedStorageOwner;
  private encryptedMaintenance:MizarEncryptedMaintenance;
  private system: MizarSystem;
  private mapOwner:MizarMapOwner;
  private wifi:MizarWifi;
  private wifiJoin:MizarWifiJoin;
  private packagedWebView:MizarWebViewOwner;
  private memoryWarning:MizarMemoryWarning;
  private imageCache:MizarImageCache;
  private imageSourceCache:MizarImageSourceCache;
  private clipboardHTML:MizarClipboardHTML;
  private screenReaderEvents:MizarScreenReaderEvents;
  private performance:MizarPerformance;
  private owner: LynxContext;
  private abilityContext: common.UIAbilityContext;
  private request: MizarRequest;
  private tasks: MizarNativeTasks;
  private sockets: MizarSockets;
  private appState: MizarAppState;
  private appEnter: MizarAppEnter;
  private accessibility: MizarAccessibility;
  private secureStorage: MizarSecureStorage;
  private crypto: MizarCrypto;
  private cryptoTasks: MizarCryptoTasks;
  private appControl: MizarAppControl;
  private windowControls: MizarWindowControls;
  private systemPreferences: MizarSystemPreferences;
  private audio:MizarAudio;
  private physicalSensors:MizarPhysicalSensors;
  private screenPrivacy:MizarScreenPrivacy;
  private videoProcessing:MizarVideoProcessing;
  private videoPlayer:MizarVideoPlayer;
  private localNotifications:MizarLocalNotifications;
  private disposed: boolean = false;

  constructor(context: LynxContext, param?: Object) {
    super(context, param);
    this.owner = context;
    this.abilityContext = param as common.UIAbilityContext;
    this.request = new MizarRequest((event: RequestStreamEvent): void => { if (!this.disposed) this.owner.sendGlobalEvent('MizarRequestStream', [event]); });
    this.sockets = new MizarSockets((event: MizarSocketEvent): void => { if (!this.disposed) this.owner.sendGlobalEvent('MizarSocketEvent', [event]); });
    this.appState = new MizarAppState(param as common.UIAbilityContext, (event: AppStateEvent): void => { if (!this.disposed) this.owner.sendGlobalEvent('MizarAppStateChanged', [event]); });
    this.appEnter = new MizarAppEnter(param as common.UIAbilityContext, (event: AppEnterEvent): void => { if (!this.disposed) this.owner.sendGlobalEvent('MizarAppEntered', [event]); });
    this.systemPreferences = new MizarSystemPreferences(param as common.UIAbilityContext, (event: SystemPreferencesEvent): void => {
      if (!this.disposed) this.owner.sendGlobalEvent('MizarSystemPreferencesChanged', [event]);
    });
    this.accessibility = new MizarAccessibility(param as common.UIAbilityContext, async (): Promise<number | null> => {
      const value = await this.systemPreferences.invoke('getSystemPreferences', '{}') as Record<string, Object>;
      return typeof value.fontScale === 'number' ? value.fontScale as number : null;
    });
    this.encryptedStorage=new MizarEncryptedStorageOwner(param as common.UIAbilityContext);
    this.encryptedMaintenance=new MizarEncryptedMaintenance(param as common.UIAbilityContext);
    this.secureStorage=new MizarSecureStorage(param as common.UIAbilityContext);
    this.crypto=new MizarCrypto();
    this.cryptoTasks=new MizarCryptoTasks();
    this.appControl=new MizarAppControl(param as common.UIAbilityContext);
    this.windowControls=new MizarWindowControls(param as common.UIAbilityContext);
    this.tasks = new MizarNativeTasks(param as common.UIAbilityContext);
    MizarRuntime.instances.set(context, this);
    this.system = new MizarSystem(param as common.UIAbilityContext, (event: NetworkStatusEvent): void => {
      this.owner.sendGlobalEvent('MizarNetworkStatusChanged', [event]);
    }, (event: LocationEvent): void => {
      this.owner.sendGlobalEvent('MizarLocationChanged', [event]);
    }, (event: TransferProgress): void => {
      this.owner.sendGlobalEvent('MizarTransferProgress', [event]);
    }, context, (event: DownloadTaskEvent): void => { if (!this.disposed) this.owner.sendGlobalEvent('MizarDownloadTask', [event]); }, (): boolean => MizarRuntime.downloadStates.get(this.abilityContext) === true);
    this.audio=new MizarAudio(this.system,():Promise<boolean>=>this.system.audioRecordingPermission(),():boolean=>!this.disposed&&MizarRuntime.downloadStates.get(this.abilityContext)===true,(event):void=>{if(!this.disposed)this.owner.sendGlobalEvent('MizarAudioEvent',[event]);});
    this.videoPlayer=new MizarVideoPlayer(this.system,():Router|undefined=>MizarPreviewSession.route(this.owner),():boolean=>!this.disposed&&MizarRuntime.downloadStates.get(this.abilityContext)===true,this.owner);
    this.localNotifications=new MizarLocalNotifications(this.abilityContext,(event:LocalNotificationClick):void=>{if(!this.disposed)this.owner.sendGlobalEvent('MizarLocalNotificationClick',[event]);});
    this.physicalSensors=new MizarPhysicalSensors(():boolean=>!this.disposed&&MizarRuntime.downloadStates.get(this.abilityContext)===true,(event:PhysicalSensorEvent):void=>{if(!this.disposed)this.owner.sendGlobalEvent('MizarSensorEvent',[event]);});
    this.screenPrivacy=new MizarScreenPrivacy(this.abilityContext,():boolean=>!this.disposed&&MizarRuntime.downloadStates.get(this.abilityContext)===true,(event:ScreenPrivacyEvent):void=>{if(!this.disposed)this.owner.sendGlobalEvent('MizarScreenPrivacyEvent',[event]);});
    this.videoProcessing=new MizarVideoProcessing(this.system.editorPixelFiles());
    this.mapOwner=new MizarMapOwner(param as common.UIAbilityContext,(action:string,args:Object):Promise<Object|null>=>this.system.invoke(action,JSON.stringify(args)),typeof this.owner.sendGlobalEvent==='function'?(event:MapContextNativeEvent):void=>{if(!this.disposed)this.owner.sendGlobalEvent('MizarMapContextEvent',[event]);}:undefined);
    this.wifi=new MizarWifi(():boolean=>!this.disposed&&MizarRuntime.downloadStates.get(this.abilityContext)===true);
    this.wifiJoin=new MizarWifiJoin(():boolean=>!this.disposed&&MizarRuntime.downloadStates.get(this.abilityContext)===true,():boolean=>!this.disposed);
    this.packagedWebView=new MizarWebViewOwner(this.abilityContext,(event:PackagedWebViewNativeEvent):void=>{if(!this.disposed)this.owner.sendGlobalEvent('MizarWebViewContextEvent',[event]);});
    this.packagedWebView.setEditorAssets(new MizarEditorAssets(this.system.editorPixelFiles()));
    this.memoryWarning=new MizarMemoryWarning(this.abilityContext,(event:MemoryWarningEvent):void=>{if(!this.disposed)this.owner.sendGlobalEvent('MizarMemoryWarning',[event]);});
    this.imageCache=new MizarImageCache(():boolean=>!this.disposed);
    this.imageSourceCache=new MizarImageSourceCache(this.abilityContext.filesDir,():boolean=>!this.disposed);
    this.clipboardHTML=new MizarClipboardHTML(():boolean=>!this.disposed&&MizarRuntime.downloadStates.get(this.abilityContext)===true,():Promise<pasteboard.PasteData>=>this.system.clipboardReadData());
    this.screenReaderEvents=new MizarScreenReaderEvents((event:ScreenReaderInvalidation):void=>{if(!this.disposed&&typeof this.owner.sendGlobalEvent==='function')this.owner.sendGlobalEvent('MizarScreenReaderChanged',[event]);});
    this.performance=new MizarPerformance(():window.Window|undefined=>!this.disposed?MizarWindowControls.ownedCaptureWindow(this.abilityContext):undefined,():boolean=>!this.disposed,():boolean=>!this.disposed&&MizarRuntime.downloadStates.get(this.abilityContext)===true,typeof this.owner.sendGlobalEvent==='function'?(event:PerformanceFrameEvent):void=>{if(!this.disposed)this.owner.sendGlobalEvent('MizarPerformanceFrames',[event]);}:undefined);
    try {
      this.storage = MizarMmkvStore.open(param as common.UIAbilityContext);
    } catch (_) { this.storage = null; }
  }

  getCapabilities(callback: Callback): void {
    const capabilities: Capabilities = { version: '2', storage: this.storage ? 'persistent' : 'unavailable',
      window: AppStorage.has('mizarMainWindow'), operations: MizarSystem.availableOperations().concat(['request', 'requestStream', 'cancelRequest', 'requestBinary', 'configureRequestCookies', 'getRequestCookies', 'setRequestCookie', 'removeRequestCookies', 'svgaPlayback']).concat(MizarNativeTasks.operations).concat(MizarWindowGrey.operations).concat(MizarMapOwner.operations)
        .concat(this.storage && !this.disposed ? ['inspectStorage', 'flushStorage', 'clearStorage', 'trimStorage', 'getStorageBackendInfo'].concat(MizarEncryptedStorageOwner.operations) : []).concat(!this.disposed ? MizarBundleBridge.capabilities(this.owner).concat(MizarSockets.operations).concat(MizarAppState.operations).concat(MizarSystemPreferences.operations).concat(this.appEnter.available() ? MizarAppEnter.operations : []).concat(this.accessibility.availableOperations()).concat(this.secureStorage.availableOperations()).concat(this.crypto.availableOperations()).concat(this.appControl.availableOperations()).concat(this.windowControls.availableOperations()).concat(typeof this.system.downloadTaskOperations === 'function' ? this.system.downloadTaskOperations() : []).concat(typeof this.system.viewportCaptureOperations==='function'?this.system.viewportCaptureOperations():[]) : []) };
    if(!this.disposed){capabilities.operations=capabilities.operations.concat(['getWifiCapabilities','getConnectedWifi','getWifiList','cancelWifiTask','getImageCompositionCapabilities','getImagePixelCapabilities','readImagePixels','writeImagePixels','cancelImagePixels']);if(typeof this.owner.sendGlobalEvent==='function')capabilities.operations=capabilities.operations.concat(MizarWebViewOwner.operations).concat(MizarMemoryWarning.operations);}
    capabilities.operations = Array.from(new Set<string>(capabilities.operations));
    if(!this.disposed)capabilities.operations=capabilities.operations.concat(MizarWifiJoin.operations);
    if(!this.disposed){capabilities.operations=capabilities.operations.concat(MizarCryptoTasks.operations);capabilities.cryptoTasks=this.cryptoTasks.capabilities();}
    if(!this.disposed&&typeof this.owner.sendGlobalEvent==='function'&&this.windowControls.availableOperations().includes('getScreenOrientation'))capabilities.operations.push('subscribeScreenOrientation'); // Event capability marker; not an invoke action.
    if(!this.disposed&&typeof this.owner.sendGlobalEvent==='function')capabilities.operations=capabilities.operations.concat(MizarPerformance.operations);
    if(!this.disposed)capabilities.operations.push('getImageCacheCapabilities'); // Native ImageKnifePro exposes no accounting/clear port.
    if(!this.disposed)capabilities.operations=capabilities.operations.concat(MizarImageSourceCache.operations);
    if(!this.disposed&&MizarClipboardHTML.available())capabilities.operations=capabilities.operations.concat(MizarClipboardHTML.operations);
    if(!this.disposed&&typeof this.owner.sendGlobalEvent==='function'&&this.screenReaderEvents.available())capabilities.operations=capabilities.operations.concat(MizarScreenReaderEvents.operations);
    if(!this.disposed&&typeof this.system.downloadCheckpointOperations==='function')capabilities.operations=capabilities.operations.concat(this.system.downloadCheckpointOperations());
    if(!this.disposed&&typeof this.system.uploadSnapshotOperations==='function')capabilities.operations=capabilities.operations.concat(this.system.uploadSnapshotOperations());
    if(!this.disposed&&typeof this.system.systemBackgroundDownloadOperations==='function')capabilities.operations=capabilities.operations.concat(this.system.systemBackgroundDownloadOperations());
    if(this.storage&&!this.disposed)capabilities.operations=capabilities.operations.concat(this.encryptedMaintenance.availableOperations());
    if(!this.disposed&&canIUse('SystemCapability.Multimedia.Media.AVPlayer'))capabilities.operations=capabilities.operations.concat(MizarAudio.operations,['audioMixWithOthers']);
    if(!this.disposed&&canIUse('SystemCapability.Multimedia.Media.AVPlayer')&&canIUse('SystemCapability.Multimedia.Media.AVRecorder'))capabilities.operations=capabilities.operations.concat(['recordAudio','pauseAudioRecording']);
    if(!this.disposed&&canIUse('SystemCapability.Multimedia.Media.AVPlayer')&&typeof this.owner.sendGlobalEvent==='function')capabilities.operations.push('audioInterruptionEvents');
    if(!this.disposed&&canIUse('SystemCapability.Multimedia.Media.AVPlayer')&&MizarPreviewSession.route(this.owner))capabilities.operations=capabilities.operations.concat(MizarVideoPlayer.operations,['remoteVideoPlayer','videoEmbeddedFullscreen']);
    if(!this.disposed&&typeof this.owner.sendGlobalEvent==='function')capabilities.operations=capabilities.operations.concat(MizarLocalNotifications.operations);
    if(!this.disposed&&typeof this.owner.sendGlobalEvent==='function')capabilities.operations=capabilities.operations.concat(MizarPhysicalSensors.operations,MizarScreenPrivacy.operations,['incomingAppLinks','embeddedVideoPlayer']);
    if(!this.disposed)capabilities.operations=capabilities.operations.concat(MizarVideoProcessing.operations.filter((operation:string):boolean=>MizarVideoProcessing.available(operation)));
    if(!this.disposed&&typeof this.owner.sendGlobalEvent==='function')capabilities.operations.push('nativeRuntimeErrors','nativePromiseRejections');
    // This is the concrete registered invoke protocol, not a vendor SDK version
    // and never a JS class-name/path reflection mechanism.
    capabilities.nativeCatalog = { schema: 1, bridgeVersion: '2', metadataOnly: true, source: 'harmony-native-registry', modules: this.disposed ? [] : [{ key: 'MizarRuntime', version: '2', scope: 'runtime', operations: capabilities.operations.slice() }] };
    const editorContext: EditorContextCapabilities = {create:!this.disposed&&typeof this.owner.sendGlobalEvent==='function'&&this.packagedWebView.editorAvailable()};
    capabilities.editorContext=editorContext;
    callback({ data: capabilities });
  }

  invoke(action: string, json: string, callback: Callback): void {
    if(MizarImageSourceCache.handles(action)){
      this.imageSourceCache.invoke(action,json).then((data:Object):void=>{try{callback({data:data});}catch(_){}},(error:Error):void=>{try{callback({data:null,error:{code:error instanceof MizarImageSourceCacheError?error.code:'STORAGE_ERROR',message:'Image source cache operation did not complete.'}});}catch(_){}});return;
    }
    if(MizarPhysicalSensors.handles(action)){
      try{callback({data:this.physicalSensors.invoke(action,json)});}catch(error){callback({data:null,error:{code:error instanceof MizarPhysicalSensorError?error.code:'SYSTEM_ERROR',message:'Sensor operation did not complete.'}});}return;
    }
    if(MizarScreenPrivacy.handles(action)){
      this.screenPrivacy.invoke(action,json).then((data:Object|null):void=>{callback({data:data});},(error:Error):void=>{callback({data:null,error:{code:error instanceof MizarScreenPrivacyError?error.code:'SYSTEM_ERROR',message:'Privacy operation did not complete.'}});});return;
    }
    if(MizarVideoProcessing.handles(action)){
      this.videoProcessing.invoke(action,json).then((data:Object):void=>{callback({data:data});},(error:Error):void=>{callback({data:null,error:{code:error instanceof MizarVideoProcessingError?error.code:'MEDIA_ERROR',message:'Video processing did not complete.'}});});return;
    }
    // Close/cancel callbacks acknowledge the actual original native cleanup even
    // after logical runtime retirement; they must not be lost to active-only dispatch.
    if(MizarAudio.operations.includes(action)){this.audio.invoke(action,json).then((data:Object|null):void=>{try{callback({data:data});}catch(_){}},(error:Error):void=>{try{callback({data:null,error:{code:error instanceof MizarAudioError?error.code:'MEDIA_ERROR',message:'Owned audio operation did not complete.'}});}catch(_){}});return;}
    if(MizarVideoPlayer.handles(action)){this.videoPlayer.invoke(action,json).then((data:Object|null):void=>{try{callback({data:data});}catch(_){}},(error:Error):void=>{try{callback({data:null,error:{code:error instanceof MizarVideoError?error.code:'MEDIA_ERROR',message:'Owned video viewer did not complete.'}});}catch(_){}});return;}
    if(MizarLocalNotifications.handles(action)){this.localNotifications.invoke(action,json).then((data:Object|null):void=>{try{callback({data:data});}catch(_){}},(error:Error):void=>{try{callback({data:null,error:{code:error instanceof MizarNotificationError?error.code:'SYSTEM_ERROR',message:'Local notification did not complete.'}});}catch(_){}});return;}
    if (['measureText', 'getVibrationCapabilities', 'vibratePattern'].includes(action)) {
      // Real measurement/OS callback, not disposed-state synthetic completion.
      this.system.invoke(action,json).then((data:Object|null):void=>{try{callback({data:data});}catch(_){}},(error:Error):void=>{try{callback({data:null,error:{code:error instanceof MizarSystemError?error.code:'SYSTEM_ERROR',message:'Owned bounded operation did not settle.'}});}catch(_){}});return;
    }
    if (action === 'reloadWebViewContext') {
      this.packagedWebView.invoke(action,json).then((data:Object|null):void=>{try{callback({data:data});}catch(_){}},(error:Error):void=>{try{callback({data:null,error:{code:error instanceof MizarWebViewError?error.code:'SYSTEM_ERROR',message:'Owned packaged reload did not settle.'}});}catch(_){}});return;
    }
    if(MizarClipboardHTML.handles(action)){
      this.clipboardHTML.invoke(action,json).then((data:Object):void=>{try{callback({data:data});}catch(_){}},(error:Error):void=>{try{callback({data:null,error:{code:error instanceof MizarClipboardHTMLError?error.code:'SYSTEM_ERROR',message:'The OS raw HTML clipboard operation did not complete.'}});}catch(_){}});return;
    }
    if(MizarImageCache.handles(action)){
      this.imageCache.invoke(action,json).then((data:Object):void=>{try{callback({data:data});}catch(_){}},(error:Error):void=>{try{callback({data:null,error:{code:error instanceof MizarImageCacheError?error.code:'SYSTEM_ERROR',message:'Original renderer cache operation did not complete.'}});}catch(_){}});return;
    }
    if(MizarScreenReaderEvents.operations.includes(action)){
      try{if(this.disposed&&action!=='stopScreenReaderListener')throw new MizarScreenReaderEventsError('CANCELLED');callback({data:this.screenReaderEvents.invoke(action,json)});}catch(error){try{callback({data:null,error:{code:error instanceof MizarScreenReaderEventsError?error.code:'SYSTEM_ERROR',message:'Original reader observer operation did not complete.'}});}catch(_){}}return;
    }
    if(MizarSystemBackgroundDownload.handles(action)){
      this.system.invoke(action,json).then((data:Object|null):void=>{try{callback({data:data});}catch(_){}},(error:Error):void=>{try{callback({data:null,error:{code:error instanceof MizarSystemError?error.code:'MEDIA_ERROR',message:'Original system download source did not settle.'}});}catch(_){}});return;
    }
    if(['prepareEditorImage','bindEditorImages','releaseEditorImages'].includes(action)){
      // Actual original copy/decoder/FD/media-pool cleanup ACK, not a generic
      // disposed-state early return. The original WebView owner stays captured.
      this.packagedWebView.invoke(action,json).then((data:Object|null):void=>{try{callback({data:data});}catch(_){}},(error:Error):void=>{try{callback({data:null,error:{code:error instanceof MizarWebViewError?error.code:'MEDIA_ERROR',message:'Original editor image work or cleanup did not complete.'}});}catch(_){}});return;
    }
    if(MizarUploadSnapshots.handles(action)){
      // Exact source FD/copy/delete completion remains observable after logical
      // Runtime destroy. It is not sent through generic active-only callbacks.
      this.system.invoke(action,json).then((data:Object|null):void=>{try{callback({data:data});}catch(_){}},(error:Error):void=>{try{callback({data:null,error:{code:error instanceof MizarSystemError?error.code:'MEDIA_ERROR',message:'Original owned upload snapshot did not complete.',physicalPending:error instanceof MizarSystemError?error.physicalPending:true}});}catch(_){}});return;
    }
    if(MizarEncryptedMaintenance.operations.includes(action)){
      // Actual original HUKS/FD/MMKV completion survives logical Runtime destroy.
      this.encryptedMaintenance.invoke(action,json).then((packet:EMPhysicalPacket):void=>{const result:BridgeResult={data:packet.data,error:packet.error?{code:packet.error.code,message:packet.error.message}:undefined,maintenancePhysicalComplete:packet.maintenancePhysicalComplete};try{callback(result);}catch(_){};});return;
    }
    if(action==='encryptedStorageOpen'){
      let args:Record<string,Object>;try{if(this.disposed)throw new MizarStorageInspectionError('CANCELLED');if(typeof json!=='string'||json.length>4096)throw new MizarStorageInspectionError('INVALID_ARGUMENT');args=JSON.parse(json) as Record<string,Object>;if(!args||Array.isArray(args)||Object.keys(args).length!==3||!['namespace','id','key'].every((field:string):boolean=>Object.keys(args).includes(field))||typeof args.namespace!=='string'||typeof args.id!=='string'||typeof args.key!=='string'||!/^[!-~]{16}$/.test(args.key as string))throw new MizarStorageInspectionError('INVALID_ARGUMENT');}
      catch(error){callback({data:null,error:{code:error instanceof MizarStorageInspectionError?error.code:'INVALID_ARGUMENT',message:'Invalid original encrypted storage open.'}});return;}
      this.encryptedMaintenance.openOriginal(args.namespace as string,args.id as string,():Object|null=>{if(this.disposed)throw new MizarStorageInspectionError('CANCELLED');return this.encryptedStorage.perform(action,json);}).then((data:Object|null):void=>{try{callback({data:data});}catch(_){}},(error:Error):void=>{try{callback({data:null,error:{code:error instanceof MizarEncryptedMaintenanceError?error.code:'STORAGE_ERROR',message:'Protected current generation could not be opened.'}});}catch(_){}});return;
    }
    // These callbacks settle real protected/file/claim work. Logical destroy
    // cannot acknowledge the original physical job before its actual result.
    if (MizarResumableDownload.checkpointOperations.includes(action) || action === 'releaseDownloadTask') {
      this.system.invoke(action,json).then((data:Object|null):void=>{try{callback({data:data});}catch(_){}},(error:Error):void=>{try{callback({data:null,error:{code:error instanceof MizarSystemError?error.code:'NETWORK_ERROR',message:'Original checkpoint work or actual cleanup did not complete.'}});}catch(_){}});return;
    }
    if(MizarWifiJoin.handles(action)){this.wifiJoin.invoke(action,json).then((data:Object|null):void=>{if(!this.disposed)try{callback({data:data});}catch(_){}},(error:Error):void=>{if(!this.disposed)try{callback({data:null,error:{code:error instanceof MizarWifiJoinError?error.code:'NETWORK_ERROR',message:'Wi-Fi configuration did not complete.'}});}catch(_){}});return;}
    if (action === 'dispose') { this.destroy(); callback({ data: null }); return; }
    if(MizarPerformance.handles(action)){this.performance.invoke(action,json).then((data:Object|null):void=>{if(!this.disposed)try{callback({data:data});}catch(_){}},(error:Error):void=>{if(!this.disposed)try{callback({data:null,error:{code:error instanceof MizarPerformanceError?error.code:'SYSTEM_ERROR',message:'Self-performance work did not complete.'}});}catch(_){}});return;}
    if(MizarMemoryWarning.operations.includes(action)){let result:BridgeResult;try{result={data:this.memoryWarning.invoke(action,json)};}catch(error){result={data:null,error:{code:error instanceof MizarMemoryWarningError?error.code:'SYSTEM_ERROR',message:'Memory observer did not complete.'}};}if(!this.disposed)try{callback(result);}catch(_){}return;}
    if(MizarWifi.handles(action)){this.wifi.invoke(action,json).then((data:Object|null):void=>{if(!this.disposed)try{callback({data:data});}catch(_){}},(error:Error):void=>{if(!this.disposed)try{callback({data:null,error:{code:error instanceof MizarWifiError?error.code:'NETWORK_ERROR',message:'Wi-Fi operation did not complete.'}});}catch(_){}});return;}
    if(MizarWebViewOwner.operations.includes(action)){this.packagedWebView.invoke(action,json).then((data:Object|null):void=>{if(!this.disposed)try{callback({data:data});}catch(_){}},(error:Error):void=>{if(!this.disposed)try{callback({data:null,error:{code:error instanceof MizarWebViewError?error.code:'SYSTEM_ERROR',message:'Owned packaged page did not complete.'}});}catch(_){}});return;}
    if (MizarResumableDownload.operations.includes(action)) {
      this.system.invoke(action,json).then((data:Object|null):void=>{if(!this.disposed)try{callback({data:data});}catch(_){/* Exact owned snapshot/completion only. */}},(error:Error):void=>{if(!this.disposed)try{callback({data:null,error:{code:error instanceof MizarSystemError?error.code:'NETWORK_ERROR',message:'Owned download or physical cleanup did not complete.'}});}catch(_){/* No late callback into retired Lynx context. */}});return;
    }
    if (MizarWindowControls.operations.includes(action)) {
      this.windowControls.invoke(action,json).then((data:Object):void=>{if(!this.disposed)try{callback({data:data});}catch(_){/* Actual OS receipt only. */}},(error:Error):void=>{if(!this.disposed)try{callback({data:null,error:{code:error instanceof MizarWindowControlError?error.code:'SYSTEM_ERROR',message:'Owned window request or restoration did not complete.'}});}catch(_){/* No late delivery into a retired runtime. */}});return;
    }
    if(MizarAppControl.operations.includes(action)){this.appControl.invoke(action,json).then((data:Object):void=>{if(!this.disposed)try{callback({data:data});}catch(_){/* Only the actual OS request receipt. */}},(error:Error):void=>{if(!this.disposed)try{callback({data:null,error:{code:error instanceof MizarAppControlError?error.code:'SYSTEM_ERROR',message:'Owned application lifecycle request did not complete.'}});}catch(_){/* Do not resurrect ended hosts. */}});return;}
    if (MizarCrypto.operations.includes(action)) {this.crypto.invoke(action,json).then((data:Object):void=>{if(!this.disposed)try{callback({data:data});}catch(_){/* No random bytes are logged. */}},(error:Error):void=>{if(!this.disposed)try{callback({data:null,error:{code:error instanceof MizarCryptoError?error.code:'SYSTEM_ERROR',message:'System secure randomness did not complete; no fallback.'}});}catch(_){/* No second or late completion. */}});return;}
    if(MizarCryptoTasks.operations.includes(action)){this.cryptoTasks.invoke(action,json).then((data:Object):void=>{try{callback({data:data});}catch(_){}},(error:Error):void=>{try{callback({data:null,error:{code:error instanceof MizarCryptoTaskError?error.code:'SYSTEM_ERROR',message:'Owned cryptographic work or cleanup did not complete.'}});}catch(_){}});return;}
    if (MizarSecureStorage.operations.includes(action)) {
      this.secureStorage.invoke(action, json).then((data:Object|null):void=>{if(!this.disposed)try{callback({data:data});}catch(_){/* Secret results never logged or retried. */}},(error:Error):void=>{if(!this.disposed)try{callback({data:null,error:{code:error instanceof MizarSecureStorageError?error.code:'STORAGE_ERROR',message:'Protected storage operation did not complete; no plaintext fallback.'}});}catch(_){/* No late delivery. */}});return;
    }
    if (MizarAccessibility.operations.includes(action)) {
      this.accessibility.invoke(action, json).then((data: Object | null): void => {
        if (!this.disposed) try { callback({ data: data }); } catch (_) { /* Isolate consumers without text logs. */ }
      }, (error: Error): void => {
        if (!this.disposed) try { callback({ data: null, error: { code: error instanceof MizarAccessibilityError ? error.code : 'SYSTEM_ERROR', message: 'Accessibility operation unavailable.' } }); } catch (_) { /* No second completion. */ }
      }); return;
    }
    if (MizarAppEnter.operations.includes(action)) {
      let result: BridgeResult;
      try { result = { data: this.appEnter.invoke(action, json) }; }
      catch (error) { result = { data: null, error: { code: error instanceof MizarAppEnterError ? error.code : 'SYSTEM_ERROR', message: 'Application entry operation unavailable.' } }; }
      if (this.disposed) return;
      try { callback(result); } catch (_) { /* Isolate the consumer without echoing entry values. */ } return;
    }
    if (MizarSystemPreferences.operations.includes(action)) {
      this.systemPreferences.invoke(action, json).then((data: Object | null): void => {
        if (this.disposed) return;
        try { callback({ data: data }); } catch (_) { /* Consumer errors are not a second SDK completion. */ }
      }, (error: Error): void => {
        if (this.disposed) return;
        try { callback({ data: null, error: { code: error instanceof MizarSystemPreferencesError ? error.code : 'SYSTEM_ERROR', message: 'System preferences are unavailable.' } }); } catch (_) { /* Isolate the consumer. */ }
      }); return;
    }
    if (action === 'composeSMS') {
      this.system.invoke(action, json).then((data: Object | null): void => {
        if (this.disposed) return;
        try { callback({ data: data }); } catch (_) { /* Opening a composer cannot become two completions. */ }
      }, (error: Error): void => {
        if (this.disposed) return;
        try { callback({ data: null, error: { code: error instanceof MizarSystemError ? error.code : 'SYSTEM_ERROR', message: 'SMS composer could not open.' } }); } catch (_) { /* Isolate the consumer. */ }
      }); return;
    }
    if (MizarAppState.operations.includes(action)) {
      if (this.disposed) return;
      let result: BridgeResult;
      try { result = { data: this.appState.invoke(action, json) }; }
      catch (error) { result = { data: null, error: { code: error instanceof MizarAppStateError ? error.code : 'SYSTEM_ERROR', message: 'Application state is unavailable.' } }; }
      if (!this.disposed) try { callback(result); } catch (_) { /* Initial lifecycle delivery may retire this exact runtime. */ } return;
    }
    if (MizarSockets.operations.includes(action)) {
      this.sockets.invoke(action, json).then((data: Object | null): void => {
        if (this.disposed) return;
        try { callback({ data: data }); } catch (_) { /* A retired SDK consumer cannot become a second completion. */ }
      }, (error: Error): void => {
        if (this.disposed) return;
        try { callback({ data: null, error: { code: error instanceof MizarSocketError ? error.code : 'NETWORK_ERROR', message: 'WebSocket operation could not complete.' } }); } catch (_) { /* Consumer-owned error. */ }
      }); return;
    }
    if (MizarBundleBridge.handles(action)) {
      if (this.disposed) { callback({ data: null, error: { code: 'CANCELLED', message: 'Bundle runtime owner ended.' } }); return; }
      const reply: BridgeResult = { data: null };
      MizarBundleBridge.invoke(this.owner, action, json, (): void => { reply.navigationPending = true; }).then((data: Object | null): void => {
        if (!this.disposed) { reply.data = data; callback(reply); }
      }, (error: Error): void => { if (!this.disposed) callback({ data: null, error: { code: error instanceof MizarBundleBridgeError ? error.code : 'SYSTEM_ERROR', message: 'Bundle operation failed.' } }); }); return;
    }
    if(MizarMapOwner.operations.includes(action)){this.mapOwner.invoke(action,json).then((data:Object|null):void=>{callback({data:data});},(error:Error):void=>{callback({data:null,error:{code:error instanceof MizarMapError?error.code:'SYSTEM_ERROR',message:'Sealed map operation could not complete.'}});});return;}
    if(MizarEncryptedStorageOwner.operations.includes(action)){let result:BridgeResult;try{if(this.disposed)throw new MizarStorageInspectionError('CANCELLED');result={data:this.encryptedStorage.perform(action,json)};}catch(error){result={data:null,error:{code:error instanceof MizarStorageInspectionError?error.code:'STORAGE_ERROR',message:'Encrypted storage operation failed; existing data preserved.'}};}callback(result);return;}
    if (MizarWindowGrey.handles(action)) {
      if (this.disposed) { callback({ data: null, error: { code: 'CANCELLED', message: 'Runtime disposed.' } }); return; }
      try { callback({ data: MizarWindowGrey.invoke(this, action, json) }); }
      catch (error) { callback({ data: null, error: { code: error instanceof MizarWindowGreyError ? error.code : 'SYSTEM_ERROR', message: 'Window grayscale operation failed.' } }); }
      return;
    }
    if (['inspectStorage', 'flushStorage', 'clearStorage', 'trimStorage', 'getStorageBackendInfo'].includes(action)) {
      this.inspectStorage(action, json, callback); return;
    }
    if (MizarNativeTasks.handles(action)) {
      this.tasks.invoke(action, json).then((data: Object | null): void => { callback({ data: data }); }, (error: Error): void => {
        callback({ data: null, error: { code: error instanceof MizarNativeTaskError ? error.code : 'STORAGE_ERROR', message: 'Native task operation failed.' } });
      });
      return;
    }
    if (MizarRequest.handles(action)) {
      this.request.invoke(action, json).then((data: Object | null): void => { callback({ data: data }); }, (error: Error): void => {
        const code = error instanceof MizarRequestError ? error.code : 'NETWORK_ERROR';
        callback({ data: null, error: { code: code, message: error instanceof MizarRequestError ? error.message : 'Request transport failed.' } });
      });
      return;
    }
    this.system.invoke(action, json).then((data: Object | null): void => { callback({ data: data }); }, (error: Error): void => {
      const code = error instanceof MizarSystemError ? error.code : 'SYSTEM_ERROR';
      callback({ data: null, error: { code: code, message: error instanceof MizarSystemError ? error.message : 'System operation failed.' } });
    });
  }
  private inspectStorage(action: string, json: string, callback: Callback): void {
    let result: BridgeResult;
    try {
      if (this.disposed) throw new MizarStorageInspectionError('CANCELLED');
      let parsed: Object;
      try { parsed = JSON.parse(json) as Object; }
      catch (_) { throw new MizarStorageInspectionError('INVALID_ARGUMENT'); }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new MizarStorageInspectionError('INVALID_ARGUMENT');
      const allowed = action === 'inspectStorage' ? ['namespace', 'includeValues'] : ['namespace'];
      if (Object.keys(parsed).some((key: string): boolean => !allowed.includes(key))) throw new MizarStorageInspectionError('INVALID_ARGUMENT');
      const args = parsed as StorageInspectionArgs;
      validateMizarStorageNamespace(args.namespace);
      if (action === 'inspectStorage' && typeof args.includeValues !== 'boolean') throw new MizarStorageInspectionError('INVALID_ARGUMENT');
      if (!this.storage) throw new MizarStorageInspectionError('STORAGE_ERROR');
      const data: BridgeData = action === 'inspectStorage' ? this.storage.inspectSync(args.namespace, args.includeValues as boolean) : action === 'clearStorage' ? this.storage.clearSync(args.namespace) : action === 'trimStorage' || action === 'getStorageBackendInfo' ? this.storage.backendInfoSync(args.namespace, action === 'trimStorage') : null;
      if (action === 'flushStorage') this.storage.flushSync(args.namespace);
      if (this.disposed) throw new MizarStorageInspectionError('CANCELLED');
      result = { data: data };
    } catch (error) {
      result = { data: null, error: { code: error instanceof MizarStorageInspectionError ? error.code : 'STORAGE_ERROR', message: 'Storage inspection operation failed.' } };
    }
    // A callback exception is not a second completion or a storage error.
    callback(result);
  }
  static destroyContext(context: LynxContext): void { MizarRuntime.instances.get(context)?.destroy(); }
  static downloadCreated(context: common.UIAbilityContext): void { if (!MizarRuntime.downloadStates.has(context)) MizarRuntime.downloadStates.set(context, false); }
  static downloadForeground(context: common.UIAbilityContext): void { if (MizarRuntime.downloadStates.has(context)) MizarRuntime.downloadStates.set(context, true); for(const runtime of MizarRuntime.instances.values())if(runtime.abilityContext===context&&!runtime.disposed)runtime.performance.foregrounded(); }
  static downloadBackground(context: common.UIAbilityContext): void { if (MizarRuntime.downloadStates.has(context)) MizarRuntime.downloadStates.set(context, false); for (const runtime of MizarRuntime.instances.values()) if (runtime.abilityContext === context && !runtime.disposed) {runtime.audio.background();try{runtime.physicalSensors.background();}catch(_){}runtime.videoPlayer.background();runtime.system.downloadBackground();runtime.performance.background();} }
  static downloadRetire(context: common.UIAbilityContext): void { MizarRuntime.downloadBackground(context); MizarRuntime.downloadStates.delete(context); }
  static locationBackground(): void { for (const runtime of MizarRuntime.instances.values()) {runtime.wifi.background();runtime.packagedWebView.background();runtime.mapOwner.background();runtime.system.locationBackground();runtime.accessibility.background();} }
  destroy(): void {
    if (this.disposed) return;
    if(MizarRuntime.instances.get(this.owner)===this){MizarViewportSources.unbind(this.owner);MizarPreviewSession.unbindRoute(this.owner);}
    this.disposed = true;
    MizarBundleBridge.unbind(this.owner);
    MizarWindowGrey.dispose(this);
    this.tasks.dispose();
    this.sockets.dispose();
    this.appState.dispose();
    this.appEnter.dispose();
    this.accessibility.dispose();
    this.systemPreferences.dispose();
    this.encryptedStorage.dispose();
    this.encryptedMaintenance.dispose();
    this.secureStorage.dispose();
    this.crypto.dispose();
    this.cryptoTasks.dispose();
    this.appControl.dispose();
    this.windowControls.dispose();
    this.mapOwner.dispose();
    this.wifi.dispose();
    this.wifiJoin.dispose();
    this.packagedWebView.dispose();
    this.memoryWarning.dispose();
    this.imageCache.dispose();
    this.imageSourceCache.dispose();
    this.clipboardHTML.dispose();
    this.screenReaderEvents.dispose();
    this.performance.dispose();
    this.audio.dispose();
    try{this.physicalSensors.dispose();}catch(_){}void this.screenPrivacy.dispose().catch((_error:Error):void=>{});this.videoProcessing.dispose();
    this.videoPlayer.dispose();
    this.localNotifications.dispose();
    this.request.dispose();
    this.system.dispose();
    if (MizarRuntime.instances.get(this.owner) === this) MizarRuntime.instances.delete(this.owner);
  }

  getWindowInfo(callback: Callback): void {
    const hostWindow = AppStorage.get<window.Window>('mizarMainWindow');
    if (!hostWindow) {
      callback({ data: null, error: { code: 'UNSUPPORTED', message: 'Host window is unavailable.' } });
      return;
    }
    let result: BridgeResult;
    try {
      const info = readHarmonyWindow(hostWindow);
      try {
        if (deviceInfo.sdkApiVersion >= 19) {
          const tier = deviceInfo.performanceClass;
          if (typeof tier === 'number') info.lightMotion = tier === deviceInfo.PerformanceClassLevel.CLASS_LEVEL_LOW;
        }
      } catch (_) { /* 旧宿主或设备分级不可读，不影响窗口和无障碍信息。 */ }
      try {
        if (typeof accessibility.isAnimationReduceEnabledSync === 'function') {
          info.reducedMotion = accessibility.isAnimationReduceEnabledSync();
        } else {
          const scale = settings.getValueSync(this.abilityContext, settings.display.ANIMATOR_DURATION_SCALE, '');
          if (scale.trim() !== '' && Number.isFinite(Number(scale)) && Number(scale) >= 0) info.reducedMotion = Number(scale) === 0;
        }
      } catch (_) { /* 保留缺省值，不猜测旧系统或不可读设置。 */ }
      result = { data: info };
    } catch (_) {
      result = { data: null, error: { code: 'UNSUPPORTED', message: 'Window metrics could not be read.' } };
    }
    callback(result);
  }

  getStorage(key: string, callback: Callback): void { this.performStorage(key, null, 0, callback); }
  setStorage(key: string, jsonString: string, callback: Callback): void { this.performStorage(key, jsonString, 1, callback); }
  removeStorage(key: string, callback: Callback): void { this.performStorage(key, null, 2, callback); }

  private performStorage(key: string, value: string | null, mode: number, callback: Callback): void {
    if (typeof key !== 'string' || key.length === 0 || key.length > 512) {
      callback({ data: null, error: { code: 'INVALID_ARGUMENT', message: 'Storage key must contain 1 to 512 characters.' } });
      return;
    }
    if (!this.storage) {
      callback({ data: null, error: { code: 'STORAGE_ERROR', message: 'Application MMKV storage is unavailable.' } });
      return;
    }
    if (mode === 1) {
      try {
        if (value === null) throw new Error('Invalid JSON value');
        if (value.length < 4096 || value.length > 1048576 || !MizarPolicy.storageJson(value)) JSON.parse(value);
      } catch (_) {
        callback({ data: null, error: { code: 'INVALID_ARGUMENT', message: 'Storage value must be valid JSON.' } });
        return;
      }
    }
    let result: BridgeResult;
    try {
      if (mode === 0) {
        const stored = this.storage.hasSync(key) ? this.storage.getSync(key, '') : null;
        if (stored === null) result = { data: null };
        else if (typeof stored === 'string') result = { data: stored as string };
        else result = { data: null, error: { code: 'STORAGE_ERROR', message: 'Stored value is not a JSON string.' } };
      } else {
        if (mode === 1) {
          if (value === null) throw new Error('Invalid JSON value');
          this.storage.putSync(key, value);
        } else { this.storage.deleteSync(key); }
        result = { data: null };
      }
    } catch (_) {
      result = { data: null, error: { code: 'STORAGE_ERROR', message: 'Unable to read or persist application MMKV storage.' } };
    }
    // Deliver outside the try block: a JS callback error is never a second storage completion.
    callback(result);
  }
}
