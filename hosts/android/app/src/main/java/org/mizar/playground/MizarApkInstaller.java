// Copyright 2026 Mizar. All rights reserved.
// Adapted from MizarAppUpgradeInstaller package validation and explicit FileProvider handoff.
// Mizar modifications: no DownloadManager, URLs, preferences/business IDs or auto-install;
// strict owned source, frozen private copy, complete signers/forward lineage, actual OS lifetime.
package org.mizar.playground;

import android.Manifest;
import android.app.Activity;
import android.content.*;
import android.content.pm.*;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import androidx.core.content.FileProvider;
import org.json.*;
import java.io.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;

/** Owned APK verification and explicitly requested system installer handoff, never silent install. */
final class MizarApkInstaller {
    interface Disposed { boolean value(); }
    private static final ExecutorService IO=Executors.newSingleThreadExecutor();
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Context app;
    private final MizarDeviceFragment files;
    private final Disposed runtimeDisposed;
    private final MizarApkInstallerFragment fragment;
    private boolean disposed;
    private Job active;
    private final Set<String> recent=new LinkedHashSet<>();
    private static final class Job {
        final ApkInstallPolicy.Arguments args; final boolean install; final BridgeResult.Once reply;
        final ApkInstallLease.Work work=new ApkInstallLease.Work();
        File source,staged; Uri uri; ApkInstallStaging staging; Map<String,Object> facts;
        Runnable expire;
        Job(ApkInstallPolicy.Arguments args,boolean install,BridgeResult.Once reply){this.args=args;this.install=install;this.reply=reply;}
    }
    MizarApkInstaller(Activity activity,MizarDeviceFragment files,Disposed runtimeDisposed) {
        this.app=activity.getApplicationContext();this.files=files;this.runtimeDisposed=runtimeDisposed;
        fragment=new MizarApkInstallerFragment();fragment.owner(this);
        activity.getFragmentManager().beginTransaction().add(fragment,"mizar-apk-"+UUID.randomUUID()).commit();
        activity.getFragmentManager().executePendingTransactions();
    }
    static boolean enabled(Context context) {
        try {
            PackageInfo info=context.getPackageManager().getPackageInfo(context.getPackageName(),PackageManager.GET_PERMISSIONS);
            return info.requestedPermissions!=null && Arrays.asList(info.requestedPermissions).contains(Manifest.permission.REQUEST_INSTALL_PACKAGES);
        }catch(PackageManager.NameNotFoundException|RuntimeException failure){return false;}
    }
    static Map<String,Object> capabilities(Context context) {
        boolean enabled=enabled(context); Boolean can=null;
        if(enabled && Build.VERSION.SDK_INT>=26) {
            try { can=context.getPackageManager().canRequestPackageInstalls(); }
            catch(RuntimeException ignored){can=null;}
        }
        Map<String,Object> data=new LinkedHashMap<>();data.put("platform","android");data.put("apkVerification",true);
        data.put("apkInstallation",enabled);data.put("requiresUnknownSourcesPermission",Build.VERSION.SDK_INT>=26);
        data.put("canRequestPackageInstalls",can);data.put("maxPackageBytes",ApkInstallPolicy.MAX_BYTES);return data;
    }
    static Map<String,Object> parse(String json) throws ApkInstallPolicy.Failure {
        if(json==null || json.length()>4096 || !StorageMigration.validJson(json))throw new ApkInstallPolicy.Failure("INVALID_ARGUMENT","APK arguments must be a bounded JSON object.");
        try {
            JSONObject object=new JSONObject(json);Map<String,Object> args=new LinkedHashMap<>();
            Iterator<String> keys=object.keys();while(keys.hasNext()){String key=keys.next();args.put(key,object.opt(key));}return args;
        }catch(JSONException failure){throw new ApkInstallPolicy.Failure("INVALID_ARGUMENT","Invalid APK arguments.");}
    }
    void invoke(String action,String json,BridgeResult.Once reply) {
        try {
            ApkInstallPolicy.Arguments args=ApkInstallPolicy.arguments(action,parse(json));
            if(disposed || runtimeDisposed.value()){reply.complete(BridgeResult.failure("CANCELLED","APK owner disposed."));return;}
            if("cancelAppInstall".equals(action)) {
                if(active!=null && active.args.requestId.equals(args.requestId))cancel(active,"CANCELLED","APK request cancelled.");
                reply.complete(BridgeResult.success(null));return;
            }
            if("getAppInstallCapabilities".equals(action)){reply.complete(BridgeResult.success(capabilities(app)));return;}
            if("openAppInstallSettings".equals(action)){openSettings(reply);return;}
            if("installAppPackage".equals(action))requireInstallationPermission();
            if(active!=null || recent.contains(args.requestId))throw new ApkInstallPolicy.Failure("RESOURCE_EXHAUSTED","An APK request or installer handoff still owns its resources.");
            Job job=new Job(args,"installAppPackage".equals(action),reply);
            if(!ApkInstallLease.PROCESS.acquire(job))throw new ApkInstallPolicy.Failure("RESOURCE_EXHAUSTED","Another APK owner is still active.");
            job.source=files.acquireTransferFile(args.fileId);
            if(job.source==null){ApkInstallLease.PROCESS.finish(job,true);throw new ApkInstallPolicy.Failure("INVALID_ARGUMENT","APK requires a live file owned by this runtime.");}
            recent.add(args.requestId);if(recent.size()>1024)recent.remove(recent.iterator().next());active=job;
            job.expire=()->cancel(job,"TIMEOUT","APK request timed out.");main.postDelayed(job.expire,args.timeout);
            try {IO.execute(()->verify(job));}
            catch(RuntimeException failure){job.work.ioFinished();files.releaseTransferFile(args.fileId);job.source=null;finish(job,BridgeResult.failure("SYSTEM_ERROR","APK worker is unavailable."));}
        }catch(ApkInstallPolicy.Failure failure){reply.complete(BridgeResult.failure(failure.code,failure.getMessage()));}
        catch(RuntimeException failure){reply.complete(BridgeResult.failure("SYSTEM_ERROR","APK system operation is unavailable."));}
    }
    private void verify(Job job) {
        Map<String,Object> result;
        try {
            check(job); long size;String hash;
            try(FileInputStream input=new FileInputStream(job.source)) {
                size=input.getChannel().size();ApkInstallPolicy.size(size);
                job.staging=new ApkInstallStaging(app.getFilesDir(),MizarApkInstaller::stagingKind);job.staged=job.staging.create(size);
                hash=job.staging.copy(job.staged,input,size,()->check(job));
            }
            check(job);
            if(job.args.sha256!=null && !job.args.sha256.equals(hash))throw new ApkInstallPolicy.Failure("INVALID_ARGUMENT","APK SHA-256 integrity check failed.");
            job.staging.archiveBudget(job.staged,()->check(job));check(job);
            int flags=Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES;
            PackageManager manager=app.getPackageManager();
            // GET_SIGNING_CERTIFICATES/GET_SIGNATURES requests platform certificate collection and verification.
            PackageInfo archive=manager.getPackageArchiveInfo(job.staged.getAbsolutePath(),flags);
            if(archive==null || archive.splitNames!=null && archive.splitNames.length>0)throw ApkInstallPolicy.invalidPackage();
            PackageInfo current=manager.getPackageInfo(app.getPackageName(),flags);
            ApkInstallPolicy.Identity installed=identity(current),candidate=identity(archive);
            String policy=ApkInstallPolicy.validate(installed,candidate);check(job);
            job.facts=ApkInstallPolicy.result(candidate,size,hash,policy);result=BridgeResult.success(job.facts);
        }catch(ApkInstallPolicy.Failure failure){result=BridgeResult.failure(failure.code,failure.getMessage());}
        catch(Exception failure){result=BridgeResult.failure("SYSTEM_ERROR","APK could not be copied or inspected safely.");}
        finally {job.work.ioFinished();files.releaseTransferFile(job.args.fileId);job.source=null;}
        final Map<String,Object> completed=result;
        // The worker is truly done; cancellation/dispose cannot make a late package eligible for handoff.
        main.post(()->finish(job,completed));
    }
    // lstat 从 API 21 起可用，兼容 minSdk 23；不引入 API 26 才有的 java.nio.file。
    private static ApkInstallStaging.Kind stagingKind(File file) throws IOException {
        try {
            int mode=Os.lstat(file.getPath()).st_mode;
            if(OsConstants.S_ISDIR(mode))return ApkInstallStaging.Kind.DIRECTORY;
            if(OsConstants.S_ISREG(mode))return ApkInstallStaging.Kind.REGULAR;
            return ApkInstallStaging.Kind.OTHER;
        } catch(ErrnoException failure) {
            if(failure.errno==OsConstants.ENOENT)return ApkInstallStaging.Kind.MISSING;
            throw new IOException("无法检查 APK 暂存节点",failure);
        }
    }
    private void finish(Job job,Map<String,Object> result) {
        if(active!=job)return;
        if(!result.containsKey("error") && job.install && !job.work.cancelled() && !disposed && !runtimeDisposed.value()) {
            try {
                requireInstallationPermission();Activity activity=fragment.getActivity();
                if(activity==null || activity.isFinishing() || activity.isDestroyed() || !activity.hasWindowFocus())
                    throw new ApkInstallPolicy.Failure("CANCELLED","Installer handoff requires an active foreground host.");
                Uri uri=FileProvider.getUriForFile(app,app.getPackageName()+".mizar.apk.files",job.staged);job.uri=uri;
                Intent intent=new Intent(Intent.ACTION_INSTALL_PACKAGE).setDataAndType(uri,"application/vnd.android.package-archive")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).putExtra(Intent.EXTRA_RETURN_RESULT,true);
                intent.setClipData(ClipData.newRawUri("APK installer",uri));
                fragment.launch(intent);
                if(!job.work.handoff())throw new IllegalStateException("handoff");
                main.removeCallbacks(job.expire);
                job.reply.complete(BridgeResult.success(handoff(job.facts)));return;
            }catch(ApkInstallPolicy.Failure failure){result=BridgeResult.failure(failure.code,failure.getMessage());}
            catch(SecurityException failure){result=BridgeResult.failure("PERMISSION_DENIED","System installer permission was not granted.");}
            catch(RuntimeException failure){result=BridgeResult.failure("SYSTEM_ERROR","System installer could not accept this handoff.");}
        }
        cleanup(job,result);
    }
    private static Map<String,Object> handoff(Map<String,Object> facts) {
        Map<String,Object> data=new LinkedHashMap<>();data.put("status","handed-off");data.put("packageId",facts.get("packageId"));data.put("versionCode",facts.get("versionCode"));return data;
    }
    private void cleanup(Job job,Map<String,Object> result) {
        if(!job.work.canCleanup())return;
        main.removeCallbacks(job.expire);
        boolean revoked=true;
        if(job.uri!=null)try{app.revokeUriPermission(job.uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);job.uri=null;}catch(RuntimeException failure){revoked=false;}
        boolean removed=revoked && (job.staging==null || job.staging.discard(job.staged));job.work.cleanupFinished(removed);
        if(job.work.settled()){ApkInstallLease.PROCESS.finish(job,true);if(active==job)active=null;}
        // Failed deletion is not success, and does not free the physical quota/process slot.
        if(!removed)result=BridgeResult.failure("SYSTEM_ERROR","APK staging cleanup did not complete; resources remain reserved.");
        if(job.work.cancelled() || disposed || runtimeDisposed.value())result=BridgeResult.failure("CANCELLED","APK request cancelled.");
        job.reply.complete(result);removeIfDisposed();
    }
    private void requireInstallationPermission() throws ApkInstallPolicy.Failure {
        if(!enabled(app))throw new ApkInstallPolicy.Failure("UNSUPPORTED","APK installation is not enabled in this host manifest.");
        if(Build.VERSION.SDK_INT>=26 && !app.getPackageManager().canRequestPackageInstalls())
            throw new ApkInstallPolicy.Failure("PERMISSION_DENIED","Allow this application as an installation source in system settings, then explicitly retry.");
    }
    private void openSettings(BridgeResult.Once reply) throws ApkInstallPolicy.Failure {
        if(!enabled(app) || Build.VERSION.SDK_INT<26)throw new ApkInstallPolicy.Failure("UNSUPPORTED","Per-application installation source settings are unavailable.");
        Activity activity=fragment.getActivity();
        if(activity==null || activity.isFinishing() || activity.isDestroyed() || !activity.hasWindowFocus())throw new ApkInstallPolicy.Failure("CANCELLED","Installation settings require an active foreground host.");
        activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+app.getPackageName())));
        Map<String,Object> data=new LinkedHashMap<>();data.put("status","handed-off");reply.complete(BridgeResult.success(data));
    }
    private void check(Job job) throws ApkInstallPolicy.Failure {
        if(job.work.cancelled() || runtimeDisposed.value())throw new ApkInstallPolicy.Failure("CANCELLED","APK request cancelled.");
    }
    private static ApkInstallPolicy.Identity identity(PackageInfo info) throws Exception {
        if(info==null)throw ApkInstallPolicy.invalidPackage();
        Signature[] actual; Signature[] history;boolean multiple;
        if(Build.VERSION.SDK_INT>=28) {
            if(info.signingInfo==null)throw ApkInstallPolicy.invalidPackage();
            multiple=info.signingInfo.hasMultipleSigners();actual=info.signingInfo.getApkContentsSigners();
            history=multiple?null:info.signingInfo.getSigningCertificateHistory();
        }else{actual=info.signatures;multiple=actual!=null && actual.length>1;history=multiple?null:actual;}
        List<String> signers=digests(actual),lineage=history==null?Collections.emptyList():digests(history);
        long code=Build.VERSION.SDK_INT>=28?info.getLongVersionCode():info.versionCode;
        return new ApkInstallPolicy.Identity(info.packageName,info.versionName,code,signers,lineage,multiple);
    }
    private static List<String> digests(Signature[] signatures) throws Exception {
        if(signatures==null || signatures.length==0)throw ApkInstallPolicy.invalidPackage();
        List<String> hashes=new ArrayList<>();MessageDigest digest=MessageDigest.getInstance("SHA-256");
        for(Signature signature:signatures){if(signature==null)throw ApkInstallPolicy.invalidPackage();hashes.add(hex(digest.digest(signature.toByteArray())));}return hashes;
    }
    private static String hex(byte[] bytes){StringBuilder text=new StringBuilder();for(byte value:bytes)text.append(String.format(Locale.US,"%02x",value&255));return text.toString();}
    private void cancel(Job job,String code,String message) {
        // No API here can revoke a system installation already explicitly handed off.
        if(job.work.handedOff() && !job.work.canCleanup())return;
        job.work.cancel();job.reply.complete(BridgeResult.failure(code,message));
        if(job.work.canCleanup())cleanup(job,BridgeResult.failure(code,message));
    }
    void installerReturned() {
        Job job=active;if(job==null || !job.work.handedOff())return;
        job.work.osFinished();cleanup(job,BridgeResult.success(null));
    }
    void dispose() {disposed=true;if(active!=null)cancel(active,"CANCELLED","APK owner disposed.");removeIfDisposed();}
    void hostDestroyed() {
        disposed=true;
        // Final host destruction is NOT proof that an external installer stopped reading.
        // Preserve the private file/slot when its OS result can no longer be delivered.
        if(active!=null)cancel(active,"CANCELLED","APK host destroyed.");
    }
    private void removeIfDisposed() {
        if(disposed && active==null && fragment.isAdded() && fragment.getFragmentManager()!=null)
            fragment.getFragmentManager().beginTransaction().remove(fragment).commitAllowingStateLoss();
    }
}
