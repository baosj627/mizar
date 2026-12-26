package org.mizar.playground;

import android.content.Context;
import android.content.BroadcastReceiver;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import com.lynx.jsbridge.LynxMethod;
import com.lynx.jsbridge.LynxModule;
import com.lynx.react.bridge.Callback;
import com.lynx.react.bridge.JavaOnlyMap;
import com.lynx.tasm.utils.ContextUtils;
import com.lynx.tasm.behavior.LynxContext;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Supplier;

public final class MizarRuntimeModule extends LynxModule {
    private static final ExecutorService STORAGE_IO = Executors.newSingleThreadExecutor();
    private static final java.util.Set<BridgeResult.Once> ENCRYPTED_MAINTENANCE_PHYSICAL=java.util.Collections.newSetFromMap(new java.util.IdentityHashMap<>());
    private static final BridgeResult.Hosts<LynxContext, MizarRuntimeModule> HOST_BRIDGES = new BridgeResult.Hosts<>();
    private final BridgeResult.Delivery delivery;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final StorageOperations storage;
    private final MizarMmkvStorage.EncryptedOwner encryptedStorage;
    private final org.mizar.request.CronetRequestEngine requests;
    private final org.mizar.tasks.AndroidNativeTasks nativeTasks;
    private final MizarCryptoTasks cryptoTasks;
    private final MizarSockets sockets;
    private volatile MizarAppStateEvents.Owner appStateOwner;
    private MainActivity appStateActivity;
    private volatile MizarAppEnterEvents.Owner appEnterOwner;
    private MainActivity appEnterActivity;
    private volatile MizarSystemPreferencesEvents.Owner preferenceOwner;
    private MainActivity preferenceActivity;
    private MizarDeviceFragment device;
    private MizarAudio audio;
    private MizarVideoPlayer videoPlayer;
    private MizarLocalNotifications localNotifications;
    private MizarPhysicalSensors physicalSensors;
    private MizarScreenPrivacy screenPrivacy;
    private MizarVideoProcessing videoProcessing;
    /** Exact original upload source survives logical device-field retirement. */
    private MizarDeviceFragment uploadSnapshotDevice;
    private MizarViewportCapture viewportCapture;
    private MizarLocationService location;
    private MizarMapOwner mapOwner;
    private MizarWifi wifi;
    private volatile MizarWifiLocal wifiLocal;
    private MizarWebViewOwner packagedWebView;
    private MizarMemoryWarning memoryWarning;
    private MizarImageCache imageCache;
    private volatile MizarImageSourceCache imageSourceCache;
    private MizarClipboardHTML clipboardHTML;
    private MizarScreenReaderEvents screenReaderEvents;
    private MizarPerformance performance;
    private MizarWindowControls windowControls;
    private java.lang.ref.WeakReference<MainActivity> windowControlActivity;
    private MizarTransferService transfers;
    private final MizarTransferBudget transferBudget = new MizarTransferBudget();
    private MizarResumableDownload downloadTasks;
    private MizarFaceDetector faceDetector;
    private MizarApkInstaller apkInstaller;
    private volatile boolean disposed;
    private final BridgeResult.Pending pending = new BridgeResult.Pending();
    // All observer state is owned by the main thread; callbacks from stopped
    // observers are rejected by generation before touching the current runtime.
    private final Map<String, Map<String, Object>> networkSubscriptions = new LinkedHashMap<>();
    private ConnectivityManager.NetworkCallback networkCallback;
    private BroadcastReceiver networkReceiver;
    private Network currentNetwork;
    private Map<String, Object> networkSnapshot;
    private long networkGeneration;
    private final PermissionRequestEvents.Owner permissionListeners = PermissionRequestEvents.HUB.owner((id, generation, requestId, phase, permissions) -> main.post(() -> {
        if (disposed || !permissionListenersActive(id, generation) || !(mContext instanceof LynxContext)) return;
        Map<String, Object> event = MizarDeviceFragment.map("subscriptionId", id, "requestId", requestId, "phase", phase,
                "permissions", java.util.Arrays.asList(permissions));
        try { sendRuntimeEvent("MizarPermissionRequestChanged", event); }
        catch (RuntimeException ignored) { /* A detached event consumer cannot affect the OS request. */ }
    }));
    private boolean permissionListenersActive(String id, long generation) { return permissionListeners.active(id, generation); }

    public MizarRuntimeModule(Context context) {
        super(context);
        delivery = context instanceof LynxContext ? HOST_BRIDGES.delivery((LynxContext)context) : new BridgeResult.Delivery();
        Context appContext = context.getApplicationContext();
        // Keep initialization/migration failures inside the existing STORAGE_ERROR envelope.
        storage = new StorageOperations(() -> MizarMmkvStorage.open(appContext), MizarPolicy::fastStorageJson);
        encryptedStorage=new MizarMmkvStorage.EncryptedOwner(appContext);
        requests = new org.mizar.request.CronetRequestEngine(appContext);
        nativeTasks = new org.mizar.tasks.AndroidNativeTasks(appContext.getFilesDir());
        cryptoTasks = new MizarCryptoTasks(STORAGE_IO);
        sockets = new MizarSockets(BuildConfig.DEBUG, work -> { if (!main.post(work)) throw new IllegalStateException(); }, event -> sendRuntimeEvent("MizarSocketEvent", event));
        // Attach only after all native cleanup fields have been initialized.
        // A lazy SDK module created after host retirement stays closed too.
        if (context instanceof LynxContext && !HOST_BRIDGES.attach((LynxContext)context, this)) disposeSystem();
        if (context instanceof LynxContext) main.post(() -> { if (!disposed && delivery.alive()) MizarCameraRegistry.claim((LynxContext)context, this); });
    }

    static void retireBridgeHost(LynxContext context) {
        if (context == null) return;
        for (MizarRuntimeModule owner : HOST_BRIDGES.retire(context)) owner.disposeSystem();
    }
    /** Native-only SDK lease, scoped to the exact Lynx runtime that selected the file. */
    static NativeSDKFileLease acquireSDKFile(Context context, String id) {
        if (!(context instanceof LynxContext) || id == null || id.isEmpty()) return null;
        for (MizarRuntimeModule owner : HOST_BRIDGES.snapshot((LynxContext) context)) {
            if (owner.disposed || !owner.delivery.alive() || owner.device == null) continue;
            MizarDeviceFragment source = owner.device;
            MizarVideoPlayer.Lease lease = source.acquireVideoFile(id);
            if (lease != null) return new NativeSDKFileLease(source, lease);
        }
        return null;
    }
    static final class NativeSDKFileLease {
        final java.io.File file;
        private final MizarDeviceFragment source;
        private final MizarVideoPlayer.Lease lease;
        private boolean released;
        NativeSDKFileLease(MizarDeviceFragment source, MizarVideoPlayer.Lease lease) { this.source=source;this.lease=lease;this.file=lease.file; }
        synchronized boolean release() { if(released)return true;released=source.releaseVideoFile(lease.token);return released; }
    }
    static void deliverHostEvent(LynxContext context, Runnable event) {
        if (context != null) HOST_BRIDGES.delivery(context).run(event);
    }
    static void backgroundBridgeHost(LynxContext context) {
        if (context == null) return;
        for (MizarRuntimeModule owner : HOST_BRIDGES.snapshot(context)) {
            if (owner.wifi != null) owner.wifi.background();
            if (owner.wifiLocal != null) owner.wifiLocal.background();
            if (owner.packagedWebView != null) owner.packagedWebView.background();
            if (owner.performance != null) owner.performance.background();
            if (owner.audio != null) owner.audio.background();
            if (owner.physicalSensors != null) owner.physicalSensors.background();
        }
    }
    static void performanceBridgeHost(LynxContext context, boolean hidden) {
        if (context == null) return;
        for (MizarRuntimeModule owner : HOST_BRIDGES.snapshot(context)) if (owner.performance != null) {
            if (hidden) owner.performance.background(); else owner.performance.foreground();
        }
    }

    @LynxMethod
    public void getStorage(String key, Callback callback) {
        onStorageThread(() -> storage.get(key), callback);
    }

    @LynxMethod
    public void setStorage(String key, String jsonString, Callback callback) {
        onStorageThread(() -> storage.set(key, jsonString), callback);
    }

    @LynxMethod
    public void removeStorage(String key, Callback callback) {
        onStorageThread(() -> storage.remove(key), callback);
    }

    @LynxMethod
    public void getWindowInfo(Callback callback) {
        BridgeResult.Once result = once(callback);
        boolean posted = main.post(() -> {
            Map<String, Object> envelope;
            try {
                android.app.Activity activity = ContextUtils.getActivity(mContext);
                if (!(activity instanceof MainActivity) || activity.isDestroyed()) {
                    envelope = BridgeResult.failure("UNSUPPORTED", "No active Mizar host window.");
                } else {
                    Map<String, Object> window = ((MainActivity) activity).getWindowInfoSnapshot();
                    envelope = window == null
                            ? BridgeResult.failure("NOT_INITIALIZED", "Host window has not completed layout.")
                            : BridgeResult.success(window);
                }
            } catch (RuntimeException error) {
                envelope = BridgeResult.failure("UNSUPPORTED", "Host window geometry is unavailable.");
            }
            result.complete(envelope);
        });
        if (!posted) result.complete(BridgeResult.failure("UNSUPPORTED", "Host UI thread is unavailable."));
    }

    @LynxMethod
    public void getCapabilities(Callback callback) {
        Map<String, Object> capabilities = new LinkedHashMap<>();
        capabilities.put("version", "2");
        capabilities.put("window", true);
        Map<String, Object> rendering = new java.util.HashMap<>();
        // 附着观察仍在隔离实验：卸载与异步创建边界未通过真机验收，不向业务广告能力。
        if (!disposed && MizarRouteSurfaceView.supported(mContext)) rendering.put("androidRoutePaintGate", 1);
        capabilities.put("rendering", rendering);
        capabilities.put("editorContext", java.util.Collections.singletonMap("create", !disposed && MizarWebViewOwner.supported() && MizarWebViewOwner.editorAvailable(mContext.getApplicationContext())));
        capabilities.put("backgroundDownload",java.util.Collections.singletonMap("enabled",!disposed&&MizarBackgroundDownload.available(mContext.getApplicationContext())));
        java.util.List<String> operations = new java.util.ArrayList<>(MizarDeviceFragment.OPERATIONS);
        operations.add("getHostAppInfo");
        operations.addAll(java.util.Arrays.asList("getAppInstallCapabilities", "verifyAppPackage", "cancelAppInstall"));
        if (MizarApkInstaller.enabled(mContext.getApplicationContext())) {
            operations.add("installAppPackage");
            if (Build.VERSION.SDK_INT >= 26) operations.add("openAppInstallSettings");
        }
        if (BuildConfig.MIZAR_MODULE_SVGA) operations.add("svgaPlayback");
        if (BuildConfig.MIZAR_MODULE_SVGA) {
            try {
                Class.forName("org.mizar.playground.MizarRustSvga", false, getClass().getClassLoader());
                operations.add("svgaPrepareV1");
            } catch (ClassNotFoundException | LinkageError | SecurityException unavailable) { /* Optional. */ }
        }
        android.app.Activity bundleActivity = ContextUtils.getActivity(mContext);
        if (!disposed && mContext instanceof LynxContext && bundleActivity instanceof MainActivity && !bundleActivity.isDestroyed() && !bundleActivity.isFinishing()) {
            operations.add("exitApp"); if (bundleActivity.isTaskRoot()) operations.add("minimizeApp");
            operations.addAll(MizarAudio.OPERATIONS);
            operations.addAll(java.util.Arrays.asList("nativeRuntimeErrors", "nativePromiseRejections"));
            if (delivery.alive()) operations.add("getRuntimeInfo");
            if (BuildConfig.MIZAR_MODULE_AUDIO) operations.addAll(java.util.Arrays.asList("audioMixWithOthers","recordAudio","audioInterruptionEvents","audioRouteEvents"));
            if(MizarAudio.supportsRecorderPause())operations.add("pauseAudioRecording");
            operations.addAll(MizarVideoPlayer.OPERATIONS);
            operations.addAll(MizarVideoProcessing.OPERATIONS);
            operations.addAll(MizarPhysicalSensors.OPERATIONS);
            operations.addAll(MizarScreenPrivacy.OPERATIONS);
            operations.add("incomingAppLinks"); if (BuildConfig.MIZAR_MODULE_VIDEO_PLAYER) operations.addAll(java.util.Arrays.asList("embeddedVideoPlayer","remoteVideoPlayer","videoEmbeddedFullscreen"));
            operations.addAll(MizarLocalNotifications.OPERATIONS);
        }
        if (bundleActivity instanceof MainActivity && ((MainActivity)bundleActivity).supportsBundleUpdates()) operations.addAll(java.util.Arrays.asList("getBundleUpdateState", "checkBundleUpdate", "applyPendingBundle", "reportBundleBooted"));
        operations.add("setWindowGrey"); operations.add("getWindowGreyState");
        operations.add("request"); operations.add("cancelRequest"); operations.add("requestStream");
        operations.addAll(java.util.Arrays.asList("requestBinary", "configureRequestCookies", "getRequestCookies", "setRequestCookie", "removeRequestCookies"));
        operations.addAll(org.mizar.tasks.AndroidNativeTasks.OPERATIONS);
        operations.addAll(MizarSandboxFiles.OPERATIONS);
        if (!disposed && delivery.alive()) operations.addAll(MizarImageSourceCache.OPERATIONS);
        if (!disposed && mContext instanceof LynxContext && bundleActivity instanceof MainActivity && !bundleActivity.isDestroyed()) { operations.addAll(MizarWindowControls.OPERATIONS); operations.add("subscribeScreenOrientation"); } // Capability marker: exact MizarWindowChanged invalidation protocol, not an invoke action.
        if (!disposed && mContext instanceof LynxContext && bundleActivity instanceof MainActivity && !bundleActivity.isDestroyed()) {
            operations.addAll(MizarWifi.OPERATIONS);
            operations.addAll(MizarMemoryWarning.OPERATIONS);
            operations.addAll(MizarImageCache.OPERATIONS);
            if (delivery.alive()) operations.addAll(MizarClipboardHTML.OPERATIONS);
            if (delivery.alive()) {
                if (screenReaderEvents == null) screenReaderEvents = new MizarScreenReaderEvents(mContext, event -> { if (!disposed && delivery.alive()) sendRuntimeEvent("MizarScreenReaderChanged", event); });
                if (screenReaderEvents.available()) operations.addAll(MizarScreenReaderEvents.OPERATIONS);
            }
            if (BuildConfig.MIZAR_MODULE_IMAGE_PROCESSING) operations.add("getImageCompositionCapabilities");
            if (BuildConfig.MIZAR_MODULE_IMAGE_PROCESSING && MizarImagePixels.OPERATIONS.contains("filterImagePixels"))
                operations.add("composeQrMatrixV1");
            operations.addAll(MizarImagePixels.OPERATIONS);
            operations.addAll(MizarWifiJoin.OPERATIONS);
            if (MizarWifiLocal.supported()) operations.addAll(MizarWifiLocal.OPERATIONS);
            if (MizarWebViewOwner.supported()) operations.addAll(MizarWebViewOwner.OPERATIONS);
        }
        if (!disposed && mContext instanceof LynxContext && bundleActivity instanceof MainActivity && ((MainActivity)bundleActivity).ownedViewport(mContext)!=null) operations.addAll(MizarViewportCapture.OPERATIONS);
        if (!disposed) operations.addAll(MizarCrypto.OPERATIONS);
        if (!disposed) { operations.addAll(MizarCryptoTasks.OPERATIONS); capabilities.put("cryptoTasks",cryptoTasks.capabilities()); }
        if (!disposed && mContext instanceof LynxContext && delivery.alive()) operations.addAll(MizarPerformance.OPERATIONS);
        if (!disposed && MizarSecureStorage.available()) operations.addAll(MizarSecureStorage.OPERATIONS);
        if (mContext instanceof LynxContext) {
            operations.addAll(MizarSocketPolicy.OPERATIONS);
            if (bundleActivity instanceof MainActivity) {
                operations.addAll(MizarAppStateEvents.OPERATIONS);
                android.app.Activity entryActivity = ContextUtils.getActivity(mContext);
                if (entryActivity instanceof MainActivity && ((MainActivity)entryActivity).appEnterEvents().ready()) operations.addAll(MizarAppEnterEvents.OPERATIONS);
                operations.addAll(MizarSystemPreferencesEvents.OPERATIONS);
            }
            operations.addAll(MizarCameraRegistry.OPERATIONS);
            if (MizarFaceDetector.available(mContext.getApplicationContext())) operations.addAll(MizarFaceDetector.OPERATIONS);
            operations.add("onNetworkStatusChange"); operations.add("getLocation"); operations.add("watchLocation");
            operations.add("getLocationState"); operations.add("getLastKnownLocation"); operations.add("reverseGeocode"); operations.add("cancelReverseGeocode");
            operations.add("startPermissionRequestListener"); operations.add("stopPermissionRequestListener");
            operations.add("downloadFile"); operations.add("uploadFile");
            operations.add("uploadFileUniAppAndroidV1");
            operations.addAll(MizarResumableDownload.OPERATIONS);
            operations.addAll(MizarResumableDownload.CHECKPOINT_OPERATIONS);
            if(!disposed&&MizarBackgroundDownload.available(mContext.getApplicationContext()))operations.addAll(MizarBackgroundDownloadPolicy.OPERATIONS);
            if(MizarMapOwner.supported())operations.addAll(MizarMapOwner.OPERATIONS);
        }
        if (android.os.Build.VERSION.SDK_INT < 30) operations.remove("getKeyboardInfo");
        capabilities.put("operations", operations);
        onStorageThread(() -> {
            try {
                MizarMmkvStorage.open(mContext.getApplicationContext());
                capabilities.put("storage", "persistent");
                operations.addAll(java.util.Arrays.asList("inspectStorage", "flushStorage", "clearStorage", "trimStorage", "getStorageBackendInfo"));
                operations.addAll(MizarMmkvStorage.EncryptedOwner.OPERATIONS);
                if(!disposed&&MizarEncryptedStorageMaintenanceNative.available())operations.addAll(MizarEncryptedStorageMaintenance.OPERATIONS);
            }
            catch (RuntimeException error) { capabilities.put("storage", "unavailable"); }
            // Actual invoke registry and protocol revision, not a vendor SDK
            // version or a JS-requested class/selector loading authority.
            java.util.List<String> actual = new java.util.ArrayList<>(new java.util.LinkedHashSet<>(operations));
            capabilities.put("operations", actual);
            Map<String, Object> module = new LinkedHashMap<>();
            module.put("key", "MizarRuntime"); module.put("version", "2"); module.put("scope", "runtime"); module.put("operations", actual);
            Map<String, Object> catalog = new LinkedHashMap<>();
            catalog.put("schema", 1); catalog.put("bridgeVersion", "2"); catalog.put("metadataOnly", true); catalog.put("source", "android-native-registry");
            catalog.put("modules", java.util.Collections.singletonList(module));
            capabilities.put("nativeCatalog", catalog);
            return BridgeResult.success(capabilities);
        }, callback);
    }

    @LynxMethod
    public void invoke(String action, String json, Callback callback) {
        if ("dispose".equals(action)) {
            // Explicit JS disposal while the SDK host is alive has its own
            // success ACK; Pending.close still cancels all other live calls.
            BridgeResult.Once disposedReply = new BridgeResult.Once(result -> deliverCallback(callback, result));
            disposeSystem(); disposedReply.complete(BridgeResult.success(null)); return;
        }
        // Bootstrap-only presentability receipt, intentionally not a business
        // capability flag. The exact current Activity owner settles it after
        // OS/legacy/OTA startup guards are physically removed.
        if ("reportStartupReady".equals(action) || "reportStartupPreview".equals(action)) {
            BridgeResult.Once startupReply = new BridgeResult.Once(result -> deliverCallback(callback, result));
            if (!main.post(() -> {
                android.app.Activity activity = ContextUtils.getActivity(mContext);
                if (disposed || !delivery.alive() || !(mContext instanceof LynxContext) || !(activity instanceof MainActivity) || activity.isFinishing() || activity.isDestroyed()) { startupReply.complete(BridgeResult.failure("CANCELLED", "Startup host is unavailable.")); return; }
                if ("reportStartupPreview".equals(action)) ((MainActivity)activity).invokeStartupPreview(mContext, json, startupReply);
                else ((MainActivity)activity).invokeStartupReady(mContext, json, startupReply);
            })) startupReply.complete(BridgeResult.failure("CANCELLED", "Startup UI queue is unavailable."));
            return;
        }
        if(MizarAudio.OPERATIONS.contains(action)||MizarVideoPlayer.handles(action)||MizarLocalNotifications.handles(action)){
            BridgeResult.Once physical=new BridgeResult.Once(result->deliverCallback(callback,result));
            if(!main.post(()->commonMediaOperation(action,json,physical)))physical.complete(BridgeResult.failure("CANCELLED","Original media UI queue is unavailable."));
            return;
        }
        if (MizarPhysicalSensors.handles(action) || MizarScreenPrivacy.handles(action) || MizarVideoProcessing.handles(action)) {
            BridgeResult.Once physical = new BridgeResult.Once(result -> deliverCallback(callback, result));
            if (!main.post(() -> commonCapabilityOperation(action,json,physical))) physical.complete(BridgeResult.failure("CANCELLED", "Original UI queue unavailable."));
            return;
        }
        // The physical OS operation owns its quota; retiring Pending must not
        // pretend a clipboard write was cancelled or erase the user's clip.
        if (MizarClipboardHTML.handles(action)) {
            BridgeResult.Once physical = new BridgeResult.Once(result -> deliverCallback(callback, result));
            if (!main.post(() -> {
                try {
                    if (disposed || !(mContext instanceof LynxContext) || !delivery.alive()) { physical.complete(BridgeResult.failure("CANCELLED", "Raw HTML clipboard owner retired.")); return; }
                    if (json == null || json.length() > 786560) throw new org.json.JSONException("Invalid bounded HTML clipboard object");
                    org.json.JSONObject args = new org.json.JSONObject(json);
                    if (clipboardHTML == null) clipboardHTML = new MizarClipboardHTML(new MizarClipboardHTML.Host() {
                        public Context context() { return mContext; }
                        public boolean foreground() { android.app.Activity activity = ContextUtils.getActivity(mContext); return !disposed && delivery.alive() && activity instanceof MainActivity && ((MainActivity)activity).isBundleForeground(); }
                    });
                    clipboardHTML.invoke(action, args, physical);
                } catch (org.json.JSONException invalid) { physical.complete(BridgeResult.failure("INVALID_ARGUMENT", "Invalid raw HTML clipboard arguments.")); }
                catch (RuntimeException unknown) { physical.complete(BridgeResult.failure("SYSTEM_ERROR", "Raw HTML clipboard dispatch did not settle.")); }
            })) physical.complete(BridgeResult.failure("CANCELLED", "Original clipboard UI queue unavailable."));
            return;
        }
        // Binary image-source caching owns bounded worker admission and physical
        // completion; no UI-thread filesystem work or generic Pending shortcut.
        if (MizarImageSourceCache.handles(action)) {
            BridgeResult.Once physical = new BridgeResult.Once(result -> deliverCallback(callback, result));
            synchronized (this) {
                if (disposed || !delivery.alive()) { physical.complete(BridgeResult.failure("CANCELLED", "Image-source cache owner retired.")); return; }
                if (imageSourceCache == null) imageSourceCache = new MizarImageSourceCache(mContext, () -> !disposed && delivery.alive(), MizarFrescoEncodedSource::copy);
                imageSourceCache.invoke(action, json, physical);
            }
            return;
        }
        // Exact SDK completion owns cache admission; generic Pending.close
        // must not fabricate completion while the renderer is still clearing.
        if (MizarImageCache.handles(action)) {
            BridgeResult.Once physical = new BridgeResult.Once(result -> deliverCallback(callback, result));
            if (!main.post(() -> {
                try {
                    if (disposed || !(mContext instanceof LynxContext) || !delivery.alive()) { physical.complete(BridgeResult.failure("CANCELLED", "Original renderer cache owner retired.")); return; }
                    if (json == null || json.length() > 4096) throw new org.json.JSONException("Invalid bounded image-cache object");
                    org.json.JSONObject args = new org.json.JSONObject(json);
                    if (imageCache == null) imageCache = new MizarImageCache(() -> !disposed && delivery.alive());
                    imageCache.invoke(action, args, physical);
                } catch (org.json.JSONException invalid) { physical.complete(BridgeResult.failure("INVALID_ARGUMENT", "Invalid renderer cache arguments.")); }
                catch (RuntimeException unknown) { physical.complete(BridgeResult.failure("SYSTEM_ERROR", "Original renderer cache dispatch did not settle.")); }
            })) physical.complete(BridgeResult.failure("CANCELLED", "Original renderer UI queue unavailable."));
            return;
        }
        if (MizarScreenReaderEvents.OPERATIONS.contains(action)) {
            BridgeResult.Once physical = new BridgeResult.Once(result -> deliverCallback(callback, result));
            if (!main.post(() -> {
                // Late stop always uses the exact retained original helper;
                // it cannot register on a replacement runtime after dispose.
                boolean stop = "stopScreenReaderListener".equals(action);
                if (!stop && (disposed || !(mContext instanceof LynxContext) || !delivery.alive())) { physical.complete(BridgeResult.failure("CANCELLED", "Original reader owner retired.")); return; }
                if (screenReaderEvents == null) { physical.complete(BridgeResult.failure("UNSUPPORTED", "Original reader source is absent.")); return; }
                screenReaderEvents.invoke(action, json, physical);
            })) physical.complete(BridgeResult.failure("CANCELLED", "Original reader UI queue unavailable."));
            return;
        }
        // OS job lifetime is separate from Pending/runtime dispose. A start
        // receipt lost to actual SDK retirement is abandoned by exact token.
        if(MizarBackgroundDownloadPolicy.OPERATIONS.contains(action)){
            BridgeResult.Once physical=new BridgeResult.Once(result->{
                if(disposed&&"startBackgroundDownload".equals(action)&&result.get("data") instanceof Map){
                    try{org.json.JSONObject args=new org.json.JSONObject(json);Object token=((Map<?,?>)result.get("data")).get("token");if(token instanceof String)MizarBackgroundDownload.instance(mContext.getApplicationContext()).invoke("abandonBackgroundDownload",new org.json.JSONObject().put("namespace",args.get("namespace")).put("bindingId",args.get("bindingId")).put("token",token).toString(),null,()->true,()->false,new BridgeResult.Once(ignored->{}));}catch(Exception ignored){/* Job's original quota remains held. */}
                }else deliverCallback(callback,result);
            });
            if(!main.post(()->{android.app.Activity activity=ContextUtils.getActivity(mContext);boolean cleanup="abandonBackgroundDownload".equals(action);if(!cleanup&&(disposed||!(mContext instanceof LynxContext)||!(activity instanceof MainActivity)||activity.isDestroyed())){physical.complete(BridgeResult.failure("CANCELLED","Background download caller retired."));return;}
                if("claimBackgroundDownload".equals(action)){if(device==null&&activity instanceof MainActivity&&!activity.isFinishing()){device=new MizarDeviceFragment();activity.getFragmentManager().beginTransaction().add(device,"mizar-system-"+System.identityHashCode(this)).commit();activity.getFragmentManager().executePendingTransactions();}}
                final android.app.Activity host=activity;MizarBackgroundDownload.instance(mContext.getApplicationContext()).invoke(action,json,device,()->!disposed&&delivery.alive(),()->!disposed&&host instanceof MainActivity&&!host.isDestroyed()&&!host.isFinishing()&&((MainActivity)host).isBundleForeground(),physical);
            }))physical.complete(BridgeResult.failure("CANCELLED","Host UI queue is unavailable."));return;
        }
        // New crypto callbacks acknowledge physical OS work/owned cleanup;
        // generic Pending.close must not settle them ahead of that receipt.
        if (MizarCryptoTasks.OPERATIONS.contains(action)) {
            BridgeResult.Once cryptoReply=new BridgeResult.Once(result->deliverCallback(callback,result));
            MizarCryptoTasksWire.invoke(cryptoTasks,action,json,cryptoReply::complete);return;
        }
        // An original physical ACK, not generic Pending.close or public waiting
        // timeout, retires this actual bounded native maintenance admission.
        if(MizarEncryptedStorageMaintenance.OPERATIONS.contains(action)){
            final BridgeResult.Once reply=new BridgeResult.Once(result->deliverCallback(callback,result));
            synchronized(ENCRYPTED_MAINTENANCE_PHYSICAL){if(ENCRYPTED_MAINTENANCE_PHYSICAL.size()>=4){reply.complete(MizarEncryptedStorageMaintenance.failed("RESOURCE_EXHAUSTED",true));return;}ENCRYPTED_MAINTENANCE_PHYSICAL.add(reply);}
            final long entered=System.nanoTime();
            final java.util.function.Consumer<Map<String,Object>> complete=result->{if(Boolean.TRUE.equals(result.get("maintenancePhysicalComplete")))synchronized(ENCRYPTED_MAINTENANCE_PHYSICAL){ENCRYPTED_MAINTENANCE_PHYSICAL.remove(reply);}reply.complete(result);};
            try{STORAGE_IO.execute(()->{if(disposed){complete.accept(MizarEncryptedStorageMaintenance.failed("CANCELLED",true));return;}complete.accept(MizarEncryptedStorageMaintenanceNative.perform(mContext.getApplicationContext(),action,json,entered));});}
            catch(RuntimeException error){complete.accept(MizarEncryptedStorageMaintenance.failed("SYSTEM_ERROR",true));}return;
        }
        // Checkpoint callbacks and exact restored-task release own actual
        // native/FD/claim retirement. Pending.close cannot fabricate that ACK.
        if (MizarResumableDownload.CHECKPOINT_OPERATIONS.contains(action) || "releaseDownloadTask".equals(action)) {
            BridgeResult.Once physicalReply = new BridgeResult.Once(result -> deliverCallback(callback, result));
            if (!main.post(() -> checkpointOperation(action, json, physicalReply))) physicalReply.complete(BridgeResult.failure("CANCELLED", "Host UI thread is unavailable."));
            return;
        }
        if(MizarUploadSnapshots.handles(action)){
            final BridgeResult.Once actual=new BridgeResult.Once(result->deliverCallback(callback,result));
            if(!main.post(()->{
                try{
                    if(json==null||json.length()>4096)throw new org.json.JSONException("Invalid snapshot payload");
                    org.json.JSONObject args=new org.json.JSONObject(json);boolean cleanup="releaseUploadSnapshot".equals(action)||"cancelUploadSnapshotPrepare".equals(action);
                    MizarDeviceFragment original=uploadSnapshotDevice;
                    if(original==null){
                        if(cleanup){if("cancelUploadSnapshotPrepare".equals(action)&&args.length()==1&&args.opt("requestId") instanceof String&&((String)args.opt("requestId")).matches("[A-Za-z0-9._:-]{1,256}"))actual.complete(BridgeResult.success(MizarDeviceFragment.map("requested",true)));else actual.complete(BridgeResult.failure("INVALID_ARGUMENT","No original upload snapshot authority."));return;}
                        android.app.Activity activity=ContextUtils.getActivity(mContext);
                        if(disposed||!(mContext instanceof LynxContext)||!(activity instanceof MainActivity)||activity.isDestroyed()||activity.isFinishing()){actual.complete(BridgeResult.failure("CANCELLED","Original upload source owner ended."));return;}
                        if(device==null){device=new MizarDeviceFragment();activity.getFragmentManager().beginTransaction().add(device,"mizar-system-"+System.identityHashCode(this)).commit();activity.getFragmentManager().executePendingTransactions();}
                        original=device;uploadSnapshotDevice=original;
                    }
                    original.invokeUploadSnapshot(action,args,actual);
                }catch(org.json.JSONException invalid){actual.complete(BridgeResult.failure("INVALID_ARGUMENT","Invalid upload snapshot arguments."));}
                catch(RuntimeException unknown){Map<String,Object> failed=BridgeResult.failure("MEDIA_ERROR","Original snapshot dispatch did not settle.");@SuppressWarnings("unchecked")Map<String,Object> error=(Map<String,Object>)failed.get("error");error.put("physicalPending",true);actual.complete(failed);}
            }))actual.complete(BridgeResult.failure("CANCELLED","Original upload UI queue is unavailable."));
            return;
        }
        if(java.util.Arrays.asList("prepareEditorImage","bindEditorImages","releaseEditorImages").contains(action)){
            final BridgeResult.Once actual=new BridgeResult.Once(result->deliverCallback(callback,result));
            if(!main.post(()->{
                MizarWebViewOwner original=packagedWebView;
                if(original==null){actual.complete(BridgeResult.failure("INVALID_ARGUMENT","No original editor image owner."));return;}
                // The captured asset pool owns real copy/codec/source-FD and
                // deletion settlement, including after logical host dispose.
                original.invoke(action,json,actual);
            }))actual.complete(BridgeResult.failure("CANCELLED","Original editor image queue is unavailable."));
            return;
        }
        // These new owned branches settle only at their original callback. A
        // generic Pending retirement must not manufacture physical completion.
        BridgeResult.Once done = java.util.Arrays.asList("measureText", "reloadWebViewContext", "getVibrationCapabilities", "vibratePattern").contains(action)
            ? new BridgeResult.Once(result -> deliverCallback(callback, result)) : once(callback);
        if(MizarMemoryWarning.OPERATIONS.contains(action)){
            if(!main.post(()->{if(disposed||!(mContext instanceof LynxContext)){done.complete(BridgeResult.failure("CANCELLED","Memory event host unavailable."));return;}if(memoryWarning==null)memoryWarning=new MizarMemoryWarning(mContext,event->{if(!disposed&&delivery.alive())sendRuntimeEvent("MizarMemoryWarning",event);});memoryWarning.invoke(action,json,done);}))done.complete(BridgeResult.failure("CANCELLED","Host UI thread unavailable."));return;
        }
        if (MizarWifi.handles(action) || MizarWebViewOwner.OPERATIONS.contains(action)) {
            if (!main.post(() -> {
                android.app.Activity activity = ContextUtils.getActivity(mContext);
                if (MizarWebViewOwner.OPERATIONS.contains(action) && "closeWebViewContext".equals(action) && packagedWebView != null) { packagedWebView.invoke(action,json,done); return; }
                if (disposed || !(mContext instanceof LynxContext) || !(activity instanceof MainActivity) || activity.isDestroyed()) { done.complete(BridgeResult.failure("CANCELLED","Owned host is unavailable."));return; }
                if (MizarWifi.handles(action)) {
                    if (wifi == null) wifi = new MizarWifi(activity, () -> !disposed && ((MainActivity)activity).isBundleForeground());
                    try { wifi.invoke(action,new org.json.JSONObject(json),done); } catch (org.json.JSONException invalid) { done.complete(BridgeResult.failure("INVALID_ARGUMENT","Invalid Wi-Fi request.")); }
                } else {
                    if (packagedWebView == null) packagedWebView = new MizarWebViewOwner(activity,event -> { if (!disposed && delivery.alive()) sendRuntimeEvent("MizarWebViewContextEvent",event); },()->!disposed&&((MainActivity)activity).isBundleForeground());
                    if(device==null){device=new MizarDeviceFragment();activity.getFragmentManager().beginTransaction().add(device,"mizar-system-"+System.identityHashCode(this)).commit();activity.getFragmentManager().executePendingTransactions();}
                    packagedWebView.setEditorAssets(device.editorAssetPool());
                    packagedWebView.invoke(action,json,done);
                }
            })) done.complete(BridgeResult.failure("CANCELLED","Host UI thread is unavailable."));
            return;
        }
        if (MizarPerformance.handles(action)) {
            if (!main.post(() -> {
                android.app.Activity activity=ContextUtils.getActivity(mContext);
                if(disposed||!delivery.alive()||!(mContext instanceof LynxContext)||!(activity instanceof MainActivity)){done.complete(BridgeResult.failure("CANCELLED","Exact performance host is unavailable."));return;}
                MainActivity host=(MainActivity)activity;
                if(performance==null)performance=new MizarPerformance(()->!disposed&&delivery.alive()&&host.ownedViewport(mContext)!=null,()->!disposed&&host.ownedViewport(mContext)!=null&&host.isBundleForeground(),event->{if(!disposed&&delivery.alive())sendRuntimeEvent("MizarPerformanceFrames",event);});
                performance.invoke(action,json,done);
            })) done.complete(BridgeResult.failure("CANCELLED","Host UI thread is unavailable."));
            return;
        }
        if (MizarWindowControls.OPERATIONS.contains(action)) { if (!main.post(() -> windowControlOperation(action,json,done))) done.complete(BridgeResult.failure("CANCELLED","Host UI thread is unavailable."));return; }
        if (MizarAppControl.OPERATIONS.contains(action)) {
            if (!main.post(() -> appControlOperation(action,json,done))) done.complete(BridgeResult.failure("CANCELLED","Host UI thread is unavailable."));return;
        }
        if ("getAppInstallCapabilities".equals(action)) {
            try {
                ApkInstallPolicy.arguments(action, MizarApkInstaller.parse(json));
                done.complete(disposed ? BridgeResult.failure("CANCELLED", "Runtime disposed.") :
                        BridgeResult.success(MizarApkInstaller.capabilities(mContext.getApplicationContext())));
            } catch (ApkInstallPolicy.Failure failure) { done.complete(BridgeResult.failure(failure.code, failure.getMessage())); }
            return;
        }
        if ("getRuntimeInfo".equals(action)) {
            if (!main.post(() -> {
                android.app.Activity activity = ContextUtils.getActivity(mContext);
                if (disposed || !delivery.alive() || !(mContext instanceof LynxContext) || !(activity instanceof MainActivity)) {
                    done.complete(BridgeResult.failure("CANCELLED", "Runtime engine host is unavailable.")); return;
                }
                ((MainActivity) activity).invokeRuntimeInfo(mContext, json, done);
            })) done.complete(BridgeResult.failure("CANCELLED", "Host UI thread is unavailable."));
            return;
        }
        if ("getHostAppInfo".equals(action)) {
            if (disposed) { done.complete(BridgeResult.failure("CANCELLED", "Runtime disposed.")); return; }
            try {
                STORAGE_IO.execute(() -> {
                    if (disposed) { done.complete(BridgeResult.failure("CANCELLED", "Runtime disposed.")); return; }
                    Map<String, Object> envelope = AppBaseInfo.perform(json, () -> AndroidAppBaseInfo.read(mContext));
                    done.complete(disposed ? BridgeResult.failure("CANCELLED", "Runtime disposed.") : envelope);
                });
            } catch (RuntimeException error) {
                done.complete(BridgeResult.failure("SYSTEM_ERROR", "Application information worker is unavailable."));
            }
            return;
        }
        if(MizarMmkvStorage.EncryptedOwner.OPERATIONS.contains(action)){onStorageThread(()->encryptedStorage.perform(action,json),done);return;}
        if (MizarSecureStorage.OPERATIONS.contains(action)) { onStorageThread(() -> MizarSecureStorage.perform(mContext.getApplicationContext(), action, json), done); return; }
        if (MizarCrypto.OPERATIONS.contains(action)) { onStorageThread(() -> MizarCryptoWire.perform(json), done); return; }
        if (java.util.Arrays.asList("inspectStorage", "flushStorage", "clearStorage", "trimStorage", "getStorageBackendInfo").contains(action)) {
            onStorageThread(() -> {
                try {
                    if (json == null || json.length() > 4096 || !StorageMigration.validJson(json))
                        return BridgeResult.failure("INVALID_ARGUMENT", "Storage arguments must be a bounded JSON object.");
                    org.json.JSONObject object = new org.json.JSONObject(json);
                    Map<String, Object> arguments = new LinkedHashMap<>();
                    java.util.Iterator<String> keys = object.keys();
                    while (keys.hasNext()) { String key = keys.next(); arguments.put(key, object.opt(key)); }
                    return "inspectStorage".equals(action) ? storage.inspect(arguments) : "flushStorage".equals(action) ? storage.flush(arguments) : storage.maintain(action, arguments);
                } catch (org.json.JSONException error) {
                    return BridgeResult.failure("INVALID_ARGUMENT", "Invalid storage inspection arguments.");
                }
            }, done);
            return;
        }
        if (org.mizar.tasks.AndroidNativeTasks.handles(action)) {
            if (disposed) { done.complete(BridgeResult.failure("CANCELLED", "Runtime disposed.")); return; }
            nativeTasks.invoke(action, json, done::complete); return;
        }
        if (MizarSocketPolicy.OPERATIONS.contains(action)) {
            if (disposed) { done.complete(BridgeResult.failure("CANCELLED", "Runtime disposed.")); return; }
            if (!(mContext instanceof LynxContext)) { done.complete(BridgeResult.failure("UNSUPPORTED", "Socket event transport is unavailable.")); return; }
            try { done.complete(sockets.invoke(action, MizarSocketBridge.parse(json))); }
            catch (org.json.JSONException invalid) { done.complete(BridgeResult.failure("INVALID_ARGUMENT", "Invalid WebSocket arguments.")); }
            return;
        }
        if (MizarWifiLocal.handles(action)) {
            if (!main.post(() -> wifiLocalOperation(action, json, done))) done.complete(BridgeResult.failure("CANCELLED", "Host UI thread is unavailable."));
            return;
        }
        if (MizarAppStateEvents.OPERATIONS.contains(action)) {
            if (!main.post(() -> appStateOperation(action, json, done))) done.complete(BridgeResult.failure("CANCELLED", "Host UI thread is unavailable."));
            return;
        }
        if (MizarAppEnterEvents.OPERATIONS.contains(action)) {
            if (!main.post(() -> appEnterOperation(action, json, done))) done.complete(BridgeResult.failure("CANCELLED", "Host UI thread is unavailable."));
            return;
        }
        if (MizarSystemPreferencesEvents.OPERATIONS.contains(action)) {
            if (!main.post(() -> preferenceOperation(action, json, done))) done.complete(BridgeResult.failure("CANCELLED", "Host UI thread is unavailable."));
            return;
        }
        if (java.util.Arrays.asList("request", "requestStream", "cancelRequest", "requestBinary", "configureRequestCookies", "getRequestCookies", "setRequestCookie", "removeRequestCookies").contains(action)) {
            if (disposed) { done.complete(BridgeResult.failure("CANCELLED", "Runtime disposed.")); return; }
            requests.invoke(action, json, done::complete, event -> { if (!disposed) sendRuntimeEvent("MizarRequestStream", event); }); return;
        }
        if (MizarSandboxFiles.handles(action)) {
            try {
                STORAGE_IO.execute(() -> {
                    try { done.complete(disposed ? BridgeResult.failure("CANCELLED", "Runtime disposed.") :
                            MizarSandboxFiles.perform(mContext.getApplicationContext().getFilesDir(), action, json)); }
                    catch (RuntimeException error) { done.complete(BridgeResult.failure("STORAGE_ERROR", "Sandbox directory is unavailable.")); }
                });
            } catch (RuntimeException error) { done.complete(BridgeResult.failure("STORAGE_ERROR", "Sandbox worker is unavailable.")); }
            return;
        }
        boolean posted = main.post(() -> {
            if (disposed) { done.complete(BridgeResult.failure("CANCELLED", "Runtime disposed.")); return; }
            if ("composeSMS".equals(action)) {
                try {
                    if (!MizarSmsPolicy.boundedWire(json) || !StorageMigration.validJson(json)) throw new org.json.JSONException("Invalid SMS compose payload");
                    new org.json.JSONObject(json);
                } catch (org.json.JSONException invalid) { done.complete(BridgeResult.failure("INVALID_ARGUMENT", "SMS compose arguments must be a bounded JSON object.")); return; }
            }
            if ("capturePhoto".equals(action) || "captureVideo".equals(action)) {
                try {
                    if (json == null || json.length() > 4096 || !StorageMigration.validJson(json)) throw new org.json.JSONException("Invalid capture payload");
                    new org.json.JSONObject(json);
                } catch (org.json.JSONException invalid) { done.complete(BridgeResult.failure("INVALID_ARGUMENT", "Capture arguments must be a bounded JSON object.")); return; }
            }
            try {
                if ("startPermissionRequestListener".equals(action) || "stopPermissionRequestListener".equals(action)) {
                    permissionSubscription(action, json, done); return;
                }
                if ("onNetworkStatusChange".equals(action) || "offNetworkStatusChange".equals(action)) {
                    networkSubscription(action, new org.json.JSONObject(json), done);
                    return;
                }
                if (location != null && MizarLocationService.handles(action)) {
                    location.invoke(action, new org.json.JSONObject(json), done); return;
                }
                android.app.Activity activity = ContextUtils.getActivity(mContext);
                if (!(activity instanceof MainActivity) || activity.isFinishing()) throw new IllegalStateException();
                if (java.util.Arrays.asList("getBundleUpdateState", "checkBundleUpdate", "applyPendingBundle", "reportBundleBooted").contains(action)) { ((MainActivity)activity).invokeBundleUpdate(mContext, action, json, done); return; }
                if ("setWindowGrey".equals(action) || "getWindowGreyState".equals(action)) {
                    WindowGreyLayout root = ((MainActivity)activity).windowGreyLayout();
                    if (root == null) { done.complete(BridgeResult.failure("UNSUPPORTED", "Host grayscale compositor is unavailable.")); return; }
                    if ("setWindowGrey".equals(action)) {
                        try {
                            if (json == null || json.length() > 4096) throw new org.json.JSONException("Invalid grey payload");
                            org.json.JSONObject arguments = new org.json.JSONObject(json);
                            if (arguments.length() != 2 || !(arguments.opt("ownerId") instanceof String) || !((String)arguments.opt("ownerId")).matches("[A-Za-z0-9_.:-]{1,160}") || !(arguments.opt("enabled") instanceof Boolean)) throw new org.json.JSONException("Invalid grey payload");
                            root.setOwner(this, arguments.getString("ownerId"), arguments.getBoolean("enabled"));
                        } catch (org.json.JSONException invalid) { done.complete(BridgeResult.failure("INVALID_ARGUMENT", "Invalid grayscale lease.")); return; }
                        catch (IllegalArgumentException exhausted) { done.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "Host grayscale exceeds lease or framebuffer budget.")); return; }
                    }
                    done.complete(BridgeResult.success(MizarDeviceFragment.map("enabled", root.enabled(), "scope", "host-content", "coversVideo", false))); return;
                }
                if (device == null) {
                    device = new MizarDeviceFragment();
                    // FragmentTransaction.commitNow starts at API 24; this host supports API 23.
                    activity.getFragmentManager().beginTransaction().add(device, "mizar-system-" + System.identityHashCode(this)).commit();
                    activity.getFragmentManager().executePendingTransactions();
                }
                if(MizarViewportCapture.handles(action)){
                    if(!(mContext instanceof LynxContext)){done.complete(BridgeResult.failure("UNSUPPORTED","Owned framework viewport is unavailable."));return;}
                    MainActivity host=(MainActivity)activity;
                    if(viewportCapture==null)viewportCapture=new MizarViewportCapture(new MizarViewportCapture.AndroidSource(()->disposed?null:host.ownedViewport(mContext),host::getWindow,()->!disposed&&host.isBundleForeground()),device.viewportFiles());
                    viewportCapture.invoke(action,new org.json.JSONObject(json),done);return;
                }
                if (ApkInstallPolicy.OPERATIONS.contains(action)) {
                    if (apkInstaller == null) apkInstaller = new MizarApkInstaller(activity, device, () -> disposed);
                    apkInstaller.invoke(action, json, done); return;
                }
                if(MizarMapOwner.OPERATIONS.contains(action)){
                    if(mapOwner==null)mapOwner=new MizarMapOwner((MainActivity)activity,(operation,args,result)->{
                        if(location==null)location=new MizarLocationService((MainActivity)activity,permissionResult->{org.json.JSONObject permissionArgs=new org.json.JSONObject();try{permissionArgs.put("name","location");device.invoke("requestPermission",permissionArgs,permissionResult);}catch(org.json.JSONException error){permissionResult.complete(BridgeResult.failure("SYSTEM_ERROR","Location permission failed."));}},event->{if(!disposed)sendRuntimeEvent("MizarLocationChanged",event);});
                        location.invoke(operation,args,result);
                    },mContext instanceof LynxContext&&delivery.alive()?event->{if(!disposed)sendRuntimeEvent("MizarMapContextEvent",event);}:null);
                    mapOwner.invoke(action,json,done);return;
                }
                if (CameraPreviewPolicy.handles(action) || MizarCameraEngine.handles(action)) {
                    if (!(mContext instanceof LynxContext) || !MizarCameraRegistry.claim((LynxContext)mContext, this)) {
                        done.complete(BridgeResult.failure("UNSUPPORTED", "Runtime camera view scope is unavailable.")); return;
                    }
                    MizarCameraRegistry.invoke((LynxContext)mContext, this, device, action, json, done); return;
                }
                if (MizarFaceDetector.handles(action)) {
                    if (faceDetector == null) faceDetector = new MizarFaceDetector(activity, device);
                    faceDetector.invoke(action, json, done); return;
                }
                if (MizarLocationService.handles(action)) {
                    if (!(mContext instanceof LynxContext)) { done.complete(BridgeResult.failure("UNSUPPORTED", "Runtime location events are unavailable.")); return; }
                    location = new MizarLocationService((MainActivity) activity, result -> {
                        org.json.JSONObject args = new org.json.JSONObject();
                        try { args.put("name", "location"); device.invoke("requestPermission", args, result); }
                        catch (org.json.JSONException error) { result.complete(BridgeResult.failure("SYSTEM_ERROR", "Location permission request failed.")); }
                    }, event -> {
                        if (!disposed) sendRuntimeEvent("MizarLocationChanged", event);
                    });
                    location.invoke(action, new org.json.JSONObject(json), done); return;
                }
                if (MizarResumableDownload.OPERATIONS.contains(action)) {
                    if (!(mContext instanceof LynxContext)) { done.complete(BridgeResult.failure("UNSUPPORTED", "Runtime download events are unavailable.")); return; }
                    if (transfers == null) transfers = new MizarTransferService(activity, device, event -> { if (!disposed) sendRuntimeEvent("MizarTransferProgress", event); }, transferBudget);
                    if (downloadTasks == null) downloadTasks = new MizarResumableDownload(device, transfers.downloadClient(), transferBudget, event -> { if (!disposed) sendRuntimeEvent("MizarDownloadTask", event); });
                    downloadTasks.invoke(action, new org.json.JSONObject(json), done); return;
                }
                if (MizarTransferService.handles(action)) {
                    if (!(mContext instanceof LynxContext)) { done.complete(BridgeResult.failure("UNSUPPORTED", "Runtime transfer events are unavailable.")); return; }
                    if (transfers == null) transfers = new MizarTransferService(activity, device, event -> {
                        if (!disposed) sendRuntimeEvent("MizarTransferProgress", event);
                    }, transferBudget);
                    transfers.invoke(action, new org.json.JSONObject(json), done); return;
                }
                device.invoke(action, new org.json.JSONObject(json), done);
            } catch (Exception error) { done.complete(BridgeResult.failure("SYSTEM_ERROR", "Native system operation is unavailable.")); }
        });
        if (!posted) done.complete(BridgeResult.failure("CANCELLED", "Host UI thread is unavailable."));
    }

    private void disposeSystem() {
        disposed = true;
        permissionListeners.close(); // Pure owned registry cleanup cannot depend on a live UI queue.
        requests.close();
        nativeTasks.close();
        cryptoTasks.dispose();
        sockets.close();
        synchronized (this) { if (imageSourceCache != null) imageSourceCache.dispose(); }
        MizarAppStateEvents.Owner stateOwner = appStateOwner;
        if (stateOwner != null) stateOwner.close();
        MizarAppEnterEvents.Owner entryOwner = appEnterOwner;
        if (entryOwner != null) entryOwner.close();
        MizarSystemPreferencesEvents.Owner preferences = preferenceOwner;
        if (preferences != null) preferences.close();
        STORAGE_IO.execute(encryptedStorage::dispose);
        pending.close();
        main.post(() -> {
            android.app.Activity activity = ContextUtils.getActivity(mContext);
            if(audio!=null)audio.dispose();
            if(videoPlayer!=null)videoPlayer.dispose();
            if(physicalSensors!=null)physicalSensors.dispose();if(screenPrivacy!=null)screenPrivacy.dispose();if(videoProcessing!=null)videoProcessing.dispose();
            if(localNotifications!=null)localNotifications.dispose();
            if (activity instanceof MainActivity && ((MainActivity)activity).windowGreyLayout() != null) ((MainActivity)activity).windowGreyLayout().releaseRuntime(this);
            if (mContext instanceof LynxContext) MizarCameraRegistry.dispose((LynxContext)mContext, this);
            if (faceDetector != null) { faceDetector.dispose(); faceDetector = null; }
            if (viewportCapture != null) viewportCapture.dispose();
            if (apkInstaller != null) { apkInstaller.dispose(); apkInstaller = null; }
            networkSubscriptions.clear(); stopNetworkObserver();
            if(mapOwner!=null){mapOwner.dispose();mapOwner=null;}
            if(wifi!=null)wifi.dispose();
            if(wifiLocal!=null)wifiLocal.dispose();
            if(memoryWarning!=null)memoryWarning.dispose();
            if(imageCache!=null)imageCache.dispose();
            if(clipboardHTML!=null)clipboardHTML.dispose();
            if(screenReaderEvents!=null)screenReaderEvents.dispose();
            if(performance!=null)performance.dispose();
            if(packagedWebView!=null)packagedWebView.dispose();
            if(windowControls!=null){windowControls.dispose();windowControls=null;}windowControlActivity=null;
            if (location != null) { location.dispose(); location = null; }
            if (transfers != null) { transfers.dispose(); transfers = null; }
            // Retain this exact engine for late protected cleanup; a retired
            // bridge must not create a replacement engine or ACK unknown files.
            if (downloadTasks != null) downloadTasks.dispose();
            if (device != null) { device.dispose(); if (device.isAdded() && !device.hasPendingDocumentSelection() && !device.hasPendingImagePermission() && !device.hasPendingSystemPermission() && !device.hasPendingWifiJoin()) device.getFragmentManager().beginTransaction().remove(device).commitAllowingStateLoss(); device = null; }
        });
    }

    /** Helpers capture the original managed owner. Late close/cancel never creates
     * a replacement device or borrows files from a new bundle runtime. */
    private void commonMediaOperation(String action,String json,BridgeResult.Once done){
        boolean cleanup="closeAudioContext".equals(action)||"closeVideoPlayer".equals(action)||"cancelLocalNotification".equals(action)||"stopAudioRoutingListener".equals(action);
        try{
            if(json==null||json.length()>8192||!StorageMigration.validJson(json))throw new org.json.JSONException("Invalid bounded media object");
            org.json.JSONObject args=new org.json.JSONObject(json);android.app.Activity activity=ContextUtils.getActivity(mContext);
            if(!cleanup&&(disposed||!delivery.alive()||!(mContext instanceof LynxContext)||!(activity instanceof MainActivity)||activity.isFinishing()||activity.isDestroyed()||!((MainActivity)activity).isBundleForeground())){done.complete(BridgeResult.failure("CANCELLED","Original foreground media owner is unavailable."));return;}
            if(MizarLocalNotifications.handles(action)){
                if(localNotifications==null){if(cleanup){done.complete(BridgeResult.failure("UNSUPPORTED","No original notification owner."));return;}localNotifications=new MizarLocalNotifications(activity,event->{if(!disposed&&delivery.alive())sendRuntimeEvent("MizarLocalNotificationClick",event);});}
                localNotifications.invoke(action,args,done);return;
            }
            if(cleanup){if(MizarAudio.OPERATIONS.contains(action)){if(audio==null)done.complete(BridgeResult.failure("UNSUPPORTED","No original audio owner."));else audio.invoke(action,json,done);}else{if(videoPlayer==null)done.complete(BridgeResult.failure("UNSUPPORTED","No original video owner."));else videoPlayer.invoke(action,args,done);}return;}
            if(device==null){device=new MizarDeviceFragment();activity.getFragmentManager().beginTransaction().add(device,"mizar-system-"+System.identityHashCode(this)).commit();activity.getFragmentManager().executePendingTransactions();}
            final MizarDeviceFragment source=device;final MainActivity host=(MainActivity)activity;
            if(MizarAudio.OPERATIONS.contains(action)){
                if(audio==null)audio=new MizarAudio(mContext,new MizarAudio.Files(){
                    public java.io.File acquire(String id){return source.acquireTransferFile(id);}public void release(String id){source.releaseTransferFile(id);}public java.io.File directory(){return source.ownedDirectory();}
                    public boolean reserve(String id,long bytes){return source.reserveDownload(id,bytes);}public boolean commit(String id,java.io.File file){return source.registerDownload(id,file);}public void discard(String id,java.io.File file){if(!source.discardOwnedPartialSettled(id,file))throw new IllegalStateException("Managed audio cleanup remains pending.");}
                },result->{try{source.invoke("requestPermission",new org.json.JSONObject().put("name","microphone"),new BridgeResult.Once(envelope->{Object data=envelope.get("data");result.accept(data instanceof Map&&"granted".equals(((Map<?,?>)data).get("status")));}));}catch(Exception failed){result.accept(false);}},()->!disposed&&delivery.alive()&&host.isBundleForeground(),event->{if(!disposed&&delivery.alive())sendRuntimeEvent("MizarAudioEvent",event);});
                audio.invoke(action,json,done);return;
            }
            if(videoPlayer==null)videoPlayer=new MizarVideoPlayer(new MizarVideoPlayer.Files(){public android.app.Activity activity(){return host;}public MizarVideoPlayer.Lease acquire(String id){return source.acquireVideoFile(id);}public boolean release(String token){return source.releaseVideoFile(token);}public boolean active(){return !disposed&&delivery.alive()&&host.isBundleForeground();}},(LynxContext)mContext);
            videoPlayer.invoke(action,args,done);
        }catch(org.json.JSONException invalid){done.complete(BridgeResult.failure("INVALID_ARGUMENT","Invalid system media arguments."));}
        catch(RuntimeException failed){done.complete(BridgeResult.failure("SYSTEM_ERROR","System media dispatch could not complete."));}
    }

    private void checkpointOperation(String action, String json, BridgeResult.Once reply) {
        boolean releaseTask = "releaseDownloadTask".equals(action);
        boolean cleanup = releaseTask || "releaseDownloadCheckpoint".equals(action) || "cancelDownloadCheckpointOperation".equals(action);
        try {
            if (json == null || json.length() > 32768 || !StorageMigration.validJson(json)) throw new org.json.JSONException("Invalid bounded checkpoint object");
            org.json.JSONObject args = new org.json.JSONObject(json);
            if (disposed && !cleanup) { reply.complete(BridgeResult.failure("CANCELLED", "Original checkpoint host retired.")); return; }
            if (downloadTasks == null) {
                if (releaseTask) {
                    Object taskId = args.opt("taskId");
                    // Match the original engine's non-coercing ID validation
                    // even when there was never any physical task to retire.
                    if (!(taskId instanceof String) || ((String) taskId).isEmpty() || ((String) taskId).length() > 256) {
                        reply.complete(BridgeResult.failure("INVALID_ARGUMENT", "Invalid original download task id.")); return;
                    }
                    reply.complete(BridgeResult.success(null)); return;
                }
                android.app.Activity activity = ContextUtils.getActivity(mContext);
                if (disposed || !delivery.alive() || !(mContext instanceof LynxContext) || !(activity instanceof MainActivity) || activity.isFinishing() || activity.isDestroyed()) {
                    reply.complete(BridgeResult.failure("CANCELLED", "Original checkpoint host is unavailable.")); return;
                }
                if (device == null) {
                    device = new MizarDeviceFragment();
                    activity.getFragmentManager().beginTransaction().add(device, "mizar-system-" + System.identityHashCode(this)).commit();
                    activity.getFragmentManager().executePendingTransactions();
                }
                if (transfers == null) transfers = new MizarTransferService(activity, device, event -> { if (!disposed) sendRuntimeEvent("MizarTransferProgress", event); }, transferBudget);
                downloadTasks = new MizarResumableDownload(device, transfers.downloadClient(), transferBudget, event -> { if (!disposed) sendRuntimeEvent("MizarDownloadTask", event); });
            }
            if (releaseTask) downloadTasks.invoke(action, args, reply);
            else downloadTasks.invokeCheckpoint(action, args, reply);
        } catch (org.json.JSONException invalid) { reply.complete(BridgeResult.failure("INVALID_ARGUMENT", "Invalid bounded checkpoint arguments.")); }
        catch (Exception failed) { reply.complete(BridgeResult.failure("SYSTEM_ERROR", "Original checkpoint operation could not start.")); }
    }

    private void permissionSubscription(String action, String json, BridgeResult.Once done) {
        try {
            if (!(mContext instanceof LynxContext)) { done.complete(BridgeResult.failure("UNSUPPORTED", "Permission event transport is unavailable.")); return; }
            if (json == null || json.length() > 4096 || !StorageMigration.validJson(json)) throw new org.json.JSONException("Invalid permission listener payload");
            org.json.JSONObject args = new org.json.JSONObject(json);
            if (args.length() != 1 || !(args.opt("subscriptionId") instanceof String) || !PermissionRequestEvents.validId(args.getString("subscriptionId")))
                throw new org.json.JSONException("Invalid permission listener id");
            String id = args.getString("subscriptionId");
            if ("startPermissionRequestListener".equals(action)) { permissionListeners.start(id); done.complete(BridgeResult.success(MizarDeviceFragment.map("subscribed", true))); }
            else { permissionListeners.stop(id); done.complete(BridgeResult.success(MizarDeviceFragment.map("stopped", true))); }
        } catch (PermissionRequestEvents.Failure failure) { done.complete(BridgeResult.failure(failure.code, failure.getMessage())); }
        catch (org.json.JSONException invalid) { done.complete(BridgeResult.failure("INVALID_ARGUMENT", "Invalid permission listener arguments.")); }
        catch (RuntimeException failure) { done.complete(BridgeResult.failure("SYSTEM_ERROR", "Permission event subscription could not change.")); }
    }

    private void appStateOperation(String action, String json, BridgeResult.Once done) {
        if (disposed) { done.complete(BridgeResult.failure("CANCELLED", "Runtime disposed.")); return; }
        if (!(mContext instanceof LynxContext)) { done.complete(BridgeResult.failure("UNSUPPORTED", "Application state events are unavailable.")); return; }
        try {
            if (json == null || json.length() > 4096 || !StorageMigration.validJson(json)) throw new org.json.JSONException("Invalid application state arguments");
            Map<String,Object> args = MizarSocketBridge.parse(json);
            String id=MizarAppStateEvents.arguments(action,args);
            android.app.Activity activity=ContextUtils.getActivity(mContext);
            if (!(activity instanceof MainActivity)) { done.complete(BridgeResult.failure("UNSUPPORTED", "No owned application Activity.")); return; }
            MainActivity host=(MainActivity)activity;
            if ("getAppState".equals(action)) { done.complete(BridgeResult.success(host.appStateEvents().snapshot())); return; }
            if (appStateActivity != null && appStateActivity != host) { done.complete(BridgeResult.failure("UNSUPPORTED", "Application Activity identity changed.")); return; }
            if (appStateOwner == null) {
                appStateActivity=host;
                appStateOwner=host.appStateEvents().owner((owner,subscriptionId,generation,snapshot) -> {
                    // Activity lifecycle and registration execute on main. Keep
                    // exact owner generation and retired-runtime barriers too.
                    if (disposed || !owner.active(subscriptionId,generation) || appStateActivity != host) return;
                    Map<String,Object> event=new LinkedHashMap<>(snapshot);event.put("subscriptionId",subscriptionId);
                    sendRuntimeEvent("MizarAppStateChanged",event);
                });
                // Destruction may retire a lazily attached module concurrently.
                if (disposed) { appStateOwner.close(); done.complete(BridgeResult.failure("CANCELLED", "Runtime disposed.")); return; }
            }
            if ("startAppStateListener".equals(action)) appStateOwner.start(id); else appStateOwner.stop(id);
            done.complete(BridgeResult.success(null));
        } catch (MizarAppStateEvents.Failure failure) { done.complete(BridgeResult.failure(failure.code,failure.getMessage())); }
        catch (org.json.JSONException invalid) { done.complete(BridgeResult.failure("INVALID_ARGUMENT", "Invalid application state arguments.")); }
        catch (RuntimeException failure) { done.complete(BridgeResult.failure("SYSTEM_ERROR", "Application state operation failed.")); }
    }

    private void appEnterOperation(String action, String json, BridgeResult.Once done) {
        if (disposed) { done.complete(BridgeResult.failure("CANCELLED", "Runtime disposed.")); return; }
        if (!(mContext instanceof LynxContext)) { done.complete(BridgeResult.failure("UNSUPPORTED", "Application entry events are unavailable.")); return; }
        try {
            if (json == null || json.length() > 4096 || !StorageMigration.validJson(json)) throw new org.json.JSONException("Invalid entry arguments");
            String id = MizarAppEnterEvents.arguments(action, MizarSocketBridge.parse(json));
            android.app.Activity activity = ContextUtils.getActivity(mContext);
            if (!(activity instanceof MainActivity) || !((MainActivity)activity).appEnterEvents().ready()) { done.complete(BridgeResult.failure("UNSUPPORTED", "No owned application entry source.")); return; }
            MainActivity host = (MainActivity)activity;
            if (action.equals("getLaunchOptions") || action.equals("getEnterOptions")) { done.complete(BridgeResult.success(host.appEnterEvents().snapshot(action.equals("getLaunchOptions")))); return; }
            if (appEnterActivity != null && appEnterActivity != host) { done.complete(BridgeResult.failure("UNSUPPORTED", "Application Activity identity changed.")); return; }
            if (appEnterOwner == null) {
                appEnterActivity = host;
                appEnterOwner = host.appEnterEvents().owner((owner, subscriptionId, generation, receipt) -> {
                    if (disposed || !owner.active(subscriptionId, generation) || appEnterActivity != host) return;
                    Map<String, Object> event = new LinkedHashMap<>(receipt); event.put("subscriptionId", subscriptionId);
                    sendRuntimeEvent("MizarAppEntered", event);
                });
                if (disposed) { appEnterOwner.close(); done.complete(BridgeResult.failure("CANCELLED", "Runtime disposed.")); return; }
            }
            if (action.equals("startAppEnterListener")) appEnterOwner.start(id); else appEnterOwner.stop(id);
            done.complete(BridgeResult.success(null));
        } catch (MizarAppEnterEvents.Failure failure) { done.complete(BridgeResult.failure(failure.code, failure.getMessage())); }
        catch (org.json.JSONException invalid) { done.complete(BridgeResult.failure("INVALID_ARGUMENT", "Invalid application entry arguments.")); }
        catch (RuntimeException failure) { done.complete(BridgeResult.failure("SYSTEM_ERROR", "Application entry operation failed.")); }
    }

    private void preferenceOperation(String action, String json, BridgeResult.Once done) {
        if (disposed) { done.complete(BridgeResult.failure("CANCELLED", "Runtime disposed.")); return; }
        if (!(mContext instanceof LynxContext)) { done.complete(BridgeResult.failure("UNSUPPORTED", "System preference events are unavailable.")); return; }
        try {
            if (json == null || json.length() > 4096 || !StorageMigration.validJson(json)) throw new org.json.JSONException("Invalid system preference arguments");
            String id = MizarSystemPreferencesEvents.arguments(action, MizarSocketBridge.parse(json));
            android.app.Activity activity = ContextUtils.getActivity(mContext);
            if (!(activity instanceof MainActivity)) { done.complete(BridgeResult.failure("UNSUPPORTED", "No owned application Activity.")); return; }
            MainActivity host = (MainActivity)activity;
            if ("getSystemPreferences".equals(action)) { done.complete(BridgeResult.success(host.systemPreferenceEvents().snapshot())); return; }
            if (preferenceActivity != null && preferenceActivity != host) { done.complete(BridgeResult.failure("UNSUPPORTED", "Application Activity identity changed.")); return; }
            if (preferenceOwner == null) {
                preferenceActivity = host;
                preferenceOwner = host.systemPreferenceEvents().owner((owner, subscriptionId, generation, snapshot) -> {
                    if (disposed || !owner.active(subscriptionId, generation) || preferenceActivity != host) return;
                    Map<String, Object> event = new LinkedHashMap<>(snapshot); event.put("subscriptionId", subscriptionId);
                    sendRuntimeEvent("MizarSystemPreferencesChanged", event);
                });
                if (disposed) { preferenceOwner.close(); done.complete(BridgeResult.failure("CANCELLED", "Runtime disposed.")); return; }
            }
            if ("startSystemPreferencesListener".equals(action)) preferenceOwner.start(id); else preferenceOwner.stop(id);
            done.complete(BridgeResult.success(null));
        } catch (MizarSystemPreferencesEvents.Failure failure) { done.complete(BridgeResult.failure(failure.code, failure.getMessage())); }
        catch (org.json.JSONException invalid) { done.complete(BridgeResult.failure("INVALID_ARGUMENT", "Invalid system preference arguments.")); }
        catch (RuntimeException failure) { done.complete(BridgeResult.failure("SYSTEM_ERROR", "System preference operation failed.")); }
    }

    private void networkSubscription(String action, org.json.JSONObject args, BridgeResult.Once done) {
        Object value = args.opt("subscriptionId");
        if (!(value instanceof String) || ((String) value).isEmpty() || ((String) value).length() > 128) {
            done.complete(BridgeResult.failure("INVALID_ARGUMENT", "subscriptionId must contain 1 to 128 characters.")); return;
        }
        String id = (String) value;
        if ("offNetworkStatusChange".equals(action)) {
            networkSubscriptions.remove(id);
            if (networkSubscriptions.isEmpty() && !stopNetworkObserver()) {
                done.complete(BridgeResult.failure("SYSTEM_ERROR", "Network observer could not stop.")); return;
            }
            done.complete(BridgeResult.success(null)); return;
        }
        if (!(mContext instanceof LynxContext)) {
            done.complete(BridgeResult.failure("UNSUPPORTED", "Runtime network events are unavailable.")); return;
        }
        if (networkSubscriptions.containsKey(id)) {
            done.complete(BridgeResult.failure("INVALID_ARGUMENT", "subscriptionId is already active.")); return;
        }
        networkSubscriptions.put(id, null);
        try {
            if (networkSubscriptions.size() == 1) startNetworkObserver();
        } catch (RuntimeException error) {
            networkSubscriptions.remove(id); stopNetworkObserver();
            done.complete(BridgeResult.failure(error instanceof SecurityException ? "PERMISSION_DENIED" : "SYSTEM_ERROR", "Network observer could not start.")); return;
        }
        done.complete(BridgeResult.success(MizarDeviceFragment.map("subscribed", true)));
        if (networkSnapshot != null) emitNetworkSnapshot(id, networkSnapshot);
    }

    private ConnectivityManager connectivity() {
        return (ConnectivityManager) mContext.getApplicationContext().getSystemService(Context.CONNECTIVITY_SERVICE);
    }

    private void startNetworkObserver() {
        if (networkCallback != null || networkReceiver != null) {
            // A failed unregister must never be followed by a second observer.
            if (!stopNetworkObserver()) throw new IllegalStateException("Previous network observer is still stopping");
        }
        ConnectivityManager manager = connectivity();
        if (manager == null) throw new IllegalStateException("Connectivity service unavailable");
        final long generation = ++networkGeneration;
        if (Build.VERSION.SDK_INT >= 24) {
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override public void onAvailable(Network network) {
                    main.post(() -> {
                        if (disposed || generation != networkGeneration) return;
                        if (!network.equals(currentNetwork)) {
                            currentNetwork = network;
                            // Capabilities arrive separately; never infer reachability.
                            publishNetworkSnapshot(MizarDeviceFragment.map("networkType", "unknown", "isConnected", true));
                        }
                    });
                }
                @Override public void onCapabilitiesChanged(Network network, NetworkCapabilities capabilities) {
                    main.post(() -> {
                        if (disposed || generation != networkGeneration) return;
                        currentNetwork = network; publishNetworkSnapshot(networkInfo(capabilities));
                    });
                }
                @Override public void onLost(Network network) {
                    main.post(() -> {
                        if (disposed || generation != networkGeneration || !network.equals(currentNetwork)) return;
                        currentNetwork = null; publishNetworkSnapshot(networkInfo(null));
                    });
                }
            };
            manager.registerDefaultNetworkCallback(networkCallback);
        } else {
            // API 23 lacks registerDefaultNetworkCallback. A dynamically registered
            // CONNECTIVITY_ACTION receiver is the real system compatibility path.
            networkReceiver = new BroadcastReceiver() {
                @Override public void onReceive(Context context, Intent intent) {
                    if (disposed || generation != networkGeneration) return;
                    try { readNetworkSnapshot(); }
                    catch (RuntimeException error) { Log.w("MizarRuntime", "Network snapshot is unavailable."); }
                }
            };
            mContext.getApplicationContext().registerReceiver(networkReceiver, new IntentFilter(ConnectivityManager.CONNECTIVITY_ACTION));
        }
        // Read once after registering, including the initially disconnected case.
        // This is not polling and is not a synchronous read inside NetworkCallback.
        readNetworkSnapshot();
    }

    private void readNetworkSnapshot() {
        ConnectivityManager manager = connectivity();
        currentNetwork = manager.getActiveNetwork();
        publishNetworkSnapshot(networkInfo(manager.getNetworkCapabilities(currentNetwork)));
    }

    private static Map<String, Object> networkInfo(NetworkCapabilities capabilities) {
        String type = capabilities == null ? "none" : capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ? "wifi"
                : capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ? "cellular"
                : capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) ? "ethernet" : "unknown";
        return MizarDeviceFragment.map("networkType", type, "isConnected", capabilities != null);
    }

    private void publishNetworkSnapshot(Map<String, Object> snapshot) {
        if (disposed) return;
        networkSnapshot = snapshot;
        for (String id : new java.util.ArrayList<>(networkSubscriptions.keySet())) emitNetworkSnapshot(id, snapshot);
    }

    private void emitNetworkSnapshot(String id, Map<String, Object> snapshot) {
        if (disposed || !networkSubscriptions.containsKey(id) || snapshot.equals(networkSubscriptions.get(id))) return;
        networkSubscriptions.put(id, snapshot);
        Map<String, Object> event = new LinkedHashMap<>(snapshot); event.put("subscriptionId", id);
        try { sendRuntimeEvent("MizarNetworkStatusChanged", event); }
        catch (RuntimeException error) { Log.w("MizarRuntime", "Network event consumer is unavailable."); }
    }

    private boolean stopNetworkObserver() {
        networkGeneration++;
        if (networkCallback != null) {
            try { connectivity().unregisterNetworkCallback(networkCallback); networkCallback = null; }
            catch (IllegalArgumentException error) { networkCallback = null; }
            catch (RuntimeException error) { Log.w("MizarRuntime", "Network observer could not stop."); }
        }
        if (networkReceiver != null) {
            try { mContext.getApplicationContext().unregisterReceiver(networkReceiver); networkReceiver = null; }
            catch (IllegalArgumentException error) { networkReceiver = null; }
            catch (RuntimeException error) { Log.w("MizarRuntime", "Network receiver could not stop."); }
        }
        currentNetwork = null; networkSnapshot = null;
        return networkCallback == null && networkReceiver == null;
    }

    @Override public void destroy() {
        if (mContext instanceof LynxContext) retireBridgeHost((LynxContext)mContext);
        else delivery.retire();
        disposeSystem();
        super.destroy();
    }

    private void onStorageThread(Supplier<Map<String, Object>> operation, Callback callback) {
        onStorageThread(operation, once(callback));
    }
    private void windowControlOperation(String action,String json,BridgeResult.Once done) {
        if(disposed){done.complete(BridgeResult.failure("CANCELLED","Runtime disposed."));return;}
        try{android.app.Activity current=ContextUtils.getActivity(mContext);if(!(mContext instanceof LynxContext)||!(current instanceof MainActivity)||current.isDestroyed()){done.complete(BridgeResult.failure("UNSUPPORTED","No owned host window."));return;}
            if(windowControlActivity!=null&&windowControlActivity.get()!=current){done.complete(BridgeResult.failure("CANCELLED","Owned host window changed."));return;}
            if(windowControls==null){windowControlActivity=new java.lang.ref.WeakReference<>((MainActivity)current);windowControls=new MizarWindowControls((MainActivity)current);}done.complete(windowControls.perform(action,json));
        }catch(RuntimeException error){done.complete(BridgeResult.failure("SYSTEM_ERROR","Owned window control did not complete."));}
    }
    private void appControlOperation(String action,String json,BridgeResult.Once done) {
        if(disposed){done.complete(BridgeResult.failure("CANCELLED","Runtime disposed."));return;}
        Map<String,Object> args=new LinkedHashMap<>();
        try {if(json==null||json.length()>256||!StorageMigration.validJson(json))throw new org.json.JSONException("Invalid empty request");org.json.JSONObject input=new org.json.JSONObject(json);if(input.length()!=0)throw new org.json.JSONException("Invalid empty request");}
        catch(org.json.JSONException error){done.complete(BridgeResult.failure("INVALID_ARGUMENT","Application lifecycle request accepts an empty object only."));return;}
        android.app.Activity current=ContextUtils.getActivity(mContext);
        if(!(mContext instanceof LynxContext)||!(current instanceof MainActivity)){done.complete(BridgeResult.failure("UNSUPPORTED","No owned host Activity."));return;}
        final MainActivity activity=(MainActivity)current;
        done.complete(MizarAppControl.perform(action,args,new MizarAppControl.ActivityPort(){
            public boolean foreground(){return activity.isBundleForeground();}
            public boolean alive(){return !disposed&&!activity.isDestroyed()&&!activity.isFinishing();}
            public boolean taskRoot(){return activity.isTaskRoot();}
            public void requestExit(){activity.finishAndRemoveTask();}
            public boolean requestMinimize(){return activity.moveTaskToBack(false);}
        }));
    }
    private void commonCapabilityOperation(String action,String json,BridgeResult.Once done) {
        try {
            if(json==null||json.length()>8192)throw new org.json.JSONException("Bounded operation required");
            org.json.JSONObject args=new org.json.JSONObject(json);
            boolean cleanup=action.equals("stopSensorListener")||action.equals("stopScreenPrivacyListener")||action.equals("configureBackgroundPrivacyMask")&&Boolean.FALSE.equals(args.opt("enabled"))||action.equals("cancelVideoProcessing");
            android.app.Activity activity=ContextUtils.getActivity(mContext);
            if(!cleanup&&(disposed||!delivery.alive()||!(activity instanceof MainActivity)||activity.isDestroyed()||activity.isFinishing())){done.complete(BridgeResult.failure("CANCELLED","Original host retired."));return;}
            if(MizarPhysicalSensors.handles(action)){
                if(physicalSensors==null){if(cleanup){done.complete(BridgeResult.failure("UNSUPPORTED","No original sensor owner."));return;}MainActivity host=(MainActivity)activity;physicalSensors=new MizarPhysicalSensors(host,host::isBundleForeground,event->{if(!disposed&&delivery.alive())sendRuntimeEvent("MizarSensorEvent",event);});}
                physicalSensors.invoke(action,args,done);return;
            }
            if(MizarScreenPrivacy.handles(action)){
                if(screenPrivacy==null){if(cleanup){done.complete(BridgeResult.failure("UNSUPPORTED","No original privacy owner."));return;}MainActivity host=(MainActivity)activity;screenPrivacy=new MizarScreenPrivacy(host,host::isBundleForeground,event->{if(!disposed&&delivery.alive())sendRuntimeEvent("MizarScreenPrivacyEvent",event);});}
                screenPrivacy.invoke(action,args,done);return;
            }
            if(videoProcessing==null){if(cleanup){done.complete(BridgeResult.failure("UNSUPPORTED","No original video processor."));return;}if(device==null){device=new MizarDeviceFragment();activity.getFragmentManager().beginTransaction().add(device,"mizar-system-"+System.identityHashCode(this)).commit();activity.getFragmentManager().executePendingTransactions();}videoProcessing=new MizarVideoProcessing(device.videoProcessingFiles());}
            videoProcessing.invoke(action,args,done);
        } catch(org.json.JSONException invalid){done.complete(BridgeResult.failure("INVALID_ARGUMENT","Invalid capability operation."));}
        catch(RuntimeException failure){done.complete(BridgeResult.failure("SYSTEM_ERROR","Capability operation did not complete."));}
    }
    private void wifiLocalOperation(String action,String json,BridgeResult.Once done) {
        if(disposed){done.complete(BridgeResult.failure("CANCELLED","Runtime disposed."));return;}
        android.app.Activity current=ContextUtils.getActivity(mContext);
        if(!(mContext instanceof LynxContext)||!(current instanceof MainActivity)||current.isDestroyed()||current.isFinishing()||!delivery.alive()){done.complete(BridgeResult.failure("UNSUPPORTED","No owned Wi-Fi host."));return;}
        final MainActivity activity=(MainActivity)current;
        try{
            Map<String,Object> input=MizarSocketBridge.parse(json);
            if(wifiLocal==null)wifiLocal=new MizarWifiLocal(activity,activity::isBundleForeground,()->!disposed&&delivery.alive(),work->{if(!main.post(work))throw new IllegalStateException();},event->sendRuntimeEvent("MizarSocketEvent",event));
            wifiLocal.invoke(action,input,done);
        }catch(org.json.JSONException invalid){done.complete(BridgeResult.failure("INVALID_ARGUMENT","Invalid app-local Wi-Fi fields."));}
        catch(RuntimeException error){done.complete(BridgeResult.failure("NETWORK_ERROR","App-local Wi-Fi operation did not complete."));}
    }

    private void onStorageThread(Supplier<Map<String, Object>> operation, BridgeResult.Once result) {
        try {
            STORAGE_IO.execute(() -> {
                if (disposed) { result.complete(BridgeResult.failure("CANCELLED", "Runtime disposed.")); return; }
                Map<String, Object> envelope;
                try {
                    envelope = operation.get();
                } catch (RuntimeException error) {
                    envelope = BridgeResult.failure("STORAGE_ERROR", "Persistent storage operation failed.");
                }
                result.complete(disposed ? BridgeResult.failure("CANCELLED", "Runtime disposed.") : envelope);
            });
        } catch (RuntimeException error) {
            result.complete(BridgeResult.failure("STORAGE_ERROR", "Persistent storage worker is unavailable."));
        }
    }

    private BridgeResult.Once once(Callback callback) {
        return pending.track(result -> deliverCallback(callback, result));
    }
    private void deliverCallback(Callback callback, Map<String, Object> result) {
        if (!delivery.alive()) return;
        JavaOnlyMap envelope = toLynxMap(result);
        delivery.run(() -> {
            // Invocation exceptions are not reclassified into a second callback.
            try {
                callback.invoke(envelope);
            } catch (RuntimeException error) {
                Log.w("MizarRuntime", "Native callback consumer is unavailable.");
            }
        });
    }
    private void sendRuntimeEvent(String event, Map<String, Object> payload) {
        if (disposed || !(mContext instanceof LynxContext) || !delivery.alive()) return;
        com.lynx.react.bridge.JavaOnlyArray args = com.lynx.react.bridge.JavaOnlyArray.of(toLynxMap(payload));
        delivery.run(() -> ((LynxContext)mContext).sendGlobalEvent(event, args));
    }

    @SuppressWarnings("unchecked")
    private static JavaOnlyMap toLynxMap(Map<String, Object> source) {
        return BridgeValues.toMap(source);
    }
    @SuppressWarnings("unchecked")
    private static com.lynx.react.bridge.JavaOnlyArray toLynxArray(java.util.List<?> source) {
        return BridgeValues.toArray(source);
    }
}
