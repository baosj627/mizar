package org.mizar.playground;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.BitmapFactory;
import android.net.*;
import android.os.*;
import android.provider.MediaStore;
import android.provider.Settings;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.*;
import org.json.*;
import java.io.*;
import java.net.URL;
import java.util.*;
import java.util.concurrent.*;

/** Activity-owned system UI. No commerce endpoints, SDK accounts or broad file access. */
public final class MizarDeviceFragment extends Fragment {
    interface FileHasher {
        Map<String,Object> hash(File file, java.util.function.BooleanSupplier cancelled) throws Exception;
        int transformOwned(int op, String[] sources, String target, int maxBytes, java.util.function.BooleanSupplier cancelled);
    }
    private static Class<? extends FileHasher> fileHasher() {
        try {
            return Class.forName("org.mizar.playground.MizarRustFile", false,
                    MizarDeviceFragment.class.getClassLoader()).asSubclass(FileHasher.class);
        } catch (ClassNotFoundException | ClassCastException | SecurityException | LinkageError absent) {
            return null;
        }
    }
    // Optional libraries: capability discovery does not require a new base.
    private static boolean loadCalculation(String library) {
        try { System.loadLibrary(library); return true; }
        catch (LinkageError | SecurityException unavailable) { return false; }
    }
    private static native String decimalBatch(String input);
    private static native String geoBatch(String input);
    private final java.util.concurrent.atomic.AtomicBoolean calculating = new java.util.concurrent.atomic.AtomicBoolean();

    private void calculate(String action, JSONObject args, BridgeResult.Once reply) {
        Object raw = args.opt("input");
        if (!OPERATIONS.contains(action) || !(raw instanceof String) || ((String) raw).length() > 131072
                || !calculating.compareAndSet(false, true)) {
            reply.complete(BridgeResult.success(null));
            return;
        }
        try {
            io.execute(() -> {
                String result = null;
                try {
                    result = action.equals("decimalBatch") ? decimalBatch((String) raw) : geoBatch((String) raw);
                } catch (LinkageError unavailable) {
                    // Compatibility: old/missing JNI falls back to the portable implementation.
                } finally { calculating.set(false); }
                final String value = result;
                main.post(() -> reply.complete(BridgeResult.success(disposed ? null : value)));
            });
        } catch (java.util.concurrent.RejectedExecutionException rejected) {
            calculating.set(false);
            reply.complete(BridgeResult.success(null));
        }
    }
    private static final Class<? extends FileHasher> HASHER = fileHasher();
    private final java.util.concurrent.atomic.AtomicBoolean hashing = new java.util.concurrent.atomic.AtomicBoolean();
    static final List<String> OPERATIONS = new ArrayList<>(Arrays.asList("measureText", "getVibrationCapabilities", "vibratePattern", "getFontCapabilities", "loadFontFace", "getDeviceInfo", "getSystemInfo", "getNetworkType",
        "setClipboardData", "getClipboardData", "getClipboardTypes", "getClipboardImage", "setClipboardImage", "getAppLauncherCapabilities", "canOpenApp", "launchApp", "checkPermission", "getPermissionCapabilities", "requestPermission", "openAppSettings",
        "openURL", "makePhoneCall", "composeEmail", "composeSMS", "openSystemSettings", "getBatteryInfo", "setKeepScreenOn",
        "getHapticCapabilities", "vibrateShort", "vibrateLong", "vibrate", "selectionFeedback", "notificationFeedback", "getScreenBrightness", "setScreenBrightness", "restoreScreenBrightness", "getAccessibilityInfo", "announceForAccessibility",
        "chooseMedia", "capturePhoto", "captureVideo", "chooseFile", "readManagedFile", "writeManagedFile", "prepareUploadSnapshot", "readUploadSnapshot", "releaseUploadSnapshot", "cancelUploadSnapshotPrepare", "getAppDirectories", "resolveManagedFile", "openDocument", "share", "cancelDocumentShare", "exportManagedFile", "chooseFileAccess", "cancelFileAccess", "listFileAccess", "importFileAccess", "releaseFileAccess", "scanCode", "cancelCapture", "getImageInfo", "compressImage", "cropImage", "scanImage", "saveImageToPhotosAlbum", "saveVideoToPhotosAlbum", "cancelAlbumSave", "composeImage", "cancelImageProcess", "previewImage", "closePreviewImage", "releaseMedia", "releaseFiles", "hideKeyboard", "getKeyboardInfo"));
    static {
        OPERATIONS.addAll(MizarMapNavigation.OPERATIONS);
        if (loadCalculation("mizar_decimal")) OPERATIONS.add("decimalBatch");
        if (loadCalculation("mizar_geo")) OPERATIONS.add("geoBatch");
        if (HASHER != null) OPERATIONS.add("hashManagedFile");
        if (HASHER != null) OPERATIONS.add("transformManagedFile");
        if (!BuildConfig.MIZAR_MODULE_CAMERA) OPERATIONS.removeAll(Arrays.asList("capturePhoto", "captureVideo"));
        if (!BuildConfig.MIZAR_MODULE_SCAN) OPERATIONS.removeAll(Arrays.asList("scanCode", "scanImage"));
        if (!BuildConfig.MIZAR_MODULE_IMAGE_PROCESSING) OPERATIONS.removeAll(Arrays.asList("compressImage", "cropImage", "composeImage"));
        if (!BuildConfig.MIZAR_MODULE_CAMERA && !BuildConfig.MIZAR_MODULE_SCAN) OPERATIONS.remove("cancelCapture");
    }
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Map<String, File> files = new ConcurrentHashMap<>();
    private final Set<String> held = new HashSet<>();
    private final Set<String> deferredRelease = new HashSet<>();
    private final Map<String, Integer> transferLeases = new HashMap<>();
    private static final class CheckpointPartialLease { final String resource; boolean decremented; CheckpointPartialLease(String resource) { this.resource = resource; } }
    private final Map<String, CheckpointPartialLease> checkpointPartialLeases = new HashMap<>();
    private final LinkedHashSet<String> retiredCheckpointPartialLeases = new LinkedHashSet<>();
    private final Map<String, Long> reservations = new HashMap<>();
    private ManagedMediaStore.Owner mediaOwner;
    private boolean mediaInitializationFailed;
    synchronized File ownedDirectory() {
        if(mediaOwner==null&&!mediaInitializationFailed){
            Context context=imageContext();
            try{if(context==null)throw new IOException("Media host unavailable");mediaOwner=MizarManagedMedia.owner(context.getCacheDir());}
            catch(IOException failure){mediaInitializationFailed=true;}
        }
        if(mediaOwner==null)throw new IllegalStateException("Managed media cache is unavailable.");
        return mediaOwner.directory();
    }
    private BridgeResult.Once pending;
    private String permissionName;
    private CapturePermissionLease.Request permissionRequest;
    private PermissionRequestEvents.Request permissionEvent;
    private MizarPermissionPurposeRequest permissionPurpose;
    private int selectionLimit = 1;
    private volatile boolean disposed;
    private Dialog preview;
    private boolean previewClosing,previewEndAcknowledged;
    private final List<BridgeResult.Once> previewCloseReplies=new ArrayList<>();
    private MizarAlbumSave albumSave;
    private MizarCaptureService capture;
    private MizarImageProcessor images;
    private MizarImagePixels imagePixels;
    private MizarUploadSnapshots uploadSnapshots;
    private MizarEditorAssets editorAssets;
    private MizarWifiJoin wifiJoin;
    private MizarClipboardImage clipboardImages;
    private MizarAppLauncher appLauncher;
    private MizarMapNavigation mapNavigation;
    private MizarFontFace fontFace;
    private static final class FontLeaseRecord {final String id;boolean decremented;FontLeaseRecord(String id){this.id=id;}}
    private final Map<String,FontLeaseRecord> fontLeases=new HashMap<>();
    private MizarSystemActions systemActions;
    private MizarDocumentAccess documentAccess;
    private MizarDocumentShare documentShare;
    private AlbumSelection album;
    interface ImageSavePermission { void complete(String error); }
    private ImageSavePermission imageSavePermission;
    private CapturePermissionLease.Request imagePermissionRequest;
    private PermissionRequestEvents.Request imagePermissionEvent;
    private MizarPermissionPurposeRequest imagePermissionPurpose;
    private Runnable albumPermissionCompletion;
    Context imageContext() { return getActivity() == null ? null : getActivity().getApplicationContext(); }
    boolean hasPendingImagePermission() { return imagePermissionRequest != null; }
    boolean hasPendingSystemPermission() { return permissionRequest != null; }
    boolean hasPendingWifiJoin(){return wifiJoin!=null&&wifiJoin.pendingSystemUI();}
    void requestImageSavePermission(ImageSavePermission reply) {
        requestImageSavePermission(reply, () -> true);
    }
    void requestImageSavePermission(ImageSavePermission reply, java.util.function.BooleanSupplier ownerActive) {
        Activity activity = getActivity();
        if (disposed || activity == null || activity.isFinishing() || !ownerActive.getAsBoolean()) { reply.complete("CANCELLED"); return; }
        String write = Manifest.permission.WRITE_EXTERNAL_STORAGE;
        if (activity.checkSelfPermission(write) == PackageManager.PERMISSION_GRANTED) { reply.complete(null); return; }
        boolean unavailable;
        try { unavailable = !declaredPermissions().contains(write) || revokedByPolicy(activity, write); }
        catch (RuntimeException error) { reply.complete("SYSTEM_ERROR"); return; }
        if (unavailable) { reply.complete("UNSUPPORTED"); return; }
        if (pending != null || imagePermissionRequest != null || permissionRequest != null) { reply.complete("RESOURCE_EXHAUSTED"); return; }
        CapturePermissionLease.Request request = new CapturePermissionLease.Request(new BridgeResult.Once(result -> {
            Object failure = result.get("error"); reply.complete(failure instanceof Map ? String.valueOf(((Map<?, ?>)failure).get("code")) : null);
        }), () -> {Runnable completion=albumPermissionCompletion;albumPermissionCompletion=null;if(completion!=null)completion.run();});
        if (!request.claimOs()) { request.nativeResult(BridgeResult.failure("RESOURCE_EXHAUSTED", "Another OS permission request is active.")); return; }
        imageSavePermission = reply; imagePermissionRequest = request;
        try {
            String[] permissions = new String[]{write};
            imagePermissionEvent = PermissionRequestEvents.HUB.begin(permissions, mayConfirm(activity, permissions));
            PermissionRequestEvents.Request event = imagePermissionEvent;
            imagePermissionPurpose = new MizarPermissionPurposeRequest(
                new MizarPermissionPurposeBanner(activity, permissions, current -> !disposed && getActivity() == current && isAdded() && imagePermissionRequest == request && ownerActive.getAsBoolean()),
                () -> {
                    requestPermissions(permissions, 713);
                    event.dispatched(); main.post(event::confirm);
                    try { rememberRequested(activity, permissions); }
                    catch (RuntimeException ignored) { /* Metadata failure cannot end an already-dispatched OS lease. */ }
                }, error -> permissionDispatchFailed(713, request, error));
            imagePermissionPurpose.start();
        }
        catch (RuntimeException error) { permissionDispatchFailed(713, request, error); }
    }
    private void requestAlbumSavePermission(MizarAlbumSave.Permission reply){
        requestAlbumSavePermission(reply, () -> true);
    }
    private void requestAlbumSavePermission(MizarAlbumSave.Permission reply, java.util.function.BooleanSupplier ownerActive){
        requestImageSavePermission(error->{
            // Old image callers keep their logical-cancel contract. This video
            // owner waits the same permission lease's real OS end before its
            // worker can release the source and physical album-save slot.
            if(imagePermissionRequest!=null&&imagePermissionRequest.pending())albumPermissionCompletion=()->reply.complete(error);else reply.complete(error);
        }, ownerActive);
    }
    private final Handler main = new Handler(Looper.getMainLooper());
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        // Headless and never in the back stack. The same OS request/Fragment mWho
        // must survive recreation so Activity.findFragmentByWho routes the real result.
        setRetainInstance(true);
    }
    @Override public void onAttach(Context context) {
        super.onAttach(context);
        // A retained, disposed old owner may reattach only to receive its OS result.
        // Do not revive its business module; remove it when physical work is really idle.
        main.post(this::removeDisposedWhenIdle);
    }
    @Override public void onDetach() {
        Activity activity = getActivity();
        if (activity != null && activity.isChangingConfigurations()) dispose();
        detachPermissionPurpose();
        super.onDetach();
    }
    private static final class AlbumSelection {
        final String id; final int limit; final BridgeResult.Once reply;
        boolean document; boolean copying; long maxBytes; Set<String> extensions = new HashSet<>();
        volatile boolean cancelled; Runnable expire;
        AlbumSelection(String id, int limit, BridgeResult.Once reply) { this.id = id; this.limit = limit; this.reply = reply; }
    }
    static Map<String, Object> map(Object... pairs) {
        Map<String, Object> result = new LinkedHashMap<>();
        for (int i = 0; i < pairs.length; i += 2) result.put((String) pairs[i], pairs[i + 1]);
        return result;
    }
    private MizarImagePixels.Files pixelFilePort(){return new MizarImagePixels.Files(){
        public boolean active(){return !disposed&&getActivity() instanceof MainActivity&&((MainActivity)getActivity()).isBundleForeground();}
        public MizarImagePixels.Lease acquire(String id){MizarFontFace.Lease lease=acquireFontFile(id);return lease==null?null:new MizarImagePixels.Lease(lease.token,lease.file);}
        public boolean release(String token){return releaseFontLease(token);}
        public File directory(){return ownedDirectory();}public boolean reserve(String id,long maximum){return reserveDownload(id,maximum);}
        public boolean commit(String id,File file){return registerDownload(id,file);}public boolean discard(String id,File file){return discardOwnedPartialSettled(id,file);}
        public String uri(File file){return Uri.fromFile(file).toString();}
    };}
    MizarVideoProcessing.Files videoProcessingFiles(){final MizarImagePixels.Files pool=pixelFilePort();return new MizarVideoProcessing.Files(){
        public boolean active(){return pool.active();}public MizarVideoProcessing.Lease acquire(String id){MizarImagePixels.Lease lease=pool.acquire(id);return lease==null?null:new MizarVideoProcessing.Lease(lease.token,lease.file);}public boolean release(String token){return pool.release(token);}
        public File directory(){return pool.directory();}public boolean reserve(String id,long maximum){return pool.reserve(id,maximum);}public boolean commit(String id,File file){return pool.commit(id,file);}public boolean discard(String id,File file){return pool.discard(id,file);}public String uri(File file){return pool.uri(file);}
    };}
    MizarEditorAssets editorAssetPool(){if(editorAssets==null)editorAssets=new MizarEditorAssets(pixelFilePort());return editorAssets;}
    void invokeUploadSnapshot(String action,JSONObject args,BridgeResult.Once done){
        boolean cleanup="releaseUploadSnapshot".equals(action)||"cancelUploadSnapshotPrepare".equals(action);
        if(uploadSnapshots==null){
            if(cleanup){if("cancelUploadSnapshotPrepare".equals(action)&&args.length()==1&&args.opt("requestId") instanceof String&&((String)args.opt("requestId")).matches("[A-Za-z0-9._:-]{1,256}"))done.complete(BridgeResult.success(map("requested",true)));else done.complete(BridgeResult.failure("INVALID_ARGUMENT","No original upload snapshot authority."));return;}
            Context context=imageContext();if(disposed||context==null){done.complete(BridgeResult.failure("CANCELLED","Original upload source owner ended."));return;}
            try{uploadSnapshots=new MizarUploadSnapshots(context.getCacheDir(),new MizarUploadSnapshots.Files(){
                public boolean active(){return !disposed&&getActivity()!=null&&!getActivity().isDestroyed();}
                public MizarUploadSnapshots.Lease acquire(String id){MizarFontFace.Lease lease=acquireFontFile(id);return lease==null?null:new MizarUploadSnapshots.Lease(lease.token,lease.file);}
                public boolean release(String token){return releaseFontLease(token);}
            });}catch(IOException failed){done.complete(BridgeResult.failure("MEDIA_ERROR","Original managed upload snapshot owner unavailable."));return;}
        }
        // This exact original helper stays reachable after Fragment teardown;
        // generic Pending/dispose must not invent a physical cleanup ACK.
        uploadSnapshots.invoke(action,args,done);
    }
    void invoke(String action, JSONObject args, BridgeResult.Once done) {
        if ("dispose".equals(action)) { dispose(); done.complete(BridgeResult.success(null)); return; }
        if ("cancelMapNavigation".equals(action)) {
            if (mapNavigation == null) MizarMapNavigation.cancelWithoutOwner(args, done);
            else mapNavigation.invoke(action, args, done);
            return;
        }
        if(MizarUploadSnapshots.handles(action)){invokeUploadSnapshot(action,args,done);return;}
        Activity a = getActivity();
        if (disposed || a == null || a.isFinishing()) { done.complete(BridgeResult.failure("CANCELLED", "Host is no longer active.")); return; }
        try {
            if(MizarWifiJoin.handles(action)){
                if(wifiJoin==null)wifiJoin=new MizarWifiJoin(a,()->!disposed&&getActivity()==a&&a instanceof MainActivity&&((MainActivity)a).isBundleForeground(),()->!disposed&&getActivity()==a,(intent,requestCode)->startActivityForResult(intent,requestCode));
                wifiJoin.invoke(action,args,done);return;
            }
            if(MizarImagePixels.handles(action)){
                if(imagePixels==null)imagePixels=new MizarImagePixels(pixelFilePort());imagePixels.invoke(action,args,done);return;
            }
            if(MizarMapNavigation.handles(action)){
                if(mapNavigation==null)mapNavigation=new MizarMapNavigation(a,()->!disposed&&getActivity()==a&&a instanceof MainActivity&&((MainActivity)a).isBundleForeground());
                mapNavigation.invoke(action,args,done);return;
            }
            if(MizarAppLauncher.handles(action)){
                if(appLauncher==null)appLauncher=new MizarAppLauncher(a,()->!disposed&&getActivity()==a&&a instanceof MainActivity&&((MainActivity)a).isBundleForeground());
                appLauncher.invoke(action,args,done);return;
            }
            if(MizarFontFace.handles(action)){
                if(fontFace==null){final Context application=a.getApplicationContext();fontFace=new MizarFontFace(new MizarFontFace.Files(){
                    public Context context(){return application;}public boolean active(){return !disposed&&getActivity()==a&&a instanceof MainActivity&&((MainActivity)a).isBundleForeground();}
                    public MizarFontFace.Lease acquire(String id){return acquireFontFile(id);}public boolean release(String token){return releaseFontLease(token);}
                });}fontFace.invoke(action,args,done);return;
            }
            if(MizarAlbumSave.handles(action)){
                if(albumSave==null)albumSave=new MizarAlbumSave(new MizarAlbumSave.Host(){
                    public boolean foreground(){return !disposed&&getActivity() instanceof MainActivity&&((MainActivity)getActivity()).isBundleForeground();}
                    public Context context(){return imageContext();}public File directory(){return ownedDirectory();}
                    public void permission(MizarAlbumSave.Permission reply){requestAlbumSavePermission(reply);}
                    public void permission(MizarAlbumSave.Permission reply,java.util.function.BooleanSupplier ownerActive){requestAlbumSavePermission(reply,ownerActive);}
                    public MizarAlbumSave.Lease acquire(String id){File source=acquireTransferFile(id);if(source==null)return null;return new MizarAlbumSave.Lease(){boolean decremented;public File file(){return source;}public boolean release(){synchronized(MizarDeviceFragment.this){if(!decremented){Integer count=transferLeases.get(id);if(count==null||count<1)return false;if(count==1)transferLeases.remove(id);else transferLeases.put(id,count-1);decremented=true;}return !deferredRelease.contains(id)||held.contains(id)||transferLeases.containsKey(id)||MizarDeviceFragment.this.release(id);}}};}
                });albumSave.invoke(action,args,done);return;
            }
            if(MizarFileLocations.handles(action)){
                Context context=a.getApplicationContext();
                done.complete(MizarFileLocations.perform(action,args,context.getFilesDir(),context.getCacheDir(),new MizarFileLocations.Files(){
                    public boolean active(){return !disposed&&getActivity()!=null&&!getActivity().isDestroyed();}
                    public File acquire(String id){return acquireTransferFile(id);}public void release(String id){releaseTransferFile(id);}public File directory(){return ownedDirectory();}
                }));return;
            }
            if(MizarClipboardImage.handles(action)){
                if(clipboardImages==null)clipboardImages=new MizarClipboardImage(new MizarClipboardImage.Host(){
                    public Context context(){return imageContext();}public boolean foreground(){return !disposed&&getActivity() instanceof MainActivity&&((MainActivity)getActivity()).isBundleForeground();}
                    public File acquire(String id){return acquireTransferFile(id);}public void release(String id){releaseTransferFile(id);}public void retire(String id){if(!MizarDeviceFragment.this.release(id))throw new IllegalStateException("Managed cleanup remains pending.");}
                    public MizarManagedFileWriter.Files writer(){return new MizarManagedFileWriter.Files(){public boolean active(){return foreground();}public File directory(){return ownedDirectory();}public boolean reserve(String id,long bytes){return reserveDownload(id,bytes);}public boolean commit(String id,File file){return registerDownload(id,file);}public void discard(String id,File file){if(!discardOwnedPartialSettled(id,file))throw new IllegalStateException("Managed cleanup remains pending.");}public String uri(File file){return Uri.fromFile(file).toString();}public OutputStream openExclusive(File file)throws Exception{return new FileOutputStream(android.system.Os.open(file.getPath(),android.system.OsConstants.O_CREAT|android.system.OsConstants.O_EXCL|android.system.OsConstants.O_WRONLY|android.system.OsConstants.O_NOFOLLOW,0600));}};}
                    public void normalize(String id,long timeout,BridgeResult.Once reply)throws Exception{if(images==null)images=new MizarImageProcessor(MizarDeviceFragment.this,ownedDirectory());images.invoke("__normalizeClipboardImage",new JSONObject().put("requestId",UUID.randomUUID().toString()).put("fileId",id).put("format","png").put("timeout",timeout),reply);}
                });
                clipboardImages.invoke(action,args,done);return;
            }
            if(MizarDocumentAccess.handles(action)){
                if(documentAccess==null)documentAccess=new MizarDocumentAccess(new MizarDocumentAccess.Host(){
                    public Activity activity(){return getActivity();}public boolean active(){return !disposed&&getActivity()!=null&&!getActivity().isDestroyed();}public boolean foreground(){return getActivity() instanceof MainActivity&&((MainActivity)getActivity()).isBundleForeground();}
                    public boolean claimPicker(){return album==null&&pending==null&&MizarCaptureService.acquireAlbum(MizarDeviceFragment.this);}public void releasePicker(){MizarCaptureService.releaseAlbum(MizarDeviceFragment.this);}public void settled(){removeDisposedWhenIdle();}
                    public void start(Intent intent,int request){startActivityForResult(intent,request);}public File acquire(String id){return acquireTransferFile(id);}public void release(String id){releaseTransferFile(id);}
                    public File directory(){return ownedDirectory();}public boolean reserve(String id,long bytes){return reserveDownload(id,bytes);}public boolean commit(String id,File file){return registerDownload(id,file);}public void discard(String id,File file){discardOwnedPartial(id,file);}
                });
                documentAccess.invoke(action,args,done);return;
            }
            if(MizarDocumentShare.handles(action)){
                if(documentShare==null)documentShare=new MizarDocumentShare(new MizarDocumentShare.Host(){
                    public Activity activity(){return getActivity();}public boolean active(){return !disposed&&getActivity()!=null&&!getActivity().isDestroyed();}public boolean foreground(){return getActivity() instanceof MainActivity&&((MainActivity)getActivity()).isBundleForeground();}
                    public boolean claimPicker(){return album==null&&pending==null&&MizarCaptureService.acquireAlbum(MizarDeviceFragment.this);}public void releasePicker(){MizarCaptureService.releaseAlbum(MizarDeviceFragment.this);}public void settled(){removeDisposedWhenIdle();}
                    public void start(Intent intent,int request){startActivityForResult(intent,request);}public File acquire(String id){return acquireTransferFile(id);}public void release(String id){releaseTransferFile(id);}public File directory(){return ownedDirectory();}
                });
                documentShare.invoke(action,args,done);return;
            }
            if (MizarSystemActions.handles(action)) {
                if (systemActions == null) systemActions = new MizarSystemActions(a);
                systemActions.invoke(action, args, done); return;
            }
            switch (action) {
                case "finishBackNavigation": a.finish(); done.complete(BridgeResult.success(null)); break;
                case "getDeviceInfo": done.complete(BridgeResult.success(device())); break;
                case "getSystemInfo": {
                    Map<String, Object> info = device();
                    Map<String, Object> bounds = ((MainActivity) a).getWindowInfoSnapshot();
                    if (bounds == null) throw new IllegalStateException("Window is not ready");
                    info.putAll(bounds); info.put("language", Locale.getDefault().toLanguageTag());
                    done.complete(BridgeResult.success(info)); break;
                }
                case "getNetworkType": {
                    ConnectivityManager cm = (ConnectivityManager) a.getSystemService(Context.CONNECTIVITY_SERVICE);
                    NetworkCapabilities network = cm.getNetworkCapabilities(cm.getActiveNetwork());
                    String type = network == null ? "none" : network.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ? "wifi"
                        : network.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ? "cellular"
                        : network.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) ? "ethernet" : "unknown";
                    done.complete(BridgeResult.success(map("networkType", type, "isConnected", network != null))); break;
                }
                case "setClipboardData": {
                    ((ClipboardManager) a.getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Mizar", args.getString("data")));
                    done.complete(BridgeResult.success(null)); break;
                }
                case "getClipboardData": {
                    ClipData clip = ((ClipboardManager) a.getSystemService(Context.CLIPBOARD_SERVICE)).getPrimaryClip();
                    done.complete(BridgeResult.success(map("data", clip == null || clip.getItemCount() == 0 ? "" : String.valueOf(clip.getItemAt(0).coerceToText(a))))); break;
                }
                case "getPermissionCapabilities":
                    if (args.length() != 0) throw new JSONException("Permission capabilities take no options");
                    done.complete(BridgeResult.success(permissionCapabilities())); break;
                case "checkPermission": done.complete(BridgeResult.success(permission(permissionName(args)))); break;
                case "requestPermission": {
                    requestCapturePermission(permissionName(args), new CapturePermissionLease.Request(done, () -> {})); break;
                }
                case "openAppSettings":
                    startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + a.getPackageName())));
                    done.complete(BridgeResult.success(null)); break;
                case "chooseMedia": choose(args, done); break;
                case "capturePhoto": choose(args, done, "image"); break;
                case "captureVideo": choose(args, done, "video"); break;
                case "chooseFile": chooseFile(args, done); break;
                case "readManagedFile": readManagedFile(args, done); break;
                case "decimalBatch": case "geoBatch": calculate(action, args, done); break;
                case "hashManagedFile": hashManagedFile(args, done); break;
                case "transformManagedFile": transformManagedFile(args, done); break;
                case "writeManagedFile": writeManagedFile(args, done); break;
                case "measureText": case "getImageCompositionCapabilities": case "getImageInfo": case "compressImage": case "cropImage": case "scanImage": case "saveImageToPhotosAlbum": case "composeImage": case "cancelImageProcess":
                    if (images == null) images = new MizarImageProcessor(this, ownedDirectory());
                    images.invoke(action, args, done); break;
                case "scanCode":
                    if (capture == null) capture = new MizarCaptureService(a, this);
                    capture.start(args, true, done); break;
                case "cancelCapture": {
                    if (!args.has("requestId")) throw new JSONException("Missing requestId");
                    String id = MizarCaptureService.requestId(args);
                    if (capture != null) capture.cancel(id);
                    if (album != null && album.id.equals(id)) cancelAlbum(album, "CANCELLED", "Media selection cancelled.");
                    done.complete(BridgeResult.success(null)); break;
                }
                case "releaseMedia": case "releaseFiles": {
                    JSONArray ids = args.getJSONArray("ids");
                    if (ids.length() > 1000) throw new JSONException("Too many ids");
                    for (int i = 0; i < ids.length(); i++) if (!(ids.get(i) instanceof String) || ids.getString(i).isEmpty() || ids.getString(i).length() > 256) throw new JSONException("Invalid id");
                    boolean released = true;
                    for (int i = 0; i < ids.length(); i++) released &= release(ids.getString(i));
                    done.complete(released ? BridgeResult.success(null) : BridgeResult.failure("MEDIA_ERROR", "Some owned files could not be removed; release may be retried.")); break;
                }
                case "previewImage": preview(args, done); break;
                case "closePreviewImage": closePreview(args,done);break;
                case "hideKeyboard":
                    ((android.view.inputmethod.InputMethodManager) a.getSystemService(Context.INPUT_METHOD_SERVICE))
                        .hideSoftInputFromWindow(a.getWindow().getDecorView().getWindowToken(), 0);
                    done.complete(BridgeResult.success(null)); break;
                case "getKeyboardInfo":
                    Map<String, Object> keyboard = ((MainActivity) a).getKeyboardInfoSnapshot();
                    done.complete(keyboard == null ? BridgeResult.failure("UNSUPPORTED", "Keyboard insets require Android 11 or later.") : BridgeResult.success(keyboard)); break;
                default: done.complete(BridgeResult.failure("UNSUPPORTED", "Unknown system operation."));
            }
        } catch (SecurityException error) { done.complete(BridgeResult.failure("PERMISSION_DENIED", "System access was denied.")); }
        catch (JSONException error) { done.complete(BridgeResult.failure("INVALID_ARGUMENT", "Invalid system operation arguments.")); }
        catch (Exception error) {
            if (pending == done) pending = null;
            done.complete(BridgeResult.failure("SYSTEM_ERROR", "System operation failed."));
        }
    }
    private Map<String, Object> device() { return map("brand", Build.BRAND, "model", Build.MODEL, "platform", "android", "systemVersion", Build.VERSION.RELEASE); }
    private String permissionName(JSONObject args) throws JSONException {
        if (args.length() != 1 || !(args.opt("name") instanceof String) || !PermissionPolicy.NAMES.contains(args.getString("name"))) throw new JSONException("Unknown permission name");
        return args.getString("name");
    }
    private String[] permissions(String name) { return PermissionPolicy.permissions(name, Build.VERSION.SDK_INT); }
    private Set<String> declaredPermissions() {
        Activity activity = getActivity(); Set<String> declared = new HashSet<>();
        try {
            android.content.pm.PackageInfo info = activity.getPackageManager().getPackageInfo(activity.getPackageName(), PackageManager.GET_PERMISSIONS);
            if (info.requestedPermissions != null) declared.addAll(Arrays.asList(info.requestedPermissions));
        } catch (PackageManager.NameNotFoundException failure) { throw new IllegalStateException("Host permission declarations are unavailable"); }
        return declared;
    }
    private Map<String, Object> permissionCapabilities() {
        Map<String, Object> values = new LinkedHashMap<>(); Set<String> declared = declaredPermissions();
        for (String name : PermissionPolicy.NAMES) values.put(name, map("check", permissions(name) != null, "request", PermissionPolicy.requestSupported(name, Build.VERSION.SDK_INT, getActivity().getApplicationInfo().targetSdkVersion, declared)));
        return map("permissions", values);
    }
    private boolean revokedByPolicy(Activity activity, String permission) {
        return activity.getPackageManager().isPermissionRevokedByPolicy(permission, activity.getPackageName());
    }
    private Map<String, Object> permission(String name) {
        Activity a = getActivity(); String[] list = permissions(name);
        if (list == null) return map("name", name, "status", "unsupported", "scope", "system");
        boolean all = true, restricted = false;
        for (String p : list) {
            if (p.equals(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)) continue;
            if (a.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED) continue;
            all = false;
            // Approximate location is enough. A policy blocking only precise access must not mask it.
            if (!PermissionPolicy.isLocation(name) || p.equals(Manifest.permission.ACCESS_COARSE_LOCATION)) {
                restricted |= revokedByPolicy(a, p);
            }
        }
        String status = all ? "granted" : a.getPreferences(0).getBoolean("permission:" + name, false) ? "denied" : "prompt";
        if (!all && ("photos".equals(name) || "videos".equals(name)) && Build.VERSION.SDK_INT >= 34 && a.checkSelfPermission(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED) == PackageManager.PERMISSION_GRANTED) status = "limited";
        if (restricted && !"limited".equals(status)) return map("name", name, "status", "restricted", "scope", "system", "canRequest", false);
        if (PermissionPolicy.isLocation(name)) {
            boolean coarse = a.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            android.content.SharedPreferences history = a.getPreferences(0);
            boolean previouslyDenied = history.getBoolean("location-coarse-was-denied", false);
            if (!coarse) {
                boolean rationale = shouldShowRequestPermissionRationale(Manifest.permission.ACCESS_COARSE_LOCATION);
                return map("name", name, "status", previouslyDenied || rationale ? "denied" : "prompt", "scope", "system",
                        "canRequest", PermissionPolicy.canRequestLocation(previouslyDenied, rationale));
            }
            if (previouslyDenied) history.edit().remove("location-coarse-was-denied").apply();
            if (!all) status = "limited";
        }
        if ("notifications".equals(name) && !androidx.core.app.NotificationManagerCompat.from(a).areNotificationsEnabled()) {
            status = Build.VERSION.SDK_INT >= 33 && !a.getPreferences(0).getBoolean("permission:" + name, false) ? "prompt" : "denied";
        }
        return map("name", name, "status", status, "scope", "system");
    }
    private boolean begin(BridgeResult.Once done) {
        if (pending != null || imagePermissionRequest != null || permissionRequest != null) { done.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "Another system dialog is active.")); return false; }
        pending = done; return true;
    }
    private boolean mayConfirm(Activity activity, String[] list) {
        for (String value : list) try {
            android.content.pm.PermissionInfo info = activity.getPackageManager().getPermissionInfo(value, 0);
            if (PermissionRequestEvents.shouldConfirm(activity.checkSelfPermission(value) == PackageManager.PERMISSION_GRANTED,
                    (info.protectionLevel & android.content.pm.PermissionInfo.PROTECTION_MASK_BASE) == android.content.pm.PermissionInfo.PROTECTION_DANGEROUS,
                    shouldShowRequestPermissionRationale(value), activity.getPreferences(0).getBoolean("permission-requested:" + value, false))) return true;
        } catch (android.content.pm.PackageManager.NameNotFoundException ignored) { /* Unknown permission cannot imply a visible system dialog. */ }
        return false;
    }
    private void rememberRequested(Activity activity, String[] list) {
        android.content.SharedPreferences.Editor editor = activity.getPreferences(0).edit();
        for (String value : list) editor.putBoolean("permission-requested:" + value, true);
        editor.apply();
    }
    void requestCapturePermission(String name, CapturePermissionLease.Request request) {
        requestCapturePermission(name, request, () -> true);
    }
    void requestCapturePermission(String name, CapturePermissionLease.Request request, java.util.function.BooleanSupplier ownerActive) {
        Activity activity = getActivity();
        if (disposed || activity == null || activity.isFinishing() || !ownerActive.getAsBoolean()) { request.nativeResult(BridgeResult.failure("CANCELLED", "Permission owner is unavailable.")); return; }
        try {
            String[] list = permissions(name);
            if (list == null) { request.nativeResult(BridgeResult.failure("UNSUPPORTED", "Permission is not supported.")); return; }
            if (!PermissionPolicy.requestSupported(name, Build.VERSION.SDK_INT, activity.getApplicationInfo().targetSdkVersion, declaredPermissions())) {
                request.nativeResult(BridgeResult.failure("UNSUPPORTED", "Permission request requires a supported OS scope and explicit host declarations.")); return;
            }
            Map<String, Object> current = permission(name);
            if ("granted".equals(current.get("status")) || Boolean.FALSE.equals(current.get("canRequest"))) {
                request.nativeResult(BridgeResult.success(current)); return;
            }
            if (pending != null || imagePermissionRequest != null || permissionRequest != null || !request.claimOs()) {
                request.nativeResult(BridgeResult.failure("RESOURCE_EXHAUSTED", "Another OS permission request is active.")); return;
            }
            pending = request.logical; permissionName = name; permissionRequest = request;
            permissionEvent = PermissionRequestEvents.HUB.begin(list, mayConfirm(activity, list));
            PermissionRequestEvents.Request event = permissionEvent;
            permissionPurpose = new MizarPermissionPurposeRequest(
                new MizarPermissionPurposeBanner(activity, list, currentActivity -> !disposed && getActivity() == currentActivity && isAdded() && permissionRequest == request && ownerActive.getAsBoolean()),
                () -> {
                    requestPermissions(list, 711);
                    event.dispatched(); main.post(event::confirm);
                    try { rememberRequested(activity, list); }
                    catch (RuntimeException ignored) { /* Metadata failure cannot end an already-dispatched OS lease. */ }
                }, error -> permissionDispatchFailed(711, request, error));
            permissionPurpose.start();
        } catch (RuntimeException error) {
            permissionDispatchFailed(711, request, error);
        }
    }
    private void permissionDispatchFailed(int code, CapturePermissionLease.Request request, RuntimeException error) {
        if (code == 713 && imagePermissionRequest == request) {
            if (imagePermissionPurpose != null) imagePermissionPurpose.complete(); imagePermissionPurpose = null;
            if (imagePermissionEvent != null) imagePermissionEvent.complete(); imagePermissionEvent = null;
            if (imagePermissionRequest == request) { imagePermissionRequest = null; imageSavePermission = null; }
        } else if (code == 711 && permissionRequest == request) {
            if (permissionPurpose != null) permissionPurpose.complete(); permissionPurpose = null;
            if (permissionEvent != null) permissionEvent.complete(); permissionEvent = null;
            if (pending == request.logical) pending = null;
            if (permissionRequest == request) { permissionRequest = null; permissionName = null; }
        }
        String failure = error instanceof MizarPermissionPurposeRequest.Cancelled ? "CANCELLED" : "SYSTEM_ERROR";
        try { request.nativeResult(BridgeResult.failure(failure, "Permission request could not start.")); }
        finally { removeDisposedWhenIdle(); }
    }
    private void detachPermissionPurpose() {
        MizarPermissionPurposeRequest purpose = permissionPurpose;
        if (purpose != null) { purpose.cancelBeforeDispatch(); purpose.hide(); }
        purpose = imagePermissionPurpose;
        if (purpose != null) { purpose.cancelBeforeDispatch(); purpose.hide(); }
    }
    private void removeDisposedWhenIdle() {
        if (disposed && !hasPendingDocumentSelection() && !hasPendingImagePermission() && !hasPendingSystemPermission() && !hasPendingWifiJoin() && isAdded())
            getFragmentManager().beginTransaction().remove(this).commitAllowingStateLoss();
    }
    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] grants) {
        Activity owner = getActivity();
        boolean cancelled = disposed || owner == null || grants.length == 0 || permissions.length != grants.length;
        if (code == 713) {
            if (imagePermissionPurpose != null) imagePermissionPurpose.complete(); imagePermissionPurpose = null;
            if (imagePermissionEvent != null) imagePermissionEvent.complete(); imagePermissionEvent = null;
            CapturePermissionLease.Request request = imagePermissionRequest; imagePermissionRequest = null; imageSavePermission = null;
            try {
                if (request == null) return;
                if (cancelled || grants.length != 1 || !Manifest.permission.WRITE_EXTERNAL_STORAGE.equals(permissions[0])) {
                    request.nativeResult(BridgeResult.failure("CANCELLED", "Album permission did not complete."));
                } else if (grants[0] == PackageManager.PERMISSION_GRANTED) {
                    request.nativeResult(BridgeResult.success(null));
                } else if (grants[0] == PackageManager.PERMISSION_DENIED) {
                    String failure;
                    try { failure = revokedByPolicy(owner, permissions[0]) ? "UNSUPPORTED" : "PERMISSION_DENIED"; }
                    catch (RuntimeException unavailable) { failure = "SYSTEM_ERROR"; }
                    request.nativeResult(BridgeResult.failure(failure, "Album write was not authorized."));
                } else request.nativeResult(BridgeResult.failure("SYSTEM_ERROR", "Album permission result is invalid."));
            } finally { removeDisposedWhenIdle(); }
            return;
        }
        if (code != 711 || permissionRequest == null) return;
        if (!cancelled && PermissionPolicy.isLocation(permissionName)) {
            for (int i = 0; i < permissions.length && i < grants.length; i++) {
                if (Manifest.permission.ACCESS_COARSE_LOCATION.equals(permissions[i])) {
                    getActivity().getPreferences(0).edit().putBoolean("location-coarse-was-denied",
                            grants[i] == PackageManager.PERMISSION_DENIED).apply();
                    break;
                }
            }
        }
        if (permissionPurpose != null) permissionPurpose.complete(); permissionPurpose = null;
        if (permissionEvent != null) permissionEvent.complete(); permissionEvent = null;
        CapturePermissionLease.Request request = permissionRequest; String name = permissionName;
        if (pending == request.logical) pending = null;
        permissionRequest = null; permissionName = null;
        Map<String, Object> result;
        try {
            if (cancelled) result = BridgeResult.failure("CANCELLED", "Permission request did not complete.");
            else {
                // An interrupted OS sheet returns empty arrays. Only a completed request can establish denial.
                owner.getPreferences(0).edit().putBoolean("permission:" + name, true).apply();
                result = BridgeResult.success(permission(name));
            }
        }
        catch (RuntimeException error) { result = BridgeResult.failure("SYSTEM_ERROR", "Permission result is unavailable."); }
        try { request.nativeResult(result); } finally { removeDisposedWhenIdle(); }
    }
    private void choose(JSONObject args, BridgeResult.Once done) throws JSONException {
        choose(args, done, null);
    }
    private void choose(JSONObject args, BridgeResult.Once done, String requiredCaptureType) throws JSONException {
        if (requiredCaptureType != null) {
            Set<String> keys = new HashSet<>(); java.util.Iterator<String> names = args.keys(); while (names.hasNext()) keys.add(names.next());
            try { CaptureVideoPolicy.keys(keys, "video".equals(requiredCaptureType)); }
            catch (CaptureVideoPolicy.Failure invalid) { done.complete(BridgeResult.failure(invalid.code, invalid.getMessage())); return; }
        }
        JSONArray sources = args.optJSONArray("sourceType");
        if (args.has("sourceType") && sources == null) throw new JSONException("Invalid sourceType");
        if (sources != null) {
            if (sources.length() == 0) throw new JSONException("Empty sourceType");
            for (int i = 0; i < sources.length(); i++) if (!"camera".equals(sources.get(i)) && !"album".equals(sources.get(i))) throw new JSONException("Unknown source");
        }
        Object count = args.opt("count");
        if (count != null && (!(count instanceof Number) || ((Number)count).doubleValue() != ((Number)count).intValue() || ((Number)count).intValue() < 1 || ((Number)count).intValue() > 9)) throw new JSONException("Invalid count");
        selectionLimit = args.optInt("count", 1);
        JSONArray types = args.optJSONArray("mediaType");
        if (args.has("mediaType") && (types == null || types.length() == 0)) throw new JSONException("Invalid mediaType");
        if (types != null) for (int i = 0; i < types.length(); i++) if (!"image".equals(types.get(i)) && !"video".equals(types.get(i))) throw new JSONException("Unknown media type");
        long videoBudget = 0;
        if (args.has("maxVideoBytes")) {
            if (types == null || types.length()!=1 || !"video".equals(types.optString(0)) || selectionLimit!=1) throw new JSONException("Invalid video selection budget");
            try { videoBudget=CaptureVideoPolicy.budget(args.opt("maxVideoBytes")); }
            catch (CaptureVideoPolicy.Failure error) { throw new JSONException(error.getMessage()); }
        }
        if (requiredCaptureType != null && (sources == null || sources.length() != 1 || !"camera".equals(sources.getString(0))
                || types == null || types.length() != 1 || !requiredCaptureType.equals(types.getString(0)) || selectionLimit != 1)) {
            done.complete(BridgeResult.failure("INVALID_ARGUMENT", "Capture requires the declared camera-only media type and count 1.")); return;
        }
        if (sources != null && sources.toString().contains("camera")) {
            if (sources.length() != 1 || selectionLimit != 1 || (types != null && types.length() != 1)) { done.complete(BridgeResult.failure("UNSUPPORTED", "Camera capture requires camera-only, a single media type and count 1.")); return; }
            if (capture == null) capture = new MizarCaptureService(getActivity(), this);
            capture.start(args, false, types != null && "video".equals(types.getString(0)), done); return;
        }
        if (album != null) { done.complete(BridgeResult.failure("SYSTEM_ERROR", "Media picker is still active.")); return; }
        String id = MizarCaptureService.requestId(args); long timeout = MizarCaptureService.timeout(args);
        boolean video = types != null && types.toString().contains("video");
        boolean image = types == null || types.toString().contains("image");
        Intent intent;
        if (Build.VERSION.SDK_INT >= 33) {
            intent = new Intent(MediaStore.ACTION_PICK_IMAGES);
            if (selectionLimit > 1) intent.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, selectionLimit);
            if (image != video) intent.setType(image ? "image/*" : "video/*");
        } else {
            intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType(image && video ? "*/*" : image ? "image/*" : "video/*");
            intent.putExtra(Intent.EXTRA_MIME_TYPES, image && video ? new String[]{"image/*", "video/*"} : new String[]{image ? "image/*" : "video/*"});
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, selectionLimit > 1);
        }
        if (begin(done)) {
            if (!MizarCaptureService.acquireAlbum(this)) { pending = null; done.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "Another capture or media picker is active.")); return; }
            AlbumSelection selection = new AlbumSelection(id, selectionLimit, done); selection.maxBytes = videoBudget; album = selection;
            selection.expire = () -> cancelAlbum(selection, "TIMEOUT", "Media selection timed out."); main.postDelayed(selection.expire, timeout);
            try { startActivityForResult(intent, 712); }
            catch (RuntimeException error) { finishAlbum(selection); throw error; }
        }
    }
    private void cancelAlbum(AlbumSelection selection, String code, String message) {
        selection.cancelled = true; main.removeCallbacks(selection.expire);
        try { selection.reply.complete(BridgeResult.failure(code, message)); } catch (RuntimeException ignored) {}
        // Keep the native picker slot until its real activity result; an old result cannot settle a new request.
    }
    private void finishAlbum(AlbumSelection selection) {
        main.removeCallbacks(selection.expire); if (album == selection) { album = null; MizarCaptureService.releaseAlbum(this); } if (pending == selection.reply) pending = null;
        removeDisposedWhenIdle();
    }
    // Historical method name is kept for RuntimeModule's retained Fragment
    // wiring; both document and media pickers own a real external OS result.
    boolean hasPendingDocumentSelection() { return album != null || documentAccess != null && documentAccess.pending() || documentShare != null && documentShare.pending(); }
    private void chooseFile(JSONObject args, BridgeResult.Once done) throws JSONException {
        MizarSystemActions.keys(args, "requestId", "timeout", "count", "maxBytes", "extensions");
        String id = MizarCaptureService.requestId(args); long timeout = MizarCaptureService.timeout(args);
        if (!args.has("requestId") || id.length() > 160) throw new JSONException("Invalid document requestId");
        Object count = args.opt("count"), maximum = args.opt("maxBytes");
        if (count != null && (!(count instanceof Number) || ((Number)count).doubleValue() != ((Number)count).intValue() || ((Number)count).intValue() < 1 || ((Number)count).intValue() > 9)) throw new JSONException("Invalid file count");
        if (maximum != null && (!(maximum instanceof Number) || ((Number)maximum).doubleValue() != ((Number)maximum).longValue() || ((Number)maximum).longValue() < 1 || ((Number)maximum).longValue() > 50L * 1024 * 1024)) throw new JSONException("Invalid file byte limit");
        Set<String> extensions = new HashSet<>();
        if (args.has("extensions")) {
            JSONArray values = args.optJSONArray("extensions");
            if (values == null || values.length() < 1 || values.length() > 20) throw new JSONException("Invalid extensions");
            for (int i = 0; i < values.length(); i++) { Object value = values.get(i); if (!(value instanceof String) || !((String)value).matches("[a-z0-9]{1,16}")) throw new JSONException("Invalid extension"); extensions.add((String)value); }
        }
        if (album != null) { done.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "A system picker is still active.")); return; }
        if (!begin(done)) return;
        if (!MizarCaptureService.acquireAlbum(this)) { pending = null; done.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "Another capture or picker is active.")); return; }
        AlbumSelection selection = new AlbumSelection(id, args.optInt("count", 1), done);
        selection.document = true; selection.maxBytes = args.optLong("maxBytes", 50L * 1024 * 1024); selection.extensions = extensions; album = selection;
        selection.expire = () -> cancelAlbum(selection, "TIMEOUT", "Document selection timed out."); main.postDelayed(selection.expire, timeout);
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, selection.limit > 1).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        // Arbitrary filename suffixes cannot be represented faithfully as MIME
        // types. Check the provider's actual display name after selection.
        try { startActivityForResult(intent, 712); }
        catch (ActivityNotFoundException error) { finishAlbum(selection); done.complete(BridgeResult.failure("UNSUPPORTED", "No system document picker is available.")); }
        catch (RuntimeException error) { finishAlbum(selection); throw error; }
    }
    @Override public void onActivityResult(int request, int result, Intent data) {
        if(wifiJoin!=null&&wifiJoin.onActivityResult(request,result,data)){removeDisposedWhenIdle();return;}
        if(request==MizarDocumentAccess.REQUEST&&documentAccess!=null){documentAccess.result(request,result,data);return;}
        if(request==MizarDocumentShare.REQUEST&&documentShare!=null){documentShare.result(request);return;}
        if (request != 712 || album == null) return;
        AlbumSelection selection = album; BridgeResult.Once done = selection.reply;
        if (selection.copying) return;
        if (pending == done) pending = null;
        if (selection.cancelled || result != Activity.RESULT_OK || data == null) { finishAlbum(selection); done.complete(BridgeResult.failure("CANCELLED", "Media selection was cancelled.")); return; }
        if (selection.document) { copyDocuments(selection, data); return; }
        List<Uri> uris = new ArrayList<>();
        if (data.getClipData() != null) for (int i = 0; i < Math.min(selection.limit, data.getClipData().getItemCount()); i++) uris.add(data.getClipData().getItemAt(i).getUri());
        else if (data.getData() != null) uris.add(data.getData());
        Activity owner = getActivity();
        if (disposed || owner == null) { finishAlbum(selection); done.complete(BridgeResult.failure("CANCELLED", "Host disposed.")); return; }
        Context context = owner.getApplicationContext();
        selection.copying = true;
        io.execute(() -> {
            List<Map<String, Object>> results = new ArrayList<>(); List<String> created = new ArrayList<>();
            Map<String, File> partials = new HashMap<>();
            try {
                for (Uri uri : uris) {
                    if (disposed || selection.cancelled) throw new IOException("Disposed");
                    String mime = context.getContentResolver().getType(uri);
                    if (mime == null || (!mime.startsWith("image/") && !mime.startsWith("video/"))) throw new IOException("Unsupported media");
                    String id = UUID.randomUUID().toString();
                    String extension = android.webkit.MimeTypeMap.getSingleton().getExtensionFromMimeType(mime);
                    File file = new File(ownedDirectory(), "mizar-media-" + id + "." + (extension == null ? "bin" : extension));
                    if (!reserveMedia(id, 0)) throw new IOException("Owned cache quota exhausted");
                    created.add(id); partials.put(id, file);
                    try (InputStream input = context.getContentResolver().openInputStream(uri); OutputStream output = new FileOutputStream(file)) {
                        byte[] buffer = new byte[65536]; int length; long total = 0;
                        if (input == null) throw new IOException("Unreadable media");
                        while ((length = input.read(buffer)) != -1) { total += length; if (selection.maxBytes > 0 && total > selection.maxBytes) throw new CaptureVideoPolicy.Failure("RESOURCE_EXHAUSTED", "所选录像超过本次大小上限（" + selection.maxBytes + " 字节）"); if (disposed || selection.cancelled || total > 256L * 1024 * 1024 || !reserveMedia(id, total)) throw new IOException("Media limit"); output.write(buffer, 0, length); }
                    }
                    Map<String,Object> item=map("id", id, "path", Uri.fromFile(file).toString(), "type", mime.startsWith("video/") ? "video" : "image", "size", file.length(), "name", file.getName(), "mimeType", mime);
                    if (selection.maxBytes > 0) {
                        if (!mime.startsWith("video/")) throw new IOException("Expected video");
                        android.media.MediaMetadataRetriever metadata=new android.media.MediaMetadataRetriever();
                        try {
                            metadata.setDataSource(file.getAbsolutePath());
                            long ms=Long.parseLong(metadata.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DURATION));
                            if (ms <= 0) throw new IOException("Video duration missing");
                            item.put("duration", ms/1000d);
                        } finally { metadata.release(); }
                    }
                    if (selection.cancelled || !registerDownload(id, file)) throw new IOException("Media cancelled");
                    results.add(item);
                }
                if (disposed || selection.cancelled || results.isEmpty()) throw new IOException("No media");
                main.post(() -> {
                    finishAlbum(selection);
                    if (disposed || selection.cancelled) { for (String id : created) release(id); done.complete(BridgeResult.failure("CANCELLED", "Media selection cancelled.")); }
                    else done.complete(BridgeResult.success(map("files", results)));
                });
            } catch (Exception error) {
                for (String id : created) discardOwnedPartial(id, partials.get(id));
                main.post(() -> { finishAlbum(selection); done.complete(BridgeResult.failure(disposed || selection.cancelled ? "CANCELLED" : error instanceof CaptureVideoPolicy.Failure ? ((CaptureVideoPolicy.Failure)error).code : "MEDIA_ERROR", error instanceof CaptureVideoPolicy.Failure ? error.getMessage() : "Unable to read selected media within owned cache quota.")); });
            }
        });
    }
    private void copyDocuments(AlbumSelection selection, Intent data) {
        List<Uri> uris = new ArrayList<>();
        if (data.getClipData() != null) {
            int count = data.getClipData().getItemCount();
            if (count > selection.limit) { finishAlbum(selection); selection.reply.complete(BridgeResult.failure("MEDIA_ERROR", "The selected batch exceeds count.")); return; }
            for (int i = 0; i < count; i++) uris.add(data.getClipData().getItemAt(i).getUri());
        } else if (data.getData() != null) uris.add(data.getData());
        Activity owner = getActivity();
        if (owner == null || disposed || selection.cancelled) { finishAlbum(selection); selection.reply.complete(BridgeResult.failure("CANCELLED", "Document owner is unavailable.")); return; }
        if (uris.isEmpty()) { finishAlbum(selection); selection.reply.complete(BridgeResult.failure("CANCELLED", "No documents were selected.")); return; }
        Context context = owner.getApplicationContext();
        selection.copying = true;
        io.execute(() -> {
            List<Map<String, Object>> results = new ArrayList<>(); Map<String, File> created = new LinkedHashMap<>();
            String failure = "MEDIA_ERROR";
            try {
                for (Uri uri : uris) {
                    if (disposed || selection.cancelled) throw new IOException("Cancelled");
                    if (uri == null || !"content".equals(uri.getScheme())) throw new IOException("Document picker returned an invalid URI");
                    String name = null; long knownSize = -1;
                    try (android.database.Cursor cursor = context.getContentResolver().query(uri, new String[]{android.provider.OpenableColumns.DISPLAY_NAME, android.provider.OpenableColumns.SIZE}, null, null, null)) {
                        if (cursor != null && cursor.moveToFirst()) {
                            int n = cursor.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME), s = cursor.getColumnIndex(android.provider.OpenableColumns.SIZE);
                            if (n >= 0 && !cursor.isNull(n)) name = cursor.getString(n);
                            if (s >= 0 && !cursor.isNull(s)) knownSize = cursor.getLong(s);
                        }
                    } catch (RuntimeException unavailableMetadata) { name = null; knownSize = -1; }
                    if (knownSize > selection.maxBytes) { failure = "RESOURCE_EXHAUSTED"; throw new IOException("Document exceeds maxBytes"); }
                    if (name != null && (name.length() > 1024 || name.matches("(?s).*[\\x00-\\x1f\\x7f-\\x9f].*"))) throw new IOException("Invalid document name");
                    if (!selection.extensions.isEmpty() && (name == null || !selection.extensions.contains(name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT)) || name.lastIndexOf('.') < 0)) throw new IOException("Document extension does not match");
                    // 仅继承系统选择器返回的 PDF 后缀，不使用用户文件名构造沙箱路径。
                    String id = UUID.randomUUID().toString();
                    String suffix = name != null && name.toLowerCase(Locale.ROOT).endsWith(".pdf") ? ".pdf" : ".bin";
                    File file = new File(ownedDirectory(), "mizar-document-" + id + suffix);
                    if (!reserveMedia(id, 0)) { failure = "RESOURCE_EXHAUSTED"; throw new IOException("Owned cache quota exhausted"); }
                    created.put(id, file);
                    long total = 0;
                    try (InputStream input = context.getContentResolver().openInputStream(uri); OutputStream output = new FileOutputStream(file)) {
                        if (input == null) throw new IOException("Unreadable document");
                        byte[] buffer = new byte[65536]; int length;
                        while ((length = input.read(buffer)) != -1) {
                            if (disposed || selection.cancelled) throw new IOException("Cancelled");
                            if (knownSize >= 0 && length > knownSize - total) throw new IOException("Document changed while copying");
                            if (length > selection.maxBytes - total) { failure = "RESOURCE_EXHAUSTED"; throw new IOException("Document exceeds maxBytes"); }
                            total += length;
                            if (!reserveMedia(id, total)) { failure = "RESOURCE_EXHAUSTED"; throw new IOException("Owned cache quota exhausted"); }
                            output.write(buffer, 0, length);
                        }
                    }
                    if (knownSize >= 0 && total != knownSize) throw new IOException("Document changed while copying");
                    if (disposed || selection.cancelled || !registerDownload(id, file)) throw new IOException("Document owner was released");
                    Map<String, Object> entry = map("id", id, "path", Uri.fromFile(file).toString(), "size", total);
                    if (name != null && !name.isEmpty()) entry.put("name", name);
                    String mime = null;
                    try { mime = context.getContentResolver().getType(uri); } catch (RuntimeException unavailableMetadata) { /* Optional display metadata. */ }
                    if (mime != null && mime.matches("[A-Za-z0-9!#$&^_.+-]+/[A-Za-z0-9!#$&^_.+-]+")) entry.put("mimeType", mime);
                    results.add(entry);
                }
                main.post(() -> {
                    if (disposed || selection.cancelled) { for (Map.Entry<String, File> entry : created.entrySet()) discardOwnedPartial(entry.getKey(), entry.getValue()); }
                    finishAlbum(selection);
                    selection.reply.complete(disposed || selection.cancelled ? BridgeResult.failure("CANCELLED", "Document selection cancelled.") : BridgeResult.success(map("files", results, "source", "system")));
                });
            } catch (Exception error) {
                for (Map.Entry<String, File> entry : created.entrySet()) discardOwnedPartial(entry.getKey(), entry.getValue());
                String code = disposed || selection.cancelled ? "CANCELLED" : error instanceof SecurityException ? "PERMISSION_DENIED" : failure;
                main.post(() -> { finishAlbum(selection); selection.reply.complete(BridgeResult.failure(code, "Unable to retain the selected document batch within its limits.")); });
            }
        });
    }
    private void preview(JSONObject args, BridgeResult.Once done) throws JSONException {
        if(!(getActivity() instanceof MainActivity)||!((MainActivity)getActivity()).isBundleForeground()){done.complete(BridgeResult.failure("CANCELLED","Preview owner is not foreground."));return;}
        JSONArray urls = args.getJSONArray("urls");
        if (urls.length() == 0) { done.complete(BridgeResult.failure("INVALID_ARGUMENT", "Preview requires image URLs.")); return; }
        if (preview != null) { done.complete(BridgeResult.failure("SYSTEM_ERROR", "An image preview is already open.")); return; }
        synchronized (this) { for (Map.Entry<String, File> entry : files.entrySet()) {
            for (int i = 0; i < urls.length(); i++) if (!deferredRelease.contains(entry.getKey()) && Uri.fromFile(entry.getValue()).toString().equals(urls.optString(i))) held.add(entry.getKey());
        } }
        Activity a = getActivity();
        Dialog dialog = new Dialog(a, android.R.style.Theme_Material_Light_NoActionBar_Fullscreen); preview = dialog;previewClosing=false;previewEndAcknowledged=false;
        FrameLayout layout = new FrameLayout(a); layout.setBackgroundColor(0xff000000);
        ImageView image = new ImageView(a); image.setScaleType(ImageView.ScaleType.FIT_CENTER);
        layout.addView(image, new FrameLayout.LayoutParams(-1, -1));
        LinearLayout controls = new LinearLayout(a); controls.setGravity(Gravity.CENTER);
        Button[] buttons = { new Button(a), new Button(a), new Button(a) };
        MizarPhotoMaterial material = new MizarPhotoMaterial(image, bounds -> {
            android.graphics.drawable.Drawable drawing = image.getDrawable();
            if (!(drawing instanceof android.graphics.drawable.BitmapDrawable)) return null;
            bounds.set(drawing.getBounds()); image.getImageMatrix().mapRect(bounds);
            bounds.offset(image.getPaddingLeft(), image.getPaddingTop());
            return ((android.graphics.drawable.BitmapDrawable)drawing).getBitmap();
        }, buttons);
        int[] index = {Math.max(0, Math.min(urls.length() - 1, args.optInt("current", 0)))};
        int[] generation = {0}; TextView counter = new TextView(a); counter.setTextColor(0xffffffff); counter.setShadowLayer(3f, 0, 1, 0xff000000); controls.addView(counter);
        Runnable load = () -> {
            int ticket = ++generation[0]; counter.setText((index[0] + 1) + " / " + urls.length()); material.clear(); image.setImageDrawable(null);
            String url = urls.optString(index[0]);
            io.execute(() -> {
                try {
                    Uri uri = Uri.parse(url); byte[] bytes;
                    try (InputStream input = openPreview(uri); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                        byte[] buffer = new byte[16384]; int n; while ((n = input.read(buffer)) != -1) { if (output.size() + n > 32 * 1024 * 1024) throw new IOException("Image too large"); output.write(buffer, 0, n); } bytes = output.toByteArray();
                    }
                    BitmapFactory.Options dimensions = new BitmapFactory.Options(); dimensions.inJustDecodeBounds = true; BitmapFactory.decodeByteArray(bytes, 0, bytes.length, dimensions);
                    BitmapFactory.Options decode = new BitmapFactory.Options(); decode.inSampleSize = Math.max(1, Math.max(dimensions.outWidth, dimensions.outHeight) / 2048);
                    android.graphics.Bitmap bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, decode);
                    if (bitmap == null) throw new IOException("Invalid image");
                    a.runOnUiThread(() -> { if (!disposed && preview == dialog && generation[0] == ticket) { image.setImageBitmap(bitmap); material.refresh(); done.complete(BridgeResult.success(null)); } });
                } catch (Exception error) { a.runOnUiThread(() -> { if (preview == dialog && generation[0] == ticket) { done.complete(BridgeResult.failure("MEDIA_ERROR", "Image preview failed.")); dialog.dismiss(); } }); }
            });
        };
        String[] labels = {"上一张", "下一张", "关闭"};
        for (int i=0; i<labels.length; i++) {
            String title = labels[i]; Button button = buttons[i]; button.setTextColor(0xffffffff); button.setText(title); controls.addView(button);
            button.setOnClickListener(v -> { if (title.equals("关闭")) dialog.dismiss(); else { index[0] = (index[0] + (title.equals("下一张") ? 1 : urls.length() - 1)) % urls.length(); load.run(); } });
        }
        FrameLayout.LayoutParams bar = new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM);
        bar.bottomMargin = Math.round(12 * a.getResources().getDisplayMetrics().density);
        layout.addView(controls, bar); dialog.setContentView(layout);
        dialog.setOnDismissListener(d -> {generation[0]++;material.dispose();image.setImageDrawable(null);if(preview==dialog){previewEndAcknowledged=true;finishPreviewClose(dialog);}done.complete(BridgeResult.success(null));}); dialog.show(); load.run();
    }
    private void closePreview(JSONObject args,BridgeResult.Once done)throws JSONException{
        if(args.length()!=0)throw new JSONException("Preview close takes no arguments");Dialog dialog=preview;if(dialog==null){done.complete(BridgeResult.success(null));return;}
        if(previewCloseReplies.size()>=8){done.complete(BridgeResult.failure("RESOURCE_EXHAUSTED","Too many preview close requests."));return;}previewCloseReplies.add(done);
        try{if(previewEndAcknowledged)finishPreviewClose(dialog);else if(!previewClosing){previewClosing=true;dialog.dismiss();}}catch(RuntimeException error){completePreviewClose(false);}
    }
    private void completePreviewClose(boolean success){List<BridgeResult.Once> waiting=new ArrayList<>(previewCloseReplies);previewCloseReplies.clear();for(BridgeResult.Once reply:waiting)try{reply.complete(success?BridgeResult.success(null):BridgeResult.failure("MEDIA_ERROR","Owned preview cleanup did not complete."));}catch(RuntimeException ignored){} }
    private void finishPreviewClose(Dialog dialog){if(preview!=dialog||!previewEndAcknowledged)return;boolean released=false;try{released=releasePreview();}catch(RuntimeException ignored){}if(released){preview=null;previewClosing=false;previewEndAcknowledged=false;}completePreviewClose(released);}
    private InputStream openPreview(Uri uri) throws IOException {
        if ("https".equals(uri.getScheme())) { java.net.URLConnection connection = new URL(uri.toString()).openConnection(); connection.setConnectTimeout(15000); connection.setReadTimeout(15000); return connection.getInputStream(); }
        if ("file".equals(uri.getScheme())) synchronized (this) {
            for (Map.Entry<String, File> entry : files.entrySet()) if (held.contains(entry.getKey()) && entry.getValue().getCanonicalPath().equals(uri.getPath())) {
                final String id=entry.getKey();File leased=acquireTransferFile(id);if(leased==null)throw new IOException("Preview file no longer owned");
                try{return new FilterInputStream(new FileInputStream(leased)){
                    private boolean closed;
                    @Override public void close()throws IOException{if(closed)return;closed=true;try{super.close();}finally{releaseTransferFile(id);}}
                };}catch(IOException failed){releaseTransferFile(id);throw failed;}
            }
        }
        throw new IOException("Preview allows HTTPS or owned media only");
    }
    private void transformManagedFile(JSONObject args, BridgeResult.Once reply) throws JSONException {
        if (HASHER == null) {
            reply.complete(BridgeResult.failure("UNSUPPORTED", "File transforms are not installed.")); return;
        }
        int op = Arrays.asList("merge", "gzip", "gunzip").indexOf(args.opt("operation"));
        JSONArray keys = args.getJSONArray("fileIds");
        int limit = args.getInt("maxBytes");
        if (op < 0 || args.length() != 3 || keys.length() < 1 || keys.length() > 32 ||
                op != 0 && keys.length() != 1 || !(args.opt("maxBytes") instanceof Number) ||
                limit != args.getDouble("maxBytes") || limit < 1 || limit > 134217728)
            throw new JSONException("Invalid transform");
        List<String> ids = new ArrayList<>();
        for (int i = 0; i < keys.length(); ++i) {
            if (!(keys.opt(i) instanceof String) || keys.getString(i).isEmpty() || keys.getString(i).length() > 256)
                throw new JSONException("Invalid file ID");
            ids.add(keys.getString(i));
        }
        if (!hashing.compareAndSet(false, true)) {
            reply.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "File worker is busy.")); return;
        }
        String id = UUID.randomUUID().toString();
        try {
            io.execute(() -> {
                List<String> leased = new ArrayList<>();
                File target = null;
                boolean registered = false;
                Map<String,Object> result;
                try {
                    String[] sources = new String[ids.size()];
                    for (String key : ids) {
                        File source = acquireTransferFile(key);
                        if (source == null) break;
                        sources[leased.size()] = source.getPath();
                        leased.add(key);
                    }
                    if (leased.size() != ids.size()) {
                        result = BridgeResult.failure("INVALID_ARGUMENT", "Foreign or released file.");
                    } else if (!reserveDownload(id, limit)) {
                        result = BridgeResult.failure("RESOURCE_EXHAUSTED", "File quota exceeded.");
                    } else {
                        target = new File(ownedDirectory(), "mizar-transfer-" + id + (op == 1 ? ".gz" : ".bin"));
                        int size = HASHER.getDeclaredConstructor().newInstance()
                                .transformOwned(op, sources, target.getPath(), limit, () -> disposed);
                        if (size < 0 || size != target.length() || !registerDownload(id, target)) {
                            result = BridgeResult.failure(size == -2 ? "RESOURCE_EXHAUSTED" : "MEDIA_ERROR", "File transform failed.");
                        } else {
                            result = BridgeResult.success(map("id", id, "path", Uri.fromFile(target).toString(), "size", size));
                            registered = true;
                        }
                    }
                } catch (LinkageError | ReflectiveOperationException unavailable) {
                    result = BridgeResult.failure("UNSUPPORTED", "File transform unavailable.");
                } catch (RuntimeException | OutOfMemoryError failed) {
                    result = BridgeResult.failure("MEDIA_ERROR", "File transform failed.");
                } finally {
                    if (!registered) discardOwnedPartial(id, target);
                    for (String key : leased) releaseTransferFile(key);
                    hashing.set(false);
                }
                Map<String,Object> response = result;
                main.post(() -> {
                    if (disposed) discardDownload(id);
                    reply.complete(disposed ? BridgeResult.failure("CANCELLED", "File owner disposed.") : response);
                });
            });
        } catch (RuntimeException rejected) {
            hashing.set(false);
            reply.complete(BridgeResult.failure("CANCELLED", "File worker unavailable."));
        }
    }
    private void hashManagedFile(JSONObject args, BridgeResult.Once reply) throws JSONException {
        if (HASHER == null) {
            reply.complete(BridgeResult.failure("UNSUPPORTED", "Managed hashing is not installed.")); return;
        }
        if (args.length() != 1 || !(args.opt("fileId") instanceof String) ||
                args.getString("fileId").isEmpty() || args.getString("fileId").length() > 256)
            throw new JSONException("Expected one owned file ID");
        String id = args.getString("fileId");
        if (!hashing.compareAndSet(false, true)) {
            reply.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "A managed file hash is in progress.")); return;
        }
        File file = acquireTransferFile(id);
        if (file == null) {
            hashing.set(false);
            reply.complete(BridgeResult.failure("INVALID_ARGUMENT", "Managed hash requires a live owned file.")); return;
        }
        try {
            io.execute(() -> {
                Map<String,Object> result;
                try {
                    result = HASHER.getDeclaredConstructor().newInstance().hash(file, () -> disposed);
                } catch (LinkageError | ReflectiveOperationException unavailable) {
                    result = BridgeResult.failure("UNSUPPORTED", "Managed hashing is unavailable.");
                } catch (OutOfMemoryError exhausted) {
                    result = BridgeResult.failure("RESOURCE_EXHAUSTED", "Managed hash buffer unavailable.");
                } catch (Exception failed) {
                    result = BridgeResult.failure("MEDIA_ERROR", "Owned file could not be hashed.");
                } finally {
                    releaseTransferFile(id);
                    hashing.set(false);
                }
                Map<String,Object> response = result;
                main.post(() -> reply.complete(disposed
                        ? BridgeResult.failure("CANCELLED", "Managed hash owner disposed.") : response));
            });
        } catch (RuntimeException unavailable) {
            releaseTransferFile(id);
            hashing.set(false);
            reply.complete(BridgeResult.failure("CANCELLED", "Managed hash worker is unavailable."));
        }
    }
    private void readManagedFile(JSONObject args, BridgeResult.Once reply) throws JSONException {
        final boolean svga = args.length() == 3 && "svga".equals(args.opt("purpose"));
        final int limit = (svga ? 8 : 2) * 1024 * 1024;
        if ((!svga && args.length() != 2) || !(args.opt("fileId") instanceof String) || args.getString("fileId").isEmpty() || args.getString("fileId").length() > 256 || !(args.opt("maxBytes") instanceof Number) || args.getDouble("maxBytes") != limit) throw new JSONException("Invalid bounded managed read");
        final String id = args.getString("fileId"); final File file = acquireTransferFile(id);
        if (file == null) { reply.complete(BridgeResult.failure("INVALID_ARGUMENT", "Managed read requires a live owned file.")); return; }
        try { io.execute(() -> {
            Map<String, Object> result;
            try (InputStream input = new FileInputStream(file); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[16384]; int length; int total = 0;
                if (file.length() > limit) throw new IOException("budget");
                while ((length = input.read(buffer)) != -1) { if ((total += length) > limit) throw new IOException("budget"); output.write(buffer, 0, length); }
                result = disposed ? BridgeResult.failure("CANCELLED", "Managed read owner disposed.") : BridgeResult.success(map("base64", android.util.Base64.encodeToString(output.toByteArray(), android.util.Base64.NO_WRAP), "size", total));
            } catch (IOException error) { result = BridgeResult.failure("budget".equals(error.getMessage()) ? "RESOURCE_EXHAUSTED" : "MEDIA_ERROR", "Owned file cannot be read within its byte budget."); }
            finally { releaseTransferFile(id); }
            final Map<String, Object> response = result; main.post(() -> reply.complete(response));
        }); } catch (RuntimeException error) { releaseTransferFile(id); reply.complete(BridgeResult.failure("CANCELLED", "Managed read worker is unavailable.")); }
    }
    synchronized File acquireTransferFile(String id) {
        File file = files.get(id);
        if (disposed || deferredRelease.contains(id) || file == null || mediaOwner==null || !mediaOwner.safeFile(id,file)) return null;
        Integer count = transferLeases.get(id); transferLeases.put(id, count == null ? 1 : count + 1); return file;
    }
    /** Private exact reservation pin. Never makes a paused prefix a public file. */
    synchronized String pinCheckpointPartial(String resource, File part) {
        if (disposed || resource == null || !resource.matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
                || part == null || mediaOwner == null || checkpointPartialLeases.size() >= 16
                || !reservations.containsKey(resource) || files.containsKey(resource) || deferredRelease.contains(resource)
                || !mediaOwner.directory().equals(part.getParentFile()) || !part.getName().equals("mizar-transfer-" + resource + ".part")
                || !mediaOwner.safeFile(resource, part)) return null;
        return createCheckpointPin(resource);
    }
    /** Fresh restore owns a charged reservation before creating any payload. */
    synchronized String pinCheckpointReservation(String resource) {
        if (disposed || resource == null || !resource.matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
                || mediaOwner == null || !reservations.containsKey(resource) || files.containsKey(resource) || deferredRelease.contains(resource)) return null;
        return createCheckpointPin(resource);
    }
    private String createCheckpointPin(String resource) {
        // Called only under the Fragment monitor after exact own-reservation
        // validation. It cannot acquire a committed or arbitrary external file.
        if (checkpointPartialLeases.size() >= 16) return null;
        for (CheckpointPartialLease lease : checkpointPartialLeases.values()) if (lease.resource.equals(resource)) return null;
        Integer count = transferLeases.get(resource);
        if (count != null && (count < 1 || count == Integer.MAX_VALUE)) return null;
        String token = UUID.randomUUID().toString();
        if (checkpointPartialLeases.containsKey(token) || retiredCheckpointPartialLeases.contains(token)) return null;
        checkpointPartialLeases.put(token, new CheckpointPartialLease(resource));
        transferLeases.put(resource, count == null ? 1 : count + 1);
        return token;
    }
    /** A false result retains exact retirement authority; it is not an ACK. */
    synchronized boolean releaseCheckpointPartial(String token) {
        if (token == null) return false;
        CheckpointPartialLease lease = checkpointPartialLeases.get(token);
        if (lease == null) return retiredCheckpointPartialLeases.contains(token);
        if (!lease.decremented) {
            Integer count = transferLeases.get(lease.resource);
            if (count == null || count < 1) return false;
            if (count == 1) transferLeases.remove(lease.resource); else transferLeases.put(lease.resource, count - 1);
            lease.decremented = true;
        }
        if (deferredRelease.contains(lease.resource)) {
            if (held.contains(lease.resource) || transferLeases.containsKey(lease.resource) || !release(lease.resource)) return false;
            if (files.containsKey(lease.resource) || reservations.containsKey(lease.resource) || deferredRelease.contains(lease.resource)) return false;
        }
        checkpointPartialLeases.remove(token); retiredCheckpointPartialLeases.add(token);
        while (retiredCheckpointPartialLeases.size() > 16) retiredCheckpointPartialLeases.remove(retiredCheckpointPartialLeases.iterator().next());
        return true;
    }
    synchronized void releaseTransferFile(String id) {
        Integer stored = transferLeases.get(id); int count = stored == null ? 0 : stored;
        if (count <= 1) transferLeases.remove(id); else transferLeases.put(id, count - 1);
        if (deferredRelease.contains(id)) release(id);
    }
    private synchronized MizarFontFace.Lease acquireFontFile(String id){if(fontLeases.size()>=32)return null;File file=acquireTransferFile(id);if(file==null)return null;String token=UUID.randomUUID().toString();fontLeases.put(token,new FontLeaseRecord(id));return new MizarFontFace.Lease(token,file);}
    synchronized MizarVideoPlayer.Lease acquireVideoFile(String id){MizarFontFace.Lease lease=acquireFontFile(id);return lease==null?null:new MizarVideoPlayer.Lease(lease.token,lease.file);}
    synchronized boolean releaseVideoFile(String token){return releaseFontLease(token);}
    private synchronized boolean releaseFontLease(String token){FontLeaseRecord record=fontLeases.get(token);if(record==null)return true;if(!record.decremented){Integer count=transferLeases.get(record.id);if(count==null||count<1)return false;if(count==1)transferLeases.remove(record.id);else transferLeases.put(record.id,count-1);record.decremented=true;}if(deferredRelease.contains(record.id)&&!release(record.id))return false;fontLeases.remove(token);return true;}
    synchronized boolean reserveDownload(String id, long maximum) {
        if(disposed)return false;
        try{ownedDirectory();}catch(RuntimeException unavailable){return false;}
        if(!mediaOwner.reserve(id,maximum))return false;
        reservations.put(id, maximum); return true;
    }
    /** 仅供普通网络下载；其他受管写入继续使用 reserveDownload 的原有配额。 */
    synchronized boolean reserveStreamingDownload(String id, long bytes) {
        if(disposed)return false;
        try{ownedDirectory();}catch(RuntimeException unavailable){return false;}
        if(!mediaOwner.reserveStreaming(id,bytes))return false;
        reservations.put(id,bytes);return true;
    }
    private final java.util.concurrent.atomic.AtomicInteger managedWrites=new java.util.concurrent.atomic.AtomicInteger();
    MizarViewportCapture.Files viewportFiles(){return new MizarViewportCapture.Files(){
        public boolean release(String id){return MizarDeviceFragment.this.release(id);}
        public MizarManagedFileWriter.Files writer(){return new MizarManagedFileWriter.Files(){public boolean active(){return !disposed;}public File directory(){return ownedDirectory();}public boolean reserve(String id,long count){return reserveDownload(id,count);}public boolean commit(String id,File file){return registerDownload(id,file);}public void discard(String id,File file){if(!discardOwnedPartialSettled(id,file))throw new IllegalStateException("Managed cleanup remains pending.");}public String uri(File file){return Uri.fromFile(file).toString();}public OutputStream openExclusive(File file)throws Exception{return new FileOutputStream(android.system.Os.open(file.getPath(),android.system.OsConstants.O_CREAT|android.system.OsConstants.O_EXCL|android.system.OsConstants.O_WRONLY|android.system.OsConstants.O_NOFOLLOW,0600));}};}
    };}
    private void writeManagedFile(JSONObject args,BridgeResult.Once done){
        Map<String,Object> values=new LinkedHashMap<>();for(java.util.Iterator<String> keys=args.keys();keys.hasNext();){String key=keys.next();values.put(key,args.opt(key));}
        final byte[] bytes;try{bytes=MizarManagedFileWriter.decode(values);}catch(org.mizar.tasks.TaskFailure error){done.complete(BridgeResult.failure(error.code,"Invalid bounded managed bytes."));return;}
        if(managedWrites.incrementAndGet()>4){managedWrites.decrementAndGet();java.util.Arrays.fill(bytes,(byte)0);done.complete(BridgeResult.failure("RESOURCE_EXHAUSTED","Too many managed writes."));return;}
        MizarManagedFileWriter.Files port=new MizarManagedFileWriter.Files(){public boolean active(){return !disposed;}public File directory(){return ownedDirectory();}public boolean reserve(String id,long count){return reserveDownload(id,count);}public boolean commit(String id,File file){return registerDownload(id,file);}public void discard(String id,File file){if(!discardOwnedPartialSettled(id,file))throw new IllegalStateException("Managed cleanup remains pending.");}public String uri(File file){return Uri.fromFile(file).toString();}public OutputStream openExclusive(File file)throws Exception{return new FileOutputStream(android.system.Os.open(file.getPath(),android.system.OsConstants.O_CREAT|android.system.OsConstants.O_EXCL|android.system.OsConstants.O_WRONLY|android.system.OsConstants.O_NOFOLLOW,0600));}};
        try{io.execute(()->{Map<String,Object> data=null;String code=null;boolean physicalPending=false;try{data=MizarManagedFileWriter.write(bytes,port);}catch(MizarManagedFileWriter.Failure error){code=error.code;physicalPending=error.physicalPending;}finally{if(!physicalPending)managedWrites.decrementAndGet();}final Map<String,Object> result=data;final String failure=code;main.post(()->{if(disposed){if(result!=null)discardDownload((String)result.get("id"));done.complete(BridgeResult.failure("CANCELLED","Managed file owner disposed."));}else done.complete(failure==null?BridgeResult.success(result):BridgeResult.failure(failure,"Managed file bytes could not be retained."));});});}
        catch(RuntimeException error){managedWrites.decrementAndGet();java.util.Arrays.fill(bytes,(byte)0);done.complete(BridgeResult.failure("SYSTEM_ERROR","Managed write could not start."));}
    }
    private synchronized boolean reserveMedia(String id, long maximum) {
        // Unknown-size picker copies grow in durable 1 MiB chunks rather than
        // fsync a journal for every 64 KiB buffer. The reserved ceiling is still
        // charged before the first byte in each chunk is written.
        long ceiling=maximum==0?0:((maximum-1)/(1024*1024)+1)*(1024*1024);
        return reserveDownload(id,ceiling);
    }
    synchronized boolean registerDownload(String id, File file) {
        Long maximum = reservations.get(id);
        if (disposed || maximum == null || mediaOwner==null || !mediaOwner.commit(id,file)) return false;
        reservations.remove(id);
        files.put(id, file); return true;
    }
    synchronized boolean safeDownloadPartial(String id, File file) {
        return !disposed && reservations.containsKey(id) && mediaOwner != null && mediaOwner.safeFile(id, file);
    }
    synchronized void discardDownload(String id) { release(id); }
    synchronized void cancelDownloadReservation(String id) { if(!files.containsKey(id))release(id); }
    synchronized void discardOwnedPartial(String id, File file) {
        discardOwnedPartialSettled(id, file);
    }
    synchronized boolean discardOwnedPartialSettled(String id, File file) {
        if (file != null && file.exists()) files.put(id, file);
        return release(id);
    }
    private synchronized boolean release(String id) {
        if(!files.containsKey(id)&&!reservations.containsKey(id)&&!deferredRelease.contains(id))return true;
        if (held.contains(id) || transferLeases.containsKey(id)) { deferredRelease.add(id); return true; }
        if(mediaOwner!=null&&!mediaOwner.release(id)){deferredRelease.add(id);return false;}
        files.remove(id); reservations.remove(id); deferredRelease.remove(id); return true;
    }
    private synchronized boolean releasePreview() {
        held.clear();
        boolean released=true;for (String id : new ArrayList<>(deferredRelease))released&=release(id);return released;
    }
    void dispose() {
        disposed = true;
        // A prepared disclosure has no OS work to await. A dispatched request still retains its lease.
        if (permissionPurpose != null) permissionPurpose.cancelBeforeDispatch();
        if (imagePermissionPurpose != null) imagePermissionPurpose.cancelBeforeDispatch();
        if(clipboardImages!=null)clipboardImages.dispose();
        if(appLauncher!=null)appLauncher.dispose();
        if(mapNavigation!=null)mapNavigation.dispose();
        if(fontFace!=null)fontFace.dispose();
        if(albumSave!=null)albumSave.dispose();
        if(documentAccess!=null)documentAccess.dispose();
        if(documentShare!=null)documentShare.dispose();
        if (systemActions != null) systemActions.release();
        if (images != null) images.dispose();
        if(imagePixels!=null)imagePixels.dispose();
        if(uploadSnapshots!=null)uploadSnapshots.dispose();
        if(editorAssets!=null)editorAssets.dispose();
        if(wifiJoin!=null)wifiJoin.dispose();
        if (capture != null) capture.dispose();
        if (album != null) cancelAlbum(album, "CANCELLED", "Host disposed.");
        if (permissionRequest != null) permissionRequest.cancel();
        if (imagePermissionRequest != null) imagePermissionRequest.cancel();
        if (pending != null) pending.complete(BridgeResult.failure("CANCELLED", "Host disposed.")); pending = null;
        if (preview != null) preview.dismiss();
        synchronized (this) { held.clear(); for (String id : new ArrayList<>(files.keySet())) release(id); }
        // A queued read may already hold a file lease, and both picker copies
        // still own their slot. Drain cancelled work to its actual finally;
        // shutdownNow would silently discard runnables without cleanup.
        io.shutdown();
    }
    @Override public void onDestroy() {
        dispose(); Activity activity = getActivity();
        detachPermissionPurpose();
        if(documentAccess!=null)documentAccess.destroyed();
        if(documentShare!=null)documentShare.destroyed();
        // A logical runtime teardown keeps this Fragment for the real OS callback.
        // Actual host Activity destruction is the final native end if Android cannot deliver one.
        if (activity != null) {
            boolean changing = activity.isChangingConfigurations(), finishing = activity.isFinishing(), destroyed = activity.isDestroyed();
            if (permissionRequest != null) {
                permissionRequest.hostDestroyed(changing, finishing, destroyed);
                if (!permissionRequest.pending()) { if (permissionEvent != null) permissionEvent.complete(); permissionEvent = null; permissionRequest = null; permissionName = null; }
            }
            if (imagePermissionRequest != null) {
                imagePermissionRequest.hostDestroyed(changing, finishing, destroyed);
                if (!imagePermissionRequest.pending()) { if (imagePermissionEvent != null) imagePermissionEvent.complete(); imagePermissionEvent = null; imagePermissionRequest = null; imageSavePermission = null; }
            }
            if (permissionRequest == null && permissionPurpose != null) { permissionPurpose.complete(); permissionPurpose = null; }
            if (imagePermissionRequest == null && imagePermissionPurpose != null) { imagePermissionPurpose.complete(); imagePermissionPurpose = null; }
        }
        if (album == null || !album.copying) MizarCaptureService.releaseAlbum(this); super.onDestroy();
    }
    @Override public void onPause() { if (mapNavigation != null) mapNavigation.background(); super.onPause(); }
    @Override public void onStop() { if (systemActions != null) systemActions.release(); super.onStop(); }
}
