import type { RequestClient, RequestClientOptions } from './request-client.ts';
import type { TaskQueue, TaskQueueOptions } from './task-queue.ts';
import type { LoginAPI, LoginPort } from './login.ts';
import type { ExitMiniProgramOptions, ExitMiniProgramPort } from './exit-mini-program.ts';
export type { ExitMiniProgramOptions } from './exit-mini-program.ts';
export type { LoginOptions, LoginResult } from './login.ts';
import type { PaymentAPI, PaymentPort, PaymentCapabilities } from './payment.ts';
import type { AuthorizationAPI, AuthorizationPort, AuthorizationCapabilities } from './authorization.ts';
export type { PaymentProvider, PaymentScene, RequestPaymentOptions, PaymentResult, PaymentCapabilities, WeixinPaymentOrder, WeixinAppPaymentOrder } from './payment.ts';
export type { AuthorizeOptions, AuthorizeResult, GetAuthorizeResultOptions, AuthorizeCallbackResult } from './authorization.ts';
import type { EventListener, EventListenOptions, EventUnsubscribe } from './events.ts';
import type { WindowGreyController, WindowGreyPort } from './window-grey.ts';
import type { StorageMirror, StorageMirrorOptions } from './storage-mirror.ts';
import type { EncryptedStorage, EncryptedStorageOptions, EncryptedStoragePort } from './encrypted-storage.ts';
import type { EncryptedStorageMaintenanceAPI, EncryptedStorageMaintenancePort, EncryptedStorageMaintenanceOperation } from './encrypted-storage-maintenance.ts';
export type { EncryptedStorageMaintenanceAPI, EncryptedStorageMaintenanceCapabilities, EncryptedStorageMaintenanceInfo, EncryptedStorageMaintenanceWait, EncryptedStorageMaintenanceInfoOptions, CreateEncryptedStorageBackupOptions, RestoreEncryptedStorageBackupOptions, ReleaseEncryptedStorageBackupOptions, RotateEncryptedStorageKeyOptions, EncryptedStorageBackupInfo, EncryptedStorageBackupReceipt, EncryptedStorageRestoreReceipt, EncryptedStorageReleaseReceipt, EncryptedStorageRotationReceipt, EncryptedStorageMaintenanceSource } from './encrypted-storage-maintenance.ts';
import type { SvgaContext, SvgaFilePort } from './svga.ts';
import type { CameraContextExtensions } from './camera-types.ts';
import type { DetectFacesOptions, FaceDetectionResult } from './face-types.ts';
import type { BundleUpdateAPI, BundleUpdatePort } from './bundle-update.ts';
import type { AppInstallAPI, AppInstallPort } from './app-install.ts';
import type { LunarDateOptions, LunarDateInfo } from './calendar-data.ts';
import type { RegionDataOptions, RegionData } from './regions.ts';
import type { ActionSheetOptions, ActionSheetResult, PromptOptions, PromptResult } from './interaction.ts';
export type { ActionSheetOptions, ActionSheetResult, PromptOptions, PromptResult } from './interaction.ts';
import type { Logger, LoggerOptions } from './logger.ts';
import type { RuntimeDiagnosticsAPI, RuntimeDiagnosticsCapabilities, NavigationDiagnostic, NativeRuntimeDiagnosticsPort } from './runtime-diagnostics.ts';
import type { RuntimeInfoAPI, RuntimeInfoPort } from './runtime-info.ts';
export type { RuntimeInfo, RuntimeEngine, RuntimeWebAssemblyInfo } from './runtime-info.ts';
import type { DocumentShareAPI, DocumentSharePort } from './document-share.ts';
import type { AudioPort, AudioCapabilities, AudioContext, RecorderContext } from './audio.ts';
import type { VideoPlayerPort, VideoPlayerOptions, VideoPlayerContext, VideoCapabilities } from './video-player.ts';
import type { LocalNotificationPort, LocalNotificationOptions, LocalNotificationClick } from './local-notifications.ts';
export type { DocumentFileType, OpenDocumentOptions, OpenDocumentReceipt, ShareOptions, ShareReceipt } from './document-share.ts';
export type { AudioState, AudioCapabilities, AudioSnapshot, AudioEvent, ManagedAudio, AudioContext, RecorderContext } from './audio.ts';
export type { VideoPlayerOptions, VideoPlayerContext, VideoPlayerState, VideoCapabilities, VideoViewSnapshot } from './video-player.ts';
export type { LocalNotificationOptions, LocalNotificationClick } from './local-notifications.ts';
export type { RuntimeErrorEvent, PageNotFoundEvent, RuntimeDiagnosticsCapabilities } from './runtime-diagnostics.ts';
export type { Logger, LoggerOptions, LoggerEntry, LoggerLevel, LoggerValue } from './logger.ts';
import type { DeviceFeedbackAPI } from './device-feedback.ts';
import type { VibrationPatternAPI, VibrationPatternPort } from './vibration-pattern.ts';
export type { VibrationSegment, VibrationPatternOptions, VibrationCapabilities } from './vibration-pattern.ts';
import type { AccessibilityAPI } from './accessibility.ts';
import type { AppControlAPI } from './app-control.ts';
export type { AppControlReceipt } from './app-control.ts';
import type { SecureStorageAPI, SecureStoragePort } from './secure-storage.ts';
import type { CryptoAPI, CryptoPort } from './crypto.ts';
import type { RequestStreamOptions, RequestStreamPort, RequestStreamResult } from './request-stream.ts';
import type { DownloadTask, DownloadTaskPort } from './download-task.ts';
import type { ResumableUploadAPI } from './resumable-upload.ts';
export type { ResumableUploadOptions, ResumableUploadCheckpoint, ResumableUploadState, ResumableUploadResult, ResumableUploadContext, ResumableUploadCapabilities } from './resumable-upload.ts';
export type { DownloadTask, DownloadTaskSnapshot } from './download-task.ts';
import type { DownloadCheckpointAPI, DownloadCheckpointPort } from './download-checkpoint.ts';
import type { BackgroundDownloadAPI, BackgroundDownloadPort } from './background-download.ts';
import type { SystemBackgroundDownloadAPI, SystemBackgroundDownloadPort } from './system-background-download.ts';
import type { ScreenOrientationEventsAPI, ScreenOrientationEventsPort } from './orientation-events.ts';
export type { ScreenOrientationChangeListener, ScreenOrientationEventsAPI } from './orientation-events.ts';
export type { SystemBackgroundDownloadAPI, SystemBackgroundDownloadSource, SystemBackgroundDownloadCapabilities, SystemBackgroundDownloadOptions, SystemBackgroundDownloadReference, SystemBackgroundDownloadReceipt } from './system-background-download.ts';
export type { BackgroundDownloadAPI, BackgroundDownloadCapabilities, BackgroundDownloadOptions, BackgroundDownloadReference, BackgroundDownloadReceipt } from './background-download.ts';
export type { SaveDownloadCheckpointOptions, ReleaseDownloadCheckpointOptions, RestoreDownloadCheckpointOptions, ReadDownloadCheckpointCapabilitiesOptions, DownloadCheckpointCapabilities, DownloadCheckpointReceipt, DownloadCheckpointSource } from './download-checkpoint.ts';
import type { WindowControlAPI, WindowControlPort } from './window-control.ts';
import type { FileConversionAPI, ManagedFileWritePort, TransformManagedFileOptions } from './file-conversion.ts';
import type { FileAccessAPI, FileAccessPort } from './file-access.ts';
import type { AppDirectoriesAPI, AppDirectoriesPort } from './app-directories.ts';
import type { ClipboardImagesAPI, ClipboardImagesPort } from './clipboard-images.ts';
import type { ClipboardHTMLAPI, ClipboardHTMLPort } from './clipboard-html.ts';
export type { ClipboardHTMLAPI, GetClipboardHTMLOptions, SetClipboardHTMLOptions, ClipboardHTMLRead, ClipboardHTMLWritten } from './clipboard-html.ts';
import type { KeyboardEventsAPI, KeyboardEventsPort } from './keyboard-events.ts';
import type { ViewportCaptureAPI, ViewportCapturePort } from './viewport-capture.ts';
import type { AppLauncherAPI, AppLauncherPort } from './app-launcher.ts';
import type { MediaCollectionAPI, MediaCollectionPort } from './media-collection.ts';
import type { ManagedFileCacheAPI, ManagedFileCachePort } from './managed-file-cache.ts';
import type { ImageCacheAPI, ImageCachePort } from './image-cache.ts';
import type { ScreenReaderEventsAPI, ScreenReaderEventsPort } from './screen-reader-events.ts';
export type { ImageCacheAPI, ImageCacheSource, ImageCacheTarget, ImageCacheCapabilities, ImageCacheStats, ImageCacheInfo, ClearImageCacheOptions, ClearImageCacheReceipt } from './image-cache.ts';
export type { ScreenReaderChangeListener } from './screen-reader-events.ts';
import type { FontFaceAPI, FontFacePort } from './font-face.ts';
import type { WifiAPI, WifiPort } from './wifi.ts';
import type { WifiJoinAPI, WifiJoinPort } from './wifi-join.ts';
import type { WifiLocalAPI, WifiLocalPort } from './wifi-local.ts';
export type { WifiLocalOptions, WifiLocalCapabilities, WifiLocalState, WifiLocalCloseReceipt, WifiLocalConnection, WifiLocalStateName } from './wifi-local.ts';
export type { WifiJoinMode, WifiJoinSource, WifiJoinSecurity, WifiJoinOptions, WifiJoinCapabilities, WifiJoinReceipt } from './wifi-join.ts';
import type { ImagePixelsAPI, ImagePixelsPort } from './image-pixels.ts';
export type { ImagePixelSource, ImagePixelRect, ReadImagePixelsOptions, WriteImagePixelsOptions, ImagePixelData, ImagePixelCapabilities } from './image-pixels.ts';
export type { WifiSource, WifiSecurity, WifiRecord, WifiFeature, WifiCapabilities, ConnectedWifi, WifiList, WifiListOptions, VerifyWifiConnectionOptions, WifiConnectionVerificationStatus, WifiConnectionVerificationReceipt } from './wifi.ts';
import type { CanvasContext, CanvasContextOptions } from './canvas-context.ts';
import type { TextMeasurementPort, MeasureTextOptions, MeasureTextMetrics } from './text-measurement.ts';
export type { MeasureTextOptions, CanvasMeasureTextOptions, MeasureTextMetrics, MeasureTextSource } from './text-measurement.ts';
import type { ImageEditorContext, ImageEditorContextOptions } from './image-editor-context.ts';
import type { CompositionAffine, CompositionStrokeStyle, TextCompositionLayer, PathCommandCompositionLayer } from './image-composition-features.ts';
import type { ImageCompositionCapabilities, ImageCompositionFeaturePort } from './image-composition-features.ts';
import type { MemoryWarningPort, MemoryWarning, MemoryWarningCapabilities, MemoryWarningUnsubscribe } from './memory-warning.ts';
import type { PerformancePort, PerformanceContext, PerformanceContextOptions } from './performance-context.ts';
import type { ARPort, ARCapabilities, ARContext, ARContextOptions } from './ar-context.ts';
import type { UploadSnapshotPort } from './upload-snapshot.ts';
export type { ARCapabilities, ARContext, ARContextOptions, ARFrameSnapshot, ARPlane, ARRaycastResult } from './ar-context.ts';
export type { PerformanceSnapshotSource, PerformanceFrameSource, PerformanceCapabilities, PerformanceSnapshot, PerformanceFrameSample, PerformanceContextOptions, PerformanceFrameOptions, PerformanceContextState, PerformanceContext, PerformanceCpuUsageOptions, PerformanceCpuUsageSample, PerformanceCpuMeasurementLease } from './performance-context.ts';
export type { MemoryWarning, MemoryWarningCapabilities, MemoryWarningLevel, MemoryWarningSource, MemoryWarningUnsubscribe } from './memory-warning.ts';
export type { CompositionAffine, CompositionStrokeStyle, CompositionPathCommand, TextCompositionLayer, PathCommandCompositionLayer, ImageCompositionCapabilities } from './image-composition-features.ts';
export type { ImageEditorContext, ImageEditorContextOptions, ImageEditorCropOptions, ImageEditorComposeOptions, ImageEditorRotateOptions, ImageEditorFlipOptions, ImageEditorExportOptions, ImageEditorFilterOptions, ImageEditorState, ImageEditorCapabilities } from './image-editor-context.ts';
import type { MapContext, MapContextOptions, MapContextPort } from './map-context.ts';
import type { WebViewContext, WebViewContextOptions, WebViewConfiguration, WebViewContextPort } from './webview-context.ts';
import type { EditorContext, EditorContextOptions } from './editor-context.ts';
import type { EditorAssetPort, ReleaseEditorImagesOptions } from './editor-asset-port.ts';
export type { ReleaseEditorImagesOptions } from './editor-asset-port.ts';
export type { EditorAttributes, EditorImageEmbedding, EditorImageAsset, EditorDeltaOperation, EditorContentInput, EditorSelection, EditorContents, EditorContextOptions, EditorFormatOptions, EditorInsertLinkOptions, EditorInsertImageOptions, EditorChange, EditorCapabilities, EditorContext } from './editor-context.ts';
export type { WebViewData, WebViewMessage, WebViewContext, WebViewContextOptions, WebViewContextCapabilities, WebViewMessageReceipt, WebViewMessageAck, WebViewTargetDefinition, WebViewConfiguration } from './webview-context.ts';
export type { WebViewReloadOptions, WebViewReloadReceipt } from './webview-context.ts';
import type { PluginContract, NativeModuleCatalog } from '../plugin-contract.mjs';
export type { PluginContract, NativeModuleCatalog, PluginPermissionName } from '../plugin-contract.mjs';
export type { MapContext, MapContextOptions, MapContextCapabilities, MapContextEvent, MapView, MapCenter, MapRegion, MapScale, MapPoint, MapFitBoundsOptions, MapMarker, MapPolyline, MapPolygon, MapOverlays } from './map-context.ts';
export type { CanvasContext, CanvasContextOptions, CanvasContextCapabilities, CanvasReadPixelsOptions, CanvasWritePixelsOptions } from './canvas-context.ts';
export type { FontFaceOptions, FontFaceReceipt, FontFaceCapabilities, FontFaceSource } from './font-face.ts';
export type { ManagedFileCacheInfo, ManagedFileCacheClearResult } from './managed-file-cache.ts';
export type { SaveVideoToPhotosAlbumOptions } from './media-collection.ts';
export type { AppLauncherTarget, AppLauncherSource, AppLauncherCapabilities, AppOpenAvailability } from './app-launcher.ts';
export type { ViewportCapture, ViewportCaptureSource } from './viewport-capture.ts';
export type { ClipboardContentType, ClipboardSource } from './clipboard-images.ts';
export type { AppDirectories, ResolveFilePathOptions, ResolvedFilePath } from './app-directories.ts';
import type { NavigationResourcesAPI, NavigationResourcesPort } from './navigation-resources.ts';
import type { PageTransitionAPI, PageTransitionPort, PageTransitionCapabilities } from './page-transition.ts';
export type { PageTransitionOptions, PageTransitionResult, PageTransitionCapabilities } from './page-transition.ts';
export type { PreloadedPage, PageCacheInfo, PageCacheClearResult } from './navigation-resources.ts';
export type { FileAccessGrant, FileAccessSource } from './file-access.ts';
export type { SaveManagedFileOptions, TransformManagedFileOptions } from './file-conversion.ts';
export type { WindowController, WindowControlCapabilities, WindowControlReceipt, WindowRestoreReceipt, WindowControlSource, SystemBarsOptions, SystemBarOptions, SystemBarStyle, SystemBarsState, ScreenOrientation, ScreenOrientationState } from './window-control.ts';
export type { RequestStreamOptions, RequestStreamHeaders, RequestStreamChunk, RequestStreamResult } from './request-stream.ts';
export type { CryptoCapabilities, DigestAlgorithm, DigestOptions, ExpandedDigestOptions, HmacOptions, CryptoTaskCapabilities, CryptoTaskSource } from './crypto.ts';
export type { AccessibilityInfo } from './accessibility.ts';
import type { ConnectSocketOptions, SocketTask, SocketPort, SocketCapabilities } from './socket.ts';
import type { AppStateAPI, AppStatePort } from './app-state.ts';
import type { AppEnterAPI, AppEnterPort } from './app-enter.ts';
import type { AppLinkAPI } from './app-links.ts';
import type { PhysicalSensorAPI, PhysicalSensorPort } from './physical-sensors.ts';
import type { ScreenPrivacyAPI, ScreenPrivacyPort } from './screen-privacy.ts';
import type { BinaryRequestAPI, BinaryRequestPort } from './binary-request.ts';
import type { RequestCookieAPI, RequestCookiePort } from './request-cookies.ts';
import type { createVideoProcessingAPI, VideoProcessingPort } from './video-processing.ts';
import type { AudioRoutingAPI, AudioRoutingPort } from './audio-routing.ts';
export type * from './audio-routing.ts';
export type * from './app-links.ts';
export type * from './physical-sensors.ts';
export type * from './screen-privacy.ts';
export type * from './binary-request.ts';
export type * from './request-cookies.ts';
export type * from './video-processing.ts';
export type { AppEnterSnapshot } from './app-enter.ts';
import type { SystemPreferencesAPI, SystemPreferencesPort } from './system-preferences.ts';
import type { CodecAPI } from './codecs.ts';
import type { UiGeometryAPI } from './ui-geometry.ts';
import type { NavigationBarAPI } from './navigation-bar.ts';
import type { TabHostAPI, TabHostNavigationPort, TabBarConfig } from './tab-host.ts';
import type { ScrollContext, ScrollContextOptions } from './scroll-context.ts';
import type { GestureEvent, ObserveGestureOptions } from './gesture.ts';
import type { MotionContext, MotionContextOptions } from './motion.ts';
import type { InputContext, InputContextOptions } from './input-focus.ts';
import type { ApiInterceptorAPI } from './api-interceptors.ts';
import type { EventChannelNavigationPort, EventChannel, OpenPageOptions, OpenPageResult, GetOpenerEventChannelOptions } from './event-channel.ts';
export type { ApiInterceptor, ApiInvocationMetadata, ApiOutcomeMetadata } from './api-interceptors.ts';
export type { EventChannel, OpenPageOptions, OpenPageResult, GetOpenerEventChannelOptions } from './event-channel.ts';
export type { MeasureNodeOptions, ObserveNodeOptions, NodeMeasurement, NodeIntersection, MediaQueryOptions, MediaQuerySnapshot, NodeRect } from './ui-geometry.ts';
export type { NavigationOwnerOptions, NavigationBarTitleOptions, NavigationBarColorOptions, PageBackgroundOptions } from './navigation-bar.ts';
export type { TabHostItem, TabBarState, TabBarConfig, TabHostOptions, SwitchTabOptions, TabBarBadgeOptions, TabBarItemOptions, TabBarStyleOptions, TabBarTargetOptions } from './tab-host.ts';
export type { ScrollContext, ScrollContextOptions, ScrollPosition, ScrollToOptions, ScrollReceipt, ScrollObserveOptions } from './scroll-context.ts';
export type { GestureEvent, ObserveGestureOptions } from './gesture.ts';
export type { MotionContext, MotionContextOptions, MotionKeyframe, MotionProperty, MotionCapabilities, MotionOptions, MotionReceipt, MotionCancelReceipt } from './motion.ts';
export type { InputContext, InputContextOptions, InputFocusReceipt, InputSelectionRange, InputSelectionReceipt } from './input-focus.ts';
export type { XmlDocument, XmlNode, XmlElement, XmlText, XmlCData, XmlComment, XmlProcessingInstruction, XmlDeclaration } from './xml.ts';
export type { SystemPreferencesSnapshot } from './system-preferences.ts';
export type { AppStateSnapshot } from './app-state.ts';
export type { ConnectSocketOptions, SocketTask, SocketOpenInfo, SocketCloseInfo, SocketMessage, SocketCapabilities, SocketWire, SocketTransport, SocketEvent } from './socket.ts';
export type { HapticType, NotificationFeedbackType, VibrateOptions, HapticCapabilities, ScreenBrightnessInfo } from './device-feedback.ts';
export type { UiHaptic } from './ui-haptics.ts';
export type { LunarDateOptions, LunarDateInfo } from './calendar-data.ts';
export type { RegionOption, RegionDataOptions, RegionData } from './regions.ts';
export type { AppInstallCapabilities, AppPackageOptions, AppPackageInfo, AppInstallResult } from './app-install.ts';
import type { MapWire, MapSelection, MapLocationOptions, MapProviderOptions, MapCapabilities, MapNavigationOptions, MapNavigationWire, MapNavigationResult } from './map.ts';
export type { MapCoordinateSystem, MapSelection, MapLocationOptions, MapProviderOptions, MapCapabilities, MapNavigationOptions, MapNavigationWire, MapNavigationResult } from './map.ts';
export type { BundleUpdateState, BundleResumeSnapshot, BundleResumeEntry } from './bundle-update.ts';
export type * from './camera-types.ts';
export type { NetworkPolicy, NetworkSnapshot } from './network-policy.ts';
export type { PlaybackQualityMode, PlaybackSources, PlaybackSelection } from './playback-policy.ts';
export type * from './face-types.ts';
export type { WindowGreyController, WindowGreyState } from './window-grey.ts';
export type { StorageMirror, StorageMirrorOptions } from './storage-mirror.ts';
export type { EncryptedStorage, EncryptedStorageOptions } from './encrypted-storage.ts';
export type { SvgaContext, SvgaInfo, SvgaLoadOptions, SvgaSnapshot } from './svga.ts';

export type MizarTarget = 'web' | 'lynx' | 'taro' | 'unknown';
export type MizarErrorCode =
  | 'NOT_INITIALIZED' | 'UNSUPPORTED' | 'INVALID_ARGUMENT' | 'NETWORK_ERROR'
  | 'TIMEOUT' | 'CANCELLED' | 'STORAGE_ERROR' | 'NAVIGATION_ERROR' | 'PLUGIN_ERROR'
  | 'SYSTEM_ERROR' | 'PERMISSION_DENIED' | 'MEDIA_ERROR' | 'RESOURCE_EXHAUSTED';

export interface RequestOptions {
  url: string;
  /** Required to opt into any native read-only redirect/fallback replay. GET may also write. */
  effect?: 'read' | 'write';
  method?: string;
  data?: unknown;
  headers?: Record<string, string>;
  timeout?: number;
  signal?: AbortSignal;
  responseType?: 'json' | 'text';
  /** Opt into the configured, runtime-private App jar. H5/WeChat cannot manage it. */
  cookies?: 'include' | 'omit';
}
export interface RequestResponse<T = unknown> {
  data: T;
  statusCode: number;
  headers: Record<string, string>;
  /** Native observation, not an HTTP/3 guarantee. Absent on browser/mini-program transports. */
  transport?: {
    backend: 'cronet' | 'urlsession' | 'harmony-http'; protocol: string | null;
    /** 原生实际采用的保守策略、显式切换及可用的建连计时；不推断 SDK 内部竞速。 */
    conservative?: true; fallbackUsed?: true; connectMs?: number;
    /** 非缓存的原生传输耗时；使用 createRequestClient 重试时含等待时间。 */
    elapsedMs?: number; attempts?: number;
  };
}
export interface SafeAreaInsets { top: number; right: number; bottom: number; left: number }
/** Physical obstruction in logical window coordinates; right/bottom are absolute edges. */
export interface WindowOcclusionRect { left: number; top: number; right: number; bottom: number }
/** An unobscured horizontal controls row measured by the host. Distances are from window edges. */
export interface WindowTopBarRegion { left: number; top: number; right: number; extent: number }
export interface WindowInfo {
  windowWidth: number;
  windowHeight: number;
  /** null means the host did not provide reliable safe-area information. */
  safeAreaInsets: SafeAreaInsets | null;
  /** Complete host observation, when available. An empty list does not invalidate system edge insets. */
  safeAreaOcclusions?: WindowOcclusionRect[];
  /** Opt-in row-level placement; not a replacement for the page's ordinary safe-area insets. */
  topBarRegion?: WindowTopBarRegion;
  /** 物理右侧栏的可用区域（相对当前窗口边缘的逻辑像素）。缺失不是零：不能仅由刘海宽度推断。 */
  trailingBarRegion?: { top: number; bottom: number; right: number; extent?: number };
  /** Current window's observed hinge status, omitted when unavailable or unknown. */
  foldPosture?: 'closed' | 'partiallyOpen' | 'fullyOpen';
  pixelRatio?: number;
  /** 原生宿主读到的系统减少动画偏好。旧宿主或不可读取时省略。 */
  reducedMotion?: boolean;
  /** 宿主的低性能或省电提示；保留方向反馈，减少非必要合成。 */
  lightMotion?: boolean;
}
export interface DeviceInfo { brand: string | null; model: string | null; platform: string | null; systemVersion: string | null }
export interface SystemInfo extends DeviceInfo, WindowInfo {
  language: string | null;
  /** Only true when this native host registers the decorative mizar-material element. */
  supportsMaterialBackdrop?: boolean;
  /** True when a light capsule suitable for dark navigation glyphs is registered too. */
  supportsLightMaterialBackdrop?: boolean;
  /** 鸿蒙区分普通控件和直播采集之上的材质预算；未声明时直播使用轻量静态玻璃。 */
  supportsLiveMaterialBackdrop?: boolean;
}
export interface KeyboardInfo { height: number; duration: number; viewportResized: boolean }
/** Handoff only: not proof that a page loaded, call connected or email was sent. */
export interface SystemOpenResult { opened: true }
export interface OpenURLOptions {
  /** Absolute HTTP(S) or custom App Scheme URL, handed to the system unchanged. */
  url: string;
  /** Optional per-call restriction; protocol names without colons, case-insensitive. Empty denies all. */
  allowedSchemes?: readonly string[];
}
export type { OpenMiniProgramOptions } from './open-mini-program.ts';
export interface MakePhoneCallOptions { phoneNumber: string }
export interface ComposeEmailOptions { to: string[]; subject?: string; body?: string }
/** Opens a system SMS editor. Never automatically sends and never confirms delivery. */
export interface ComposeSMSOptions { to: string[]; body?: string }
/** Exact setting category, not a promise that every OS exposes every section. */
export type SystemSettingsSection = 'app' | 'wifi' | 'wireless' | 'location' | 'security'
  | 'lock-password' | 'bluetooth' | 'data-roaming' | 'date' | 'display' | 'notifications'
  | 'sound' | 'storage' | 'battery-optimization' | 'nfc' | 'device' | 'vpn'
  | 'accessibility' | 'development' | 'hotspot';
export interface OpenSystemSettingsOptions { section: SystemSettingsSection }
export interface OpenSystemSettingsResult extends SystemOpenResult { section: SystemSettingsSection }
export interface BatteryInfo { level: number | null; isCharging: boolean | null }
/** Holds only this runtime's lease; false/dispose must not release other owners. */
export interface KeepScreenOnOptions { keepScreenOn: boolean }
export interface AppBaseInfo { appId: string; environment: string; target: MizarTarget; device: DeviceInfo }
/** Installed host identity, not the configurable framework/storage appId. */
export interface HostAppInfo {
  platform: 'android' | 'ios' | 'harmony' | 'web' | 'mp-weixin' | 'mp-alipay';
  appId: string | null; appName: string | null; appVersion: string | null; appVersionCode: string | null;
}
export interface CheckAppUpdateOptions { url: string; currentVersion?: string; timeout?: number; signal?: AbortSignal }
export interface AppUpdateResult {
  updateAvailable: boolean; currentVersion: string; version: string; url: string;
  description: string; mandatory: boolean;
}
export interface AppUpdateCapabilities { check: boolean; external: boolean; nativeInstall: boolean; bundleActivation: boolean }
export interface AppAuthorizeSetting { permissions: Record<PermissionName, PermissionResult> }
export interface NetworkInfo {
  networkType: 'wifi' | 'cellular' | 'ethernet' | 'none' | 'unknown';
  isConnected: boolean | null;
  /** Optional positive hints only. Absence is not proof of a fast or unmetered connection. */
  saveData?: boolean;
  slowConnection?: boolean;
}
/** Initial connection snapshot followed by changes; not service reachability. */
export type NetworkStatusListener = (info: NetworkInfo) => void;
/** Idempotent, synchronous listener removal; underlying host teardown may be asynchronous. */
export type NetworkStatusUnsubscribe = () => void;
export interface LocationInfo {
  latitude: number; longitude: number; accuracy: number;
  altitude: number | null; altitudeAccuracy: number | null; heading: number | null; speed: number | null;
  /** Actual measurement time in epoch milliseconds, or null when the platform does not supply it. */
  timestamp: number | null;
  coordinateSystem: 'wgs84';
}
export interface LocationOptions { accuracy?: 'balanced' | 'high'; timeout?: number; signal?: AbortSignal }
export type LocationListener = (location: LocationInfo) => void;
export interface LocationWatchOptions extends LocationOptions { onError?: (error: import('./errors.ts').MizarError) => void }
export type LocationUnsubscribe = () => void;
export type PermissionName = 'camera' | 'microphone' | 'photos' | 'location' | 'notifications' | 'videos' | 'photos-add-only'
  | 'location-when-in-use' | 'contacts' | 'calendar' | 'calendar-write-only' | 'calendar-full-access' | 'reminders' | 'speech'
  | 'app-tracking-transparency' | 'bluetooth' | 'bluetooth-scan' | 'bluetooth-connect' | 'bluetooth-advertise';
export interface PermissionCapability { check: boolean; request: boolean }
export interface PermissionCapabilities { permissions: Record<PermissionName, PermissionCapability> }
export interface PermissionOptions { name: PermissionName }
export type PermissionRequestPhase = 'request' | 'confirm' | 'complete';
export interface PermissionRequestEvent { phase: PermissionRequestPhase; permissions: string[] }
/** Raw Android permission names, not an authorization result. */
export type PermissionRequestCallback = (permissions: string[]) => void;
export interface RequestPermissionListener {
  onRequest(callback: PermissionRequestCallback): void;
  onConfirm(callback: PermissionRequestCallback): void;
  onComplete(callback: PermissionRequestCallback): void;
  /** Stops callbacks immediately; await the real host unsubscribe acknowledgement. */
  stop(): Promise<void>;
}
export interface PermissionResult {
  name: PermissionName;
  status: 'granted' | 'denied' | 'prompt' | 'limited' | 'restricted' | 'unsupported';
  /** Mini-program authorization is not the host application's OS permission. */
  scope: 'system' | 'mini-program' | 'browser';
  /** When known, can requesting this permission present the system authorization dialog now? */
  canRequest?: boolean;
}
export interface CaptureOptions { timeout?: number; signal?: AbortSignal }
export interface ChooseMediaOptions extends CaptureOptions {
  /** 单选时要求读取原图信息或验证视频时长；视频需显式传 maxVideoBytes。 */
  requireMetadata?: boolean;
  /** 单次单视频选择/录制的显式字节预算，最多 100 MiB。 */
  maxVideoBytes?: number;
  count?: number; mediaType?: ('image' | 'video')[]; sourceType?: ('album' | 'camera')[];
  /** Image-only, count=1. Final width in pixels; height follows the selected shape. Never enlarges a smaller region. */
  width?: number;
  /** Opens the framework's crop page after selection and resolves only after confirmation. Omit to skip cropping. */
  crop?: {
    /** 宽高比，默认为 1（正方形）。 */ aspectRatio?: number;
    /** 指定裁剪输出，省略时沿用输入图片格式。 */ format?: 'jpeg' | 'png';
  };
  /** Camera video recording limit in seconds, integer 3..60; default 10. Not picker/permission timeout. */
  maxDuration?: number;
}
/** Declared branches, not a hardware/authorization probe. */
export interface CaptureCapabilities { photo: boolean; video: boolean; scan: boolean; embeddedPreview: boolean }
export type CameraState = 'idle' | 'starting' | 'previewing' | 'capturing' | 'recording' | 'stopping' | 'error';
export interface CameraContextOptions { cameraId: string }
export interface CameraStartOptions extends CaptureOptions { devicePosition?: 'back' | 'front' }
/** A context belongs to the mounted MzCamera and runtime that created it. */
export interface CameraContext extends CameraContextExtensions {
  start(options?: CameraStartOptions): Promise<void>;
  stop(): Promise<void>;
  takePhoto(options?: CaptureOptions): Promise<ManagedImage>;
  getState(): CameraState;
}
/** Adapter-private transport. Never used directly in business pages. */
export interface CameraViewPort {
  invoke?(action: string, payload: Record<string, unknown>): Promise<unknown>;
  start(options: { viewId: string; sessionId: string; devicePosition: 'back' | 'front'; timeout: number }): Promise<unknown>;
  stop(options: { viewId: string; sessionId: string }): Promise<unknown>;
  takePhoto(options: { viewId: string; sessionId: string; requestId: string; timeout: number }): Promise<unknown>;
  dispose?(): void;
}
export interface ChooseFileOptions extends CaptureOptions {
  /** Maximum 1..9 selections; default 1. */
  count?: number;
  /** 1..20 dot-free lowercase ASCII suffixes, each 1..16 characters. Not MIME verification. */
  extensions?: string[];
  /** Per-file byte limit, 1..50 MiB; default 50 MiB. Empty files are allowed. */
  maxBytes?: number;
}
export type ScanType = 'qrCode' | 'barCode';
export interface ScanCodeOptions extends CaptureOptions { scanType?: ScanType[]; /** Defaults to false. Explicit true hides the album entry; decoding formats remain platform-specific. */ onlyFromCamera?: boolean }
/** Text only: a result never executes a QR action, navigates or uploads an image. */
export interface ScanCodeResult { result: string; scanType: ScanType; format: string }
/** A runtime-owned temporary resource. path is display-only, never an upload authority. */
export interface ManagedFile { id: string; path: string; size: number; name?: string; mimeType?: string }
export interface ManagedMedia extends ManagedFile {
  type: 'image' | 'video';
  /** Optional actual media metadata, never filled from requested recording settings. Duration is seconds. */
  duration?: number; width?: number; height?: number;
  /** Actual backend track metadata; absent/null means unknown, not a requested setting. */
  hasAudio?: boolean | null;
}
export interface ImageInfoOptions extends CaptureOptions { fileId: string }
export interface ScanImageOptions extends ImageInfoOptions { scanType?: ScanType[] }
/** Explicit system album save; cancellation after submission cannot undo an OS write. */
export interface SaveImageToPhotosAlbumOptions extends ImageInfoOptions {}
export interface SaveImageToPhotosAlbumResult { saved: true }
export interface CompositionPoint { x: number; y: number }
export type ImageCompositionLayer =
  | { type: 'qrMatrix'; cells: string; modules: number; x: number; y: number; size: number; transform?: never; opacity?: never }
  | { type: 'rect'; x: number; y: number; width: number; height: number; color: string; transform?: CompositionAffine; opacity?: number }
  | { type: 'image'; fileId: string; x: number; y: number; width: number; height: number; fit?: 'contain' | 'cover' | 'stretch'; transform?: CompositionAffine; opacity?: number }
  | { type: 'path'; points: readonly CompositionPoint[]; color: string; lineWidth: number; transform?: CompositionAffine; opacity?: number; strokeStyle?: CompositionStrokeStyle }
  | TextCompositionLayer | PathCommandCompositionLayer;
export interface ComposeImageOptions extends CaptureOptions {
  width: number; height: number; layers: readonly ImageCompositionLayer[];
  background?: string; format?: 'png' | 'jpeg'; quality?: number;
}
export interface ImageSignatureStroke { points: CompositionPoint[]; color?: string; lineWidth?: number }
/** Rasterizes supplied strokes only; does not authenticate an electronic signature. */
export interface RenderSignatureOptions extends CaptureOptions {
  width: number; height: number; strokes: ImageSignatureStroke[]; background?: string;
}
/** width/height describe the EXIF-normalized image; encoded dimensions precede orientation. */
export interface ImageInfo { width: number; height: number; encodedWidth: number; encodedHeight: number; orientation: number; mimeType: 'image/jpeg' | 'image/png'; size: number }
export interface CompressImageOptions extends ImageInfoOptions { maxWidth?: number; maxHeight?: number; quality?: number; format?: 'jpeg' | 'png' }
/** Integer pixels in the EXIF-normalized original, top-left origin. No implicit clipping. */
export interface CropImageOptions extends CompressImageOptions { rect: { x: number; y: number; width: number; height: number } }
export interface ManagedImage extends ManagedMedia { type: 'image'; width: number; height: number; mimeType: 'image/jpeg' | 'image/png' }
/** Observed transport bytes; upload counts may include multipart framing. 100 is not HTTP success. */
export interface TransferProgress { loaded: number; total: number | null; progress: number | null }
export interface TransferOptions {
  url: string; headers?: Record<string, string>; timeout?: number; signal?: AbortSignal;
  onProgress?: (progress: TransferProgress) => void;
  /** Explicit local fixtures only; also requires explicitly configured development environment. */
  allowInsecureLocalhost?: boolean;
}
export interface DownloadFileOptions extends TransferOptions {
  /** 最大字节数；省略或 0 不设大小上限。正值须为安全整数；仍受平台存储/内存约束。 */
  maxBytes?: number;
}
export interface UploadFileOptions extends TransferOptions {
  /** 仅适用于一个受管视频分片；普通上传仍限制 50 MiB。 */
  maxVideoBytes?: number;
  fileId: string; name?: string; formData?: Record<string, string>;
  /** 默认使用平台标准编码；仅支持该能力的 Android 基座可选择经典 uni-app 报文。 */
  multipartFormat?: 'uni-app-android';
  /** 兼容报文中单张受管 JPEG 的表单文件名，不是磁盘路径，不改变文件类型。 */
  multipartFileName?: string;
  /** Additional owned files in the same multipart request. Repeated names are intentional. */
  additionalFiles?: readonly {fileId:string;name:string}[];
}
export interface DownloadFileResult { statusCode: number; headers: Record<string, string>; file: ManagedFile }
export interface UploadFileResult { statusCode: number; headers: Record<string, string>; data: string }
export interface ReleaseFilesOptions { ids: string[] }
export interface ChooseMediaResult { files: ManagedMedia[] }
export interface ChooseFileResult { files: ManagedFile[]; source: 'system' | 'message' }
export interface PreviewImageOptions { urls: string[]; current?: number }
export interface ReleaseMediaOptions { ids: string[] }
export type SandboxEncoding = 'utf8' | 'base64';
export interface SandboxPathOptions { path: string }
export interface WriteFileOptions extends SandboxPathOptions { data: string; encoding?: SandboxEncoding }
export interface ReadFileOptions extends SandboxPathOptions { encoding?: SandboxEncoding }
export interface SandboxFileInfo { path: string; size: number; lastModified: number }
export interface SandboxReadFileResult extends SandboxFileInfo { data: string; encoding: SandboxEncoding }
export interface SandboxFileExistsResult { exists: boolean; type: 'file' | 'directory' | null }
/** Logical file paths only. overwrite defaults to false; rename is not globally atomic on every backend. */
export interface SandboxFileCopyOptions { sourcePath: string; destinationPath: string; overwrite?: boolean }
export interface SandboxAPI {
  writeFile(options: WriteFileOptions): Promise<SandboxFileInfo>;
  appendFile(options: WriteFileOptions): Promise<SandboxFileInfo>;
  readFile(options: ReadFileOptions): Promise<SandboxReadFileResult>;
  getFileInfo(options: SandboxPathOptions): Promise<SandboxFileInfo>;
  listFiles(): Promise<{ files: SandboxFileInfo[] }>;
  removeFile(options: SandboxPathOptions): Promise<{ removed: boolean }>;
  createDirectory(options: SandboxPathOptions): Promise<{ path: string; created: boolean }>;
  listDirectory(options?: { path?: string }): Promise<{ entries: SandboxDirectoryEntry[] }>;
  removeDirectory(options: SandboxPathOptions): Promise<{ removed: boolean }>;
  fileExists(options: SandboxPathOptions): Promise<SandboxFileExistsResult>;
  copyFile(options: SandboxFileCopyOptions): Promise<SandboxFileInfo>;
  renameFile(options: SandboxFileCopyOptions): Promise<SandboxFileInfo>;
}
export interface SandboxDirectoryEntry { path: string; kind: 'file' | 'directory'; size: number | null; lastModified: number | null; explicit: boolean }
export type SandboxOperation = keyof SandboxAPI;
/** Adapter-only wire; namespace is injected by core, never supplied by pages. */
export interface SandboxAdapterAPI {
  writeFile(options: { namespace: string; path: string; data: string; encoding: 'base64' }): Promise<SandboxFileInfo>;
  appendFile(options: { namespace: string; path: string; data: string; encoding: 'base64' }): Promise<SandboxFileInfo>;
  readFile(options: { namespace: string; path: string; encoding: 'base64' }): Promise<SandboxReadFileResult>;
  getFileInfo(options: { namespace: string; path: string }): Promise<SandboxFileInfo>;
  listFiles(options: { namespace: string }): Promise<{ files: SandboxFileInfo[] }>;
  removeFile(options: { namespace: string; path: string }): Promise<{ removed: boolean }>;
  createDirectory(options: { namespace: string; path: string }): Promise<{ path: string; created: boolean }>;
  listDirectory(options: { namespace: string; path?: string }): Promise<{ entries: SandboxDirectoryEntry[] }>;
  removeDirectory(options: { namespace: string; path: string }): Promise<{ removed: boolean }>;
  fileExists(options: { namespace: string; path: string }): Promise<SandboxFileExistsResult>;
  copyFile(options: { namespace: string; sourcePath: string; destinationPath: string; overwrite: boolean }): Promise<SandboxFileInfo>;
  renameFile(options: { namespace: string; sourcePath: string; destinationPath: string; overwrite: boolean }): Promise<SandboxFileInfo>;
}
export type DatabaseValue = null | string | number | { type: 'blob'; data: string };
export interface DatabaseStatement { kind: 'exec' | 'query'; sql: string; parameters?: DatabaseValue[] }
export interface DatabaseOptions {
  database: string;
  statements: DatabaseStatement[];
  readOnly?: boolean;
  timeout?: number;
  signal?: AbortSignal;
}
export interface DatabaseStatementResult {
  columns: string[]; rows: DatabaseValue[][]; rowsAffected: number; lastInsertRowId: string | null;
}
export interface DatabaseResult { results: DatabaseStatementResult[] }
export interface DatabaseVersionOptions { database: string; timeout?: number; signal?: AbortSignal }
export interface DatabaseMigrationOptions extends DatabaseVersionOptions { fromVersion: number; toVersion: number; statements: DatabaseStatement[] }
export interface DatabaseMigrationResult extends DatabaseResult { fromVersion: number; toVersion: number }
export type NativeTaskBackend = 'android-threadpool' | 'ios-gcd' | 'harmony-worker';
export interface NativeTaskOptions { type: 'sha256'; data: string; encoding?: 'utf8' | 'base64'; timeout?: number; signal?: AbortSignal }
export interface NativeTaskResult { type: 'sha256'; hash: string; size: number; backend: NativeTaskBackend }
export interface NativeTaskStats { pending: number; running: number; succeeded: number; failed: number; cancelled: number; disposed: boolean; backend: NativeTaskBackend }
export interface NativeTaskAPI {
  executeDatabase(options: DatabaseOptions): Promise<DatabaseResult>;
  getDatabaseVersion(options: DatabaseVersionOptions): Promise<{ version: number }>;
  migrateDatabase(options: DatabaseMigrationOptions): Promise<DatabaseMigrationResult>;
  runNativeTask(options: NativeTaskOptions): Promise<NativeTaskResult>;
  getNativeTaskStats(): Promise<NativeTaskStats>;
}
export interface NativeTaskAdapterAPI {
  executeDatabase(options: { namespace: string; database: string; readOnly: boolean; statements: DatabaseStatement[]; timeout: number; signal?: AbortSignal }): Promise<DatabaseResult>;
  getDatabaseVersion(options: { namespace: string; database: string; readOnly: true; statements: []; timeout: number; signal?: AbortSignal }): Promise<{ version: number }>;
  migrateDatabase(options: { namespace: string; database: string; readOnly: false; statements: DatabaseStatement[]; fromVersion: number; toVersion: number; timeout: number; signal?: AbortSignal }): Promise<DatabaseMigrationResult>;
  runNativeTask(options: { type: 'sha256'; data: string; encoding: 'base64'; timeout: number; signal?: AbortSignal }): Promise<NativeTaskResult>;
  getNativeTaskStats(): Promise<NativeTaskStats>;
}
export type StorageBackend = 'mmkv' | 'local-storage' | 'taro-storage' | 'memory';
export interface StorageInfo {
  keys: string[]; count: number; keyBytes: number; valueBytes: number; totalBytes: number;
  limitBytes: null; scope: 'namespace'; backend: StorageBackend;
}
export interface StorageInspectionResult { backend: StorageBackend; entries: { key: string; valueBytes: number | null }[] }
export interface StorageInspectionAPI {
  getStorageKeys(): Promise<{ keys: string[] }>;
  getStorageInfo(): Promise<StorageInfo>;
  /** Calls the real native SDK sync; no power-loss durability guarantee. */
  flushStorage(): Promise<void>;
  clearStorage(): Promise<{ removedCount: number; scope: 'namespace' }>;
  trimStorage(): Promise<StorageBackendInfo>;
  getStorageBackendInfo(): Promise<StorageBackendInfo>;
}
export interface StorageBackendInfo { backend: 'mmkv'; scope: 'shared-store'; totalBytes: number; actualBytes: number }
export interface StorageInspectionAdapterAPI {
  inspectStorage(options: { namespace: string; includeValues: boolean }): Promise<StorageInspectionResult>;
  flushStorage(options: { namespace: string }): Promise<void>;
  clearStorage(options: { namespace: string }): Promise<{ removedCount: number; scope: 'namespace' }>;
  trimStorage(options: { namespace: string }): Promise<StorageBackendInfo>;
  getStorageBackendInfo(options: { namespace: string }): Promise<StorageBackendInfo>;
}
export interface SystemAPI extends SandboxAPI, NativeTaskAPI, StorageInspectionAPI, DeviceFeedbackAPI, AccessibilityAPI, SecureStorageAPI, AppControlAPI {
  detectFaces(options: DetectFacesOptions): Promise<FaceDetectionResult>;
  getHostAppInfo(): Promise<HostAppInfo>;
  openURL(options: OpenURLOptions): Promise<SystemOpenResult>;
  makePhoneCall(options: MakePhoneCallOptions): Promise<SystemOpenResult>;
  composeEmail(options: ComposeEmailOptions): Promise<SystemOpenResult>;
  composeSMS(options: ComposeSMSOptions): Promise<SystemOpenResult>;
  openSystemSettings(options: OpenSystemSettingsOptions): Promise<OpenSystemSettingsResult>;
  getBatteryInfo(): Promise<BatteryInfo>;
  setKeepScreenOn(options: KeepScreenOnOptions): Promise<void>;
  getKeyboardInfo(): Promise<KeyboardInfo>;
  hideKeyboard(): Promise<void>;
  getDeviceInfo(): Promise<DeviceInfo>;
  getSystemInfo(): Promise<SystemInfo>;
  getNetworkType(): Promise<NetworkInfo>;
  onNetworkStatusChange(listener: NetworkStatusListener): Promise<NetworkStatusUnsubscribe>;
  getLocation(options?: LocationOptions): Promise<LocationInfo>;
  watchLocation(listener: LocationListener, options?: LocationWatchOptions): Promise<LocationUnsubscribe>;
  downloadFile(options: DownloadFileOptions): Promise<DownloadFileResult>;
  uploadFile(options: UploadFileOptions): Promise<UploadFileResult>;
  releaseFiles(options: ReleaseFilesOptions): Promise<void>;
  setClipboardData(options: { data: string }): Promise<void>;
  getClipboardData(): Promise<{ data: string }>;
  checkPermission(options: PermissionOptions): Promise<PermissionResult>;
  getPermissionCapabilities(): Promise<PermissionCapabilities>;
  requestPermission(options: PermissionOptions): Promise<PermissionResult>;
  openAppSettings(): Promise<void>;
  /** Mini-program scope settings, distinct from the host application's OS permissions. */
  openMiniProgramSettings(): Promise<void>;
  chooseMedia(options?: ChooseMediaOptions): Promise<ChooseMediaResult>;
  chooseFile(options?: ChooseFileOptions): Promise<ChooseFileResult>;
  scanCode(options?: ScanCodeOptions): Promise<ScanCodeResult>;
  getImageInfo(options: ImageInfoOptions): Promise<ImageInfo>;
  scanImage(options: ScanImageOptions): Promise<ScanCodeResult>;
  saveImageToPhotosAlbum(options: SaveImageToPhotosAlbumOptions): Promise<SaveImageToPhotosAlbumResult>;
  compressImage(options: CompressImageOptions): Promise<ManagedImage>;
  cropImage(options: CropImageOptions): Promise<ManagedImage>;
  composeImage(options: ComposeImageOptions): Promise<ManagedImage>;
  renderSignature(options: RenderSignatureOptions): Promise<ManagedImage>;
  previewImage(options: PreviewImageOptions): Promise<void>;
  releaseMedia(options: ReleaseMediaOptions): Promise<void>;
}
export type SystemOperation = keyof SystemAPI;
export interface NavigateToOptions { url: string; pane?: 'auto' | 'single' | 'detail'; sourceKey?: string }
export interface NavigateBackOptions { delta?: number; sourceKey?: string }
export type NavigationAction = 'navigateTo' | 'navigateBack' | 'redirectTo' | 'reLaunch' | 'switchTab';
export type RouteStackMode = 'push' | 'reuse' | 'single';
export interface RouteStackPolicy {
  /** push 正常压栈；reuse 返回同身份页面；single 无同身份时替换已有同路径页面。 */
  mode: RouteStackMode;
  /** 省略时比较全部 query；空数组只按路径匹配。指定字段缺失或为空则不复用。 */
  identity?: readonly string[];
}
export interface PageInfo { key: string; path: string; url: string; query: Record<string, string> }
export interface NavigationGuardContext { action: NavigationAction; from: PageInfo; to: PageInfo | null; delta?: number }
export type NavigationGuard = (context: NavigationGuardContext) => boolean | void | Promise<boolean | void>;
export type NavigationBackHandler = () => boolean | Promise<boolean>;
export interface NavigationProvider extends EventChannelNavigationPort, Partial<TabHostNavigationPort>, NavigationResourcesPort, PageTransitionPort {
  /** 框架内部：页面返回后代次递增，废弃旧异步拦截器里的跳转。 */
  getSourceGeneration?(key: string): number | undefined;
  /** 自定义路由宿主可将物理页面标识映射到自己的页面实例标识。 */
  resolveSourceKey?(key: string): string | undefined;
  /** Bootstrap diagnostics from actual route lookup and page lifecycle failures. */
  subscribeDiagnostics?(listener: (event: NavigationDiagnostic) => void): () => void;
  navigateTo(options: NavigateToOptions): void | Promise<void>;
  navigateBack(options: { delta: number; sourceKey?: string }): void | Promise<void>;
  redirectTo?(options: NavigateToOptions): void | Promise<void>;
  reLaunch?(options: NavigateToOptions): void | Promise<void>;
  getCurrentPages?(): PageInfo[];
  addLeaveGuard?(guard: NavigationGuard, pageKey?: string): () => void;
  addBackHandler?(handler: NavigationBackHandler, pageKey?: string): () => void;
  dispose?(): void;
}
export interface OverlayPresentationOptions {
  /** Application-owned presentation settings for an injected OverlayProvider. The default host ignores these settings; they do not declare cross-platform capability support. */
  presentation?: Readonly<Record<string, unknown>>;
}
export interface ToastOptions extends OverlayPresentationOptions { title: string; duration?: number }
export interface LoadingOptions extends OverlayPresentationOptions { title?: string }
export interface LoadingLease { readonly id: string }
export type LoadingLeaseInput = LoadingLease | string | PromiseLike<LoadingLease>;
export interface ModalOptions extends OverlayPresentationOptions { title: string; content: string; showCancel?: boolean; confirmText?: string; cancelText?: string; signal?: AbortSignal }
export interface ModalResult { confirm: boolean; cancel: boolean }
export interface LaunchScreenOptions {
  /** Content heading; omit it when displaying a full-screen image. */
  title?: string;
  description?: string;
  image?: string;
  /** Brand logo used on wide windows only when brandFallback is true. */
  logo?: string;
  presentation?: 'content' | 'image';
  brandFallback?: boolean;
  backgroundColor?: string;
  skipText?: string;
  actionText?: string;
  /** Automatically close after 1000..60000 ms (default 5000). */
  duration?: number;
  /** Delay only the skip control; programmatic dismissal and back remain available. */
  skipAfter?: number;
}
export type LaunchScreenUpdateOptions = Pick<LaunchScreenOptions, 'title' | 'description' | 'image' | 'logo' | 'actionText' | 'brandFallback' | 'backgroundColor' | 'skipText'>;
export interface DailyLaunchScreenOptions extends LaunchScreenOptions { force?: boolean }
export type DailyLaunchScreenResult = ({ shown: true } & LaunchScreenResult) | { shown: false; reason: 'already-shown' };
export interface LaunchScreenResult { reason: 'skip' | 'timeout' | 'action' | 'dismiss' | 'back' }
export interface OverlayProvider {
  showToast(options: ToastOptions): void | Promise<void>;
  hideToast?(): void | Promise<void>;
  showLoading(options: LoadingOptions & { leaseId: string }): void | Promise<void>;
  hideLoading(options: { leaseId: string }): void | Promise<void>;
  showModal(options: ModalOptions): ModalResult | Promise<ModalResult>;
  /** Dismisses only the currently visible modal, preserving queued interactions. */
  hideModal?(): void | Promise<void>;
  /** The optional signal belongs to framework-owned multi-step interactions. */
  showActionSheet?(options: ActionSheetOptions, signal?: AbortSignal): ActionSheetResult | Promise<ActionSheetResult>;
  showPrompt?(options: PromptOptions): PromptResult | Promise<PromptResult>;
  /** Framework-private presentation port; business callers use mz.chooseMedia({ crop, width }). */
  showMediaCrop?(options: MediaCropPresentationOptions): Promise<ManagedImage>;
  showLaunchScreen?(options: LaunchScreenOptions & { leaseId: string }): LaunchScreenResult | Promise<LaunchScreenResult>;
  updateLaunchScreen?(options: LaunchScreenUpdateOptions & { leaseId: string }): boolean | Promise<boolean>;
  hideLaunchScreen?(options: { leaseId: string; reason?: 'dismiss' | 'back' }): void | Promise<void>;
  dispose?(): void;
}
export interface MediaCropPresentationOptions {
  /** Borrowed from the active selection operation; presentation must not release it. */
  source: ManagedMedia;
  aspectRatio: number;
  outputWidth: number;
  quality: number;
  format: 'jpeg' | 'png';
  signal?: AbortSignal;
}
export type StoragePersistence = 'persistent' | 'ephemeral' | 'unavailable';
export type MizarFeature = 'uploadFileUniAppAndroidV1' | 'encryptedStorage' | 'storageMirror' | 'windowGrey' | 'svga' | 'bundleUpdate' | 'apkVerification' | 'apkInstallation' | 'permissionRequestListener' | 'androidRoutePaintGateV1' | 'androidAttachedIntersectionV1';
export interface AdapterCapabilities {
  login?: { weixin?: boolean; alipay?: boolean };
  payment?: PaymentCapabilities;
  authorization?: AuthorizationCapabilities;
  authorizationCallback?: boolean;
  physicalSensors?: { read: boolean; watch: boolean };
  audioRouting?: { read: boolean; inputs: boolean; selection: boolean; events: boolean };
  screenPrivacy?: { read: boolean; screenshot: boolean; capture: boolean; mask: boolean };
  documentShare?: Partial<Record<'openDocument' | 'share', boolean>>;
  appLinks?: { incoming: boolean };
  orientationEvents?: { subscribe?: boolean };
  screenReaderEvents?: { subscribe?: boolean };
  imageCache?: Partial<Record<keyof ImageCacheAPI, boolean>>;
  systemBackgroundDownload?: Partial<Record<keyof SystemBackgroundDownloadAPI, boolean>>;
  backgroundDownload?: Partial<Record<keyof BackgroundDownloadAPI, boolean>>;
  systemPreferences?: { read?: boolean; subscribe?: boolean };
  appState?: { read?: boolean; subscribe?: boolean };
  appEnter?: { launch?: boolean; enter?: boolean; subscribe?: boolean };
  crypto?: { random?: boolean; sha256?: boolean; sha384?: boolean; sha512?: boolean; hmacSha256?: boolean };
  requestStream?: { receive?: boolean };
  downloadTask?: { pause?: boolean; resume?: boolean };
  fileConversion?: { saveManagedFile?: boolean; loadSandboxFile?: boolean };
  fileProcessing?: { hashManagedFile: boolean; transformManagedFile?: boolean };
  fileAccess?: Partial<Record<keyof FileAccessAPI, boolean>>;
  appDirectories?: Partial<Record<keyof AppDirectoriesAPI, boolean>>;
  clipboardImages?: Partial<Record<keyof ClipboardImagesAPI, boolean>>;
  clipboardHTML?: Partial<Record<keyof ClipboardHTMLAPI, boolean>>;
  viewportCapture?: { capture?: boolean };
  appLauncher?: Partial<Record<keyof AppLauncherAPI, boolean>>;
  mediaCollection?: Partial<Record<keyof MediaCollectionAPI, boolean>>;
  managedFileCache?: Partial<Record<keyof ManagedFileCacheAPI, boolean>>;
  fontFace?: Partial<Record<keyof FontFaceAPI, boolean>>;
  mapContext?: { create?: boolean };
  webViewContext?: { create?: boolean; reload?: boolean };
  vibration?: { read?: boolean };
  editorContext?: { create?: boolean; assetImages?: boolean };
  wifiLocal?: Partial<Record<keyof WifiLocalAPI, boolean>>;
  performance?: { context?: boolean };
  ar?: { query?: boolean; context?: boolean };
  nativeCatalog?: { read?: boolean };
  imageComposition?: { read?: boolean };
  wifi?: Partial<Record<keyof WifiAPI, boolean>>;
  wifiJoin?: Partial<Record<keyof WifiJoinAPI, boolean>>;
  imagePixels?: Partial<Record<keyof ImagePixelsAPI, boolean>>;
  keyboard?: { read?: boolean; subscribe?: boolean };
  windowControl?: { read?: boolean; control?: boolean };
  socket?: Partial<SocketCapabilities>;
  features?: Partial<Record<MizarFeature, boolean>>;
  storage: StoragePersistence;
  request?: boolean;
  native?: Record<string, boolean>;
  operations?: Partial<Record<SystemOperation, boolean>>;
  /** Explicit parameter-branch declaration; chooseMedia alone can be album-only. */
  capture?: Partial<CaptureCapabilities>;
}
/** Storage is a raw JSON-string transport. Namespacing and serialization belong to core. */
export interface MizarAdapter extends Partial<Omit<SystemAPI, SandboxOperation | keyof NativeTaskAPI | keyof StorageInspectionAPI | keyof SecureStorageAPI | 'detectFaces'>>, Partial<SecureStoragePort>, CryptoPort, RequestStreamPort, DownloadTaskPort, DownloadCheckpointPort, BackgroundDownloadPort, UploadSnapshotPort, WindowControlPort, ManagedFileWritePort, FileAccessPort, AppDirectoriesPort, ClipboardImagesPort, ClipboardHTMLPort, KeyboardEventsPort, ViewportCapturePort, AppLauncherPort, MediaCollectionPort, ManagedFileCachePort, FontFacePort, WifiPort, WifiJoinPort, WifiLocalPort, Omit<ImagePixelsPort,'releaseFiles'>, DocumentSharePort, Partial<SandboxAdapterAPI>, Partial<NativeTaskAdapterAPI>, Partial<StorageInspectionAdapterAPI>, Partial<WindowGreyPort>, Partial<SvgaFilePort>, Partial<BundleUpdatePort>, Partial<AppInstallPort>, SocketPort, AppStatePort, AppEnterPort, SystemPreferencesPort {
  /** Optional owned-file acceleration; never accepts a path. */
  calculationBatch?(operation: 'decimalBatch' | 'geoBatch', input: string): Promise<string | undefined>;
  hashManagedFile?(input: { fileId: string }): Promise<unknown>;
  transformManagedFile?(input: Required<TransformManagedFileOptions>): Promise<unknown>;
  filterImagePixels?: import('./image-editor-context.ts').ImageEditorPorts['filterImagePixels'];
  login?: LoginPort['login'];
  exitMiniProgram?: ExitMiniProgramPort;
  launchWeixinMiniProgram?(options: { userName: string; path: string; miniProgramType: 0 | 1 | 2 }): Promise<{ launched: boolean }>;
  /** Resolve optional asynchronous host capability state before a commerce operation. */
  prepareCommerce?(): Promise<void>;
  requestPayment?: PaymentPort['requestPayment'];
  authorize?: AuthorizationPort['authorize'];
  getAuthorizeResult?: AuthorizationPort['getAuthorizeResult'];
  audio?: AudioPort;
  videoPlayer?: VideoPlayerPort;
  localNotifications?: LocalNotificationPort;
  runtimeDiagnostics?: NativeRuntimeDiagnosticsPort;
  getRuntimeInfo?: RuntimeInfoPort['getRuntimeInfo'];
  physicalSensors?: PhysicalSensorPort;
  screenPrivacy?: ScreenPrivacyPort;
  binaryRequest?: BinaryRequestPort;
  requestCookies?: RequestCookiePort;
  videoProcessing?: VideoProcessingPort;
  audioRouting?: AudioRoutingPort;
  ar?: ARPort;
  /** Private immutable snapshots for the exact sealed editing document. */
  editorAssets?: EditorAssetPort;
  systemBackgroundDownload?: SystemBackgroundDownloadPort;
  orientationEvents?: ScreenOrientationEventsPort;
  screenReaderEvents?: ScreenReaderEventsPort;
  imageCache?: ImageCachePort;
  target: MizarTarget;
  /** Adapter-internal OS lifecycle source. Registration must not request permissions. */
  subscribePermissionRequests?(publish: (event: PermissionRequestEvent) => void): Promise<() => Promise<void>>;
  /** Creates a private transport only; it must not open hardware or request permission. */
  createCameraView?(viewId: string): CameraViewPort;
  createEncryptedStorage?(options: { namespace: string; id: string; key: string }): Promise<EncryptedStoragePort>;
  /** Original native-only protected purpose, not an arbitrary file/vault port. */
  encryptedStorageMaintenance?: EncryptedStorageMaintenancePort;
  detectFaces?(options: DetectFacesOptions): Promise<unknown>;
  chooseLocation?(options: MapWire): Promise<unknown>;
  openLocation?(options: MapWire): Promise<unknown>;
  navigateToLocation?(options: MapNavigationWire): Promise<unknown>;
  getMapCapabilities?(): Omit<MapCapabilities, 'configured' | 'coordinateSystems'>;
  /** Private sealed map transport, not a business-native invoke escape hatch. */
  mapContext?: MapContextPort;
  webViewContext?: WebViewContextPort;
  textMeasurement?: TextMeasurementPort;
  vibrationPattern?: VibrationPatternPort;
  performance?: PerformancePort;
  getImageCompositionCapabilities?: ImageCompositionFeaturePort['getImageCompositionCapabilities'];
  getMemoryWarningCapabilities?: MemoryWarningPort['getMemoryWarningCapabilities'];
  subscribeMemoryWarning?: MemoryWarningPort['subscribeMemoryWarning'];
  /** Actual sealed host registration metadata only; never reflection/loading. */
  getNativeModuleCatalog?(): Promise<NativeModuleCatalog>;
  request?(options: RequestOptions): Promise<RequestResponse<unknown>>;
  getStorage?(key: string): Promise<string | null>;
  setStorage?(key: string, json: string): Promise<void>;
  removeStorage?(key: string): Promise<void>;
  getWindowInfo?(): WindowInfo | Promise<WindowInfo>;
  /** 只读渲染握手，避免每个图片节点都构造全量能力表。 */
  supportsAttachedIntersection?(): boolean;
  getCapabilities?(): AdapterCapabilities;
  dispose?(): void;
}
export interface MizarCapabilities {
  exitMiniProgram?: boolean;
  /** Actual provider transport; not provider-account or application-session acceptance. */
  login?: { weixin: boolean; alipay?: boolean };
  payment?: PaymentCapabilities;
  authorization?: AuthorizationCapabilities;
  authorizationCallback?: boolean;
  /** Included optional build units, not OS permissions or successful device execution. */
  modules?: import('./module-policy.ts').MizarModuleFlags;
  documentShare?: Record<'openDocument' | 'share', boolean>;
  appLinks?: { incoming: boolean };
  physicalSensors?: { read: boolean; watch: boolean };
  screenPrivacy?: { read: boolean; screenshot: boolean; capture: boolean; mask: boolean };
  audioRouting?: { read: boolean; inputs: boolean; selection: boolean; events: boolean };
  binaryRequest?: { request: boolean };
  requestCookies?: { manage: boolean };
  videoProcessing?: Record<'getVideoInfo' | 'getVideoThumbnail' | 'compressVideo', boolean>;
  audio?: AudioCapabilities;
  videoPlayer?: { create: boolean; embedded?: boolean; embeddedFullscreen?: boolean };
  localNotifications?: { show: boolean; cancel: boolean; click: boolean; channels?: boolean; actions?: boolean };
  runtimeDiagnostics?: RuntimeDiagnosticsCapabilities;
  orientationEvents?: { subscribe: boolean };
  screenReaderEvents?: { subscribe: boolean };
  imageCache?: Record<keyof ImageCacheAPI, boolean>;
  systemBackgroundDownload?: Record<keyof SystemBackgroundDownloadAPI, boolean>;
  backgroundDownload?: Record<keyof BackgroundDownloadAPI, boolean>;
  /** Actual mounted renderer ports; an unbound runtime must not claim support. */
  geometry?: { measure: boolean; observe: boolean; mediaQuery: boolean };
  navigationBar?: { title: boolean; color: boolean; loading: boolean; background: boolean };
  tabHost?: { read: boolean; control: boolean; switch: boolean };
  scrollContext?: { read: boolean; command: boolean; subscribe: boolean };
  gesture?: { observe: boolean };
  motion?: { play: boolean; cancel: boolean };
  inputFocus?: { focus: boolean; blur: boolean };
  inputSelection?: { readSelection: boolean; setSelectionRange: boolean };
  pageTransition?: PageTransitionCapabilities;
  systemPreferences: { read: boolean; subscribe: boolean };
  appState: { read: boolean; subscribe: boolean };
  appEnter?: { launch: boolean; enter: boolean; subscribe: boolean };
  crypto?: { random: boolean; sha256: boolean; sha384?: boolean; sha512?: boolean; hmacSha256?: boolean };
  requestStream?: { receive: boolean };
  downloadTask?: { pause: boolean; resume: boolean };
  resumableUpload?: { create: boolean };
  /** Explicit OS-vault receipt for this namespace; pure queries never prepare it. */
  downloadCheckpoint?: { read: boolean; save: boolean; restore: boolean; release: boolean };
  encryptedStorageMaintenance?: Record<EncryptedStorageMaintenanceOperation, boolean>;
  fileConversion?: { saveManagedFile: boolean; loadSandboxFile: boolean };
  fileProcessing?: { hashManagedFile: boolean; transformManagedFile?: boolean };
  fileAccess?: Record<keyof FileAccessAPI, boolean>;
  appDirectories?: Record<keyof AppDirectoriesAPI, boolean>;
  clipboardImages?: Record<keyof ClipboardImagesAPI, boolean>;
  clipboardHTML?: Record<keyof ClipboardHTMLAPI, boolean>;
  viewportCapture?: { capture: boolean };
  appLauncher?: Record<keyof AppLauncherAPI, boolean>;
  mediaCollection?: Record<keyof MediaCollectionAPI, boolean>;
  managedFileCache?: Record<keyof ManagedFileCacheAPI, boolean>;
  fontFace?: Record<keyof FontFaceAPI, boolean>;
  canvasContext?: { offscreen: boolean; text?: boolean; measureText?: boolean; curves?: boolean; transforms?: boolean; pathFill?: boolean; multipleContours?: boolean; evenOddFill?: boolean; globalAlpha?: boolean; strokeStyle?: boolean; readPixels?: boolean; writePixels?: boolean };
  textMeasurement?: { read: boolean };
  vibration?: { read: boolean; pattern: boolean; intensity: boolean };
  imageEditorContext?: { create: boolean };
  imageComposition?: { read: boolean };
  memoryWarning?: { read: boolean; subscribe: boolean };
  performance?: { context: boolean };
  ar?: { query: boolean; context: boolean };
  mapContext?: { create: boolean };
  webViewContext?: { create: boolean; reload?: boolean };
  editorContext?: { create: boolean; assetImages?: boolean };
  wifiLocal?: Record<keyof WifiLocalAPI, boolean>;
  nativeCatalog?: { read: boolean };
  wifi?: Record<keyof WifiAPI, boolean>;
  wifiJoin?: Record<keyof WifiJoinAPI, boolean> & { wpa3Personal?: boolean };
  imagePixels?: Record<keyof ImagePixelsAPI, boolean>;
  keyboard?: { read: boolean; subscribe: boolean };
  windowControl?: { read: boolean; control: boolean };
  socket: SocketCapabilities;
  features: Record<MizarFeature, boolean>;
  target: MizarTarget;
  appId: string;
  environment: string;
  request: boolean;
  storage: StoragePersistence;
  window: boolean;
  navigation: boolean;
  overlay: boolean;
  launchScreen: boolean;
  launchScreenControls?: { update: boolean; daily: boolean };
  interactions: { actionSheet: boolean; prompt: boolean };
  native: Record<string, boolean>;
  plugins: Record<string, string>;
  operations: Record<SystemOperation, boolean>;
}
export interface PluginDefinition {
  name: string;
  version: string;
  methods: Record<string, (args?: unknown, invocation?: { deadline: number; signal: AbortSignal }) => unknown>;
  contract?: PluginContract;
  dispose?(): void;
}
export interface PluginInfo { readonly name: string; readonly version: string; readonly methods: readonly string[]; readonly contract?: PluginContract }
export interface MizarOptions {
  /** Bootstrap-only additional restrictions; cannot enable a compiled-out module. */
  modules?: Partial<import('./module-policy.ts').MizarModuleFlags>;
  tabBar?: TabBarConfig;
  appId: string;
  environment?: string;
  adapter?: MizarAdapter;
  navigation?: NavigationProvider;
  overlay?: OverlayProvider;
  /** Application's compiled packaged-target registry, never remote URLs. */
  webView?: WebViewConfiguration;
}
export interface Mizar extends SystemAPI, AppLinkAPI, PhysicalSensorAPI, ScreenPrivacyAPI, BinaryRequestAPI, RequestCookieAPI, Omit<ReturnType<typeof createVideoProcessingAPI>, 'dispose'>, RuntimeDiagnosticsAPI, DocumentShareAPI, EncryptedStorageMaintenanceAPI, DownloadCheckpointAPI, BackgroundDownloadAPI, ResumableUploadAPI, FileAccessAPI, AppDirectoriesAPI, ClipboardImagesAPI, ClipboardHTMLAPI, KeyboardEventsAPI, ViewportCaptureAPI, AppLauncherAPI, MediaCollectionAPI, ManagedFileCacheAPI, ImageCacheAPI, FontFaceAPI, WifiAPI, WifiJoinAPI, WifiLocalAPI, ImagePixelsAPI, NavigationResourcesAPI, PageTransitionAPI, BundleUpdateAPI, AppInstallAPI, AppStateAPI, AppEnterAPI, SystemPreferencesAPI, CodecAPI, CryptoAPI, UiGeometryAPI, NavigationBarAPI, TabHostAPI, ApiInterceptorAPI {
  /** App 打开外部小程序；返回仅表示交接成功，不是页面加载或支付成功。 */
  openMiniProgram(options: import('./open-mini-program.ts').OpenMiniProgramOptions): Promise<SystemOpenResult>;
  login: LoginAPI['login'];
  exitMiniProgram(options?: ExitMiniProgramOptions): void;
  requestPayment: PaymentAPI['requestPayment'];
  authorize: AuthorizationAPI['authorize'];
  getAuthorizeResult: AuthorizationAPI['getAuthorizeResult'];
  getRuntimeInfo: RuntimeInfoAPI['getRuntimeInfo'];
  getAudioCapabilities(): AudioCapabilities;
  getAudioRoutingCapabilities: AudioRoutingAPI['getAudioRoutingCapabilities'];
  getAudioInputDevices: AudioRoutingAPI['getAudioInputDevices'];
  setAudioInput: AudioRoutingAPI['setAudioInput'];
  onAudioRoutingChange: AudioRoutingAPI['onAudioRoutingChange'];
  getLocalNotificationCapabilities: ReturnType<typeof import('./local-notifications.ts').createLocalNotificationAPI>['getLocalNotificationCapabilities'];
  createLocalNotificationChannel: ReturnType<typeof import('./local-notifications.ts').createLocalNotificationAPI>['createLocalNotificationChannel'];
  createAudioContext(): AudioContext;
  createRecorderContext(): RecorderContext;
  createVideoContext(options: VideoPlayerOptions): Promise<VideoPlayerContext>;
  getVideoCapabilities(): VideoCapabilities;
  showLocalNotification(options: LocalNotificationOptions): Promise<{ id: string; posted: true }>;
  cancelLocalNotification(options: { id: string }): Promise<void>;
  onLocalNotificationClick(listener: (event: LocalNotificationClick) => void): () => void;
  getVibrationCapabilities: VibrationPatternAPI['getVibrationCapabilities'];
  vibratePattern: VibrationPatternAPI['vibratePattern'];
  /** 仅控制共用 UI 的可选轻触提示，不覆盖系统设置或显式设备 API。 */
  setUiHapticsEnabled(enabled: boolean): void;
  /** 提交交互提示，不保证实际振动；不支持、未启用或高频重复时丢弃。 */
  uiHaptic(kind: import('./ui-haptics.ts').UiHaptic): void;
  measureText(options: MeasureTextOptions): Promise<MeasureTextMetrics>;
  createCanvasContext(options: CanvasContextOptions): CanvasContext;
  createImageEditorContext(options: ImageEditorContextOptions): Promise<ImageEditorContext>;
  createPerformanceContext(options?: PerformanceContextOptions): Promise<PerformanceContext>;
  getARCapabilities(): Promise<ARCapabilities>;
  createARContext(options?: ARContextOptions): Promise<ARContext>;
  getImageCompositionCapabilities():Promise<ImageCompositionCapabilities>;
  getMemoryWarningCapabilities():Promise<MemoryWarningCapabilities>;
  onMemoryWarning(listener:(event:MemoryWarning)=>void|Promise<void>):Promise<MemoryWarningUnsubscribe>;
  createMapContext(options: MapContextOptions): Promise<MapContext>;
  createWebViewContext(options: WebViewContextOptions): Promise<WebViewContext>;
  createEditorContext(options?: EditorContextOptions): Promise<EditorContext>;
  releaseEditorImages(options: ReleaseEditorImagesOptions): Promise<void>;
  getSystemBackgroundDownloadCapabilities: SystemBackgroundDownloadAPI['getSystemBackgroundDownloadCapabilities'];
  startSystemBackgroundDownload: SystemBackgroundDownloadAPI['startSystemBackgroundDownload'];
  querySystemBackgroundDownload: SystemBackgroundDownloadAPI['querySystemBackgroundDownload'];
  cancelSystemBackgroundDownload: SystemBackgroundDownloadAPI['cancelSystemBackgroundDownload'];
  claimSystemBackgroundDownload: SystemBackgroundDownloadAPI['claimSystemBackgroundDownload'];
  releaseSystemBackgroundDownload: SystemBackgroundDownloadAPI['releaseSystemBackgroundDownload'];
  getNativeModuleCatalog(): Promise<NativeModuleCatalog>;
  getPluginInfo(name: string): PluginInfo | null;
  createScrollContext(options: ScrollContextOptions): ScrollContext;
  requestStream(options: RequestStreamOptions): Promise<RequestStreamResult>;
  createDownloadTask(options: DownloadFileOptions): DownloadTask;
  saveManagedFile: FileConversionAPI['saveManagedFile'];
  readonly decimal: import('./decimal.ts').DecimalSDK;
  readonly geo: import('./geo.ts').GeoSDK;
  hashManagedFile: FileConversionAPI['hashManagedFile'];
  transformManagedFile: FileConversionAPI['transformManagedFile'];
  loadSandboxFile: FileConversionAPI['loadSandboxFile'];
  getFileConversionCapabilities: FileConversionAPI['getFileConversionCapabilities'];
  getWindowControlCapabilities: WindowControlAPI['getWindowControlCapabilities'];
  getSystemBars: WindowControlAPI['getSystemBars'];
  getScreenOrientation: WindowControlAPI['getScreenOrientation'];
  onScreenOrientationChange: ScreenOrientationEventsAPI['onScreenOrientationChange'];
  onScreenReaderChange: ScreenReaderEventsAPI['onScreenReaderChange'];
  createWindowController: WindowControlAPI['createWindowController'];
  createMotionContext(options: MotionContextOptions): MotionContext;
  createInputContext(options: InputContextOptions): InputContext;
  observeGesture(options: ObserveGestureOptions, listener: (event: GestureEvent) => void): Promise<() => void>;
  canIUse(query: string): boolean;
  openPage(options: OpenPageOptions): Promise<OpenPageResult>;
  getOpenerEventChannel(options?: GetOpenerEventChannelOptions): EventChannel | null;
  connectSocket(options: ConnectSocketOptions): SocketTask;
  getLunarDate(options: LunarDateOptions): LunarDateInfo;
  getRegionData(options?: RegionDataOptions): RegionData;
  configureMap(options: MapProviderOptions): void;
  getMapCapabilities(): MapCapabilities;
  chooseLocation(options?: MapLocationOptions): Promise<MapSelection>;
  openLocation(options: MapLocationOptions): Promise<{ opened: true }>;
  navigateToLocation(options: MapNavigationOptions): Promise<MapNavigationResult>;
  createEncryptedStorage(options: EncryptedStorageOptions): Promise<EncryptedStorage>;
  createSvgaContext(options: { animationId: string }): SvgaContext;
  createWindowGreyController(): WindowGreyController;
  createStorageMirror(options: StorageMirrorOptions): Promise<StorageMirror>;
  checkAppUpdate(options: CheckAppUpdateOptions): Promise<AppUpdateResult>;
  openAppUpdate(options: Pick<OpenURLOptions, 'url'>): Promise<SystemOpenResult>;
  getAppUpdateCapabilities(): AppUpdateCapabilities;
  /** 切换页面包前同步检查，返回 true 或抛错时暂缓切换。页面卸载时调用返回的注销函数。 */
  deferBundleUpdateWhile(busy: () => boolean): () => void;
  getCaptureCapabilities(): CaptureCapabilities;
  createCameraContext(options: CameraContextOptions): CameraContext;
  createRequestPermissionListener(): Promise<RequestPermissionListener>;
  on<T = unknown>(event: string, listener: EventListener<T>, options?: EventListenOptions): EventUnsubscribe;
  once<T = unknown>(event: string, listener: EventListener<T>, options?: EventListenOptions): EventUnsubscribe;
  off<T = unknown>(event?: string, listener?: EventListener<T>): void;
  emit<T = unknown>(event: string, value?: T): Promise<number>;
  createRequestClient(options: RequestClientOptions): RequestClient;
  getNetworkPolicy(): import('./network-policy.ts').NetworkPolicy;
  createTaskQueue(options?: TaskQueueOptions): TaskQueue;
  createLogger(options?: LoggerOptions): Logger;
  getAppBaseInfo(): Promise<AppBaseInfo>;
  getAppAuthorizeSetting(): Promise<AppAuthorizeSetting>;
  request<T = unknown>(options: RequestOptions): Promise<RequestResponse<T>>;
  getStorage<T = unknown>(key: string): Promise<T | null>;
  setStorage(key: string, value: unknown): Promise<void>;
  removeStorage(key: string): Promise<void>;
  getWindowInfo(): Promise<WindowInfo>;
  navigateTo(options: NavigateToOptions): Promise<void>;
  navigateBack(options?: NavigateBackOptions): Promise<void>;
  redirectTo(options: NavigateToOptions): Promise<void>;
  reLaunch(options: NavigateToOptions): Promise<void>;
  getCurrentPages(): PageInfo[];
  addLeaveGuard(guard: NavigationGuard, pageKey?: string): () => void;
  addBackHandler(handler: NavigationBackHandler, pageKey?: string): () => void;
  showToast(options: ToastOptions): Promise<void>;
  hideToast(): Promise<void>;
  showLoading(options?: LoadingOptions): Promise<LoadingLease>;
  /** A pending showLoading promise is accepted; its exact lease is hidden only after it resolves. */
  hideLoading(lease?: LoadingLeaseInput): Promise<void>;
  /** Managed back dismissal rejects with CANCELLED; explicit button actions resolve a ModalResult. */
  showModal(options: ModalOptions): Promise<ModalResult>;
  /** Explain a confirmed permission refusal. No action retry or automatic settings jump. */
  guidePermissionDenied(options: import('./permission-guide.ts').GuideOptions): Promise<void>;
  /** Resolves the visible showModal call with { confirm: false, cancel: true }; does not clear queued interactions. */
  hideModal(): Promise<void>;
  showActionSheet(options: ActionSheetOptions): Promise<ActionSheetResult>;
  showPrompt(options: PromptOptions): Promise<PromptResult>;
  showLaunchScreen(options: LaunchScreenOptions): Promise<LaunchScreenResult>;
  updateLaunchScreen(options: LaunchScreenUpdateOptions): Promise<boolean>;
  hideLaunchScreen(): Promise<void>;
  showDailyLaunchScreen(options: DailyLaunchScreenOptions): Promise<DailyLaunchScreenResult>;
  hasShownLaunchScreenToday(): Promise<boolean>;
  resetLaunchScreenShownToday(): Promise<void>;
  getCapabilities(): MizarCapabilities;
  registerPlugin(plugin: PluginDefinition): () => void;
  callPlugin<T = unknown>(name: string, method: string, args?: unknown): Promise<T>;
  dispose(): void;
}
