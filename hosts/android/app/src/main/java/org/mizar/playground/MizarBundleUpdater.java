// Adapted from the original Mizar updater; generalized configuration and host ownership.
// Copyright 2026 Mizar. All rights reserved.
package org.mizar.playground;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.util.Log;
import org.mizar.playground.BuildConfig;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 业务包热更新（内置兜底 + 远程包），设计见 docs/app-update.md。
 *
 * <p>本地目录 files/mizar-bundles/：state.json 记录 current / previous / pending（sha256，空串表示安装包内置的
 * assets/mizar/main.lynx.bundle）、坏包名单、清单 ETag 和启动确认状态；每个校验通过的包放在 {@code <sha>/main.lynx.bundle}。
 * 只访问内置 bundleBaseURL。bundleRevision 决定顺序，SHA-256 决定内容和完整性。
 */
public final class MizarBundleUpdater {
  public interface ReadyListener {
    void onBundleReady();
  }

  public interface StartupListener {
    /** Main-thread, exactly once; null means the installed builtin bundle. */
    void onStartupBundleReady(byte[] data);
  }

  private static final String TAG = "MizarBundleUpdater";
  public static final String BUILTIN_ASSET = "main.lynx.bundle";
  private static final String ROOT_DIR = "mizar-bundles";
  private static final String BUNDLE_FILE = "main.lynx.bundle";
  private static final String MANIFEST_FILE = "bundle-manifest.json";
  private static final long CHECK_INTERVAL_MS = 60_000L;
  private static final int MAX_BUNDLE_BYTES = TemplateBundleReader.MAX_BUNDLE_BYTES;
  private static final int MAX_BAD_ENTRIES = 20;
  /** 连续这么多次冷启动都没等到新包的启动确认（多半是闪退），下次启动直接回退。 */
  private static final int MAX_UNCONFIRMED_BOOTS = 2;
  private static final Pattern SHA256 = Pattern.compile("^[0-9a-f]{64}$");
  private static final Pattern BUNDLE_NAME = Pattern.compile("^main\\.([0-9a-f]{12})\\.lynx\\.bundle$");

  private static volatile MizarBundleUpdater sShared;

  private final Context mContext;
  private final File mRoot;
  private final boolean mPackagedBundleOnly =
      "explorer".equals(BuildConfig.FLAVOR);
  private final ExecutorService mExecutor = Executors.newSingleThreadExecutor();
  private final Handler mMainHandler = new Handler(Looper.getMainLooper());
  private String mCurrent = "";
  private String mPrevious = "";
  private String mPending = "";
  private String mEtag = "";
  private String mHostStamp = "";
  private String mBuiltinSha = "";
  private final long mBuiltinRevision;
  private long mAcceptedRevision;
  private boolean mAwaitingBoot;
  private int mUnconfirmedBoots;
  private final Set<String> mBad = new HashSet<>();
  private final MizarBundleBootAttempts mBootAttempts = new MizarBundleBootAttempts();
  private long mLastCheckAt;
  private boolean mChecking;
  // A failed journal commit disables network/activation for this process. Never
  // execute an unjournaled candidate or delete recoverable cache afterwards.
  private volatile boolean mStateFailed;
  private String mStagingSha = "";
  private ReadyListener mReadyListener;
  private StartupRequest mStartupRequest;
  private final MizarStartupUpdateGate mStartupGate = new MizarStartupUpdateGate();
  private byte[] mStartupFallback;
  private final Runnable mStartupTimeout = this::finishStartup;

  public static MizarBundleUpdater shared(Context context) {
    if (sShared == null) {
      synchronized (MizarBundleUpdater.class) {
        if (sShared == null) sShared = new MizarBundleUpdater(context.getApplicationContext());
      }
    }
    return sShared;
  }

  private MizarBundleUpdater(Context context) {
    mContext = context;
    mRoot = new File(context.getFilesDir(), ROOT_DIR);
    MizarHostConfig config = MizarHostConfig.read(context);
    mBuiltinRevision = revision(config.bundleRevision);
    loadState();
    syncHostStamp();
    String sha = validSha(config.builtinSha);
    if (!sha.isEmpty()) mBuiltinSha = sha;
    if (mPackagedBundleOnly) resetToPackagedBundle();
  }

  // 即使恢复了旧数据，刚同意协议也直接使用本地页面，不抢首屏查包或切包。
  synchronized void selectLocalStartup() {
    mStartupGate.selectLocal();
  }

  /** 系统启动图已移除；只把检查交给工作线程，不等待清单、下载或验包。 */
  synchronized void firstScreenPresented() {
    if (!isEnabled() || !mStartupGate.claimFirstScreenCheck()) return;
    // 重新同意协议时磁盘上可能已有待用包，首屏之前不能发布。
    if (hasNavigationPending() && mReadyListener != null) mMainHandler.post(mReadyListener::onBundleReady);
    startCheck("first-screen", false);
  }

  synchronized boolean needsLaunchCheck() {
    return isEnabled() && mStartupGate.needsLaunchCheck();
  }

  // ---------------------------------------------------------------------------------------------
  // 启动与换包

  /**
   * 冷启动时调用一次：pending 转正；上次换上的新包连续起不来就回退。返回本次要加载的包字节，null 表示用内置包。
   */
  private synchronized byte[] readStartupBundle() {
    if (mPackagedBundleOnly || mStateFailed) return null;
    if (mAwaitingBoot && mUnconfirmedBoots >= MAX_UNCONFIRMED_BOOTS) {
      Log.w(TAG, "new bundle never confirmed boot, rolling back: " + shortSha(mCurrent));
      rollbackLocked();
    } else if (!mPending.isEmpty()) {
      promotePendingLocked();
    }
    return readCurrentLocked();
  }

  /** 前端 applyPendingBundle：pending 转正并返回新包字节；没有可用的 pending 时 null。 */
  public byte[] promotePendingForApply() { return promotePendingForApply(false); }

  synchronized byte[] promotePendingForApply(boolean afterNavigation) {
    if (!hasPending() && !(afterNavigation && hasNavigationPending())) return null;
    if (!promotePendingLocked()) return null;
    byte[] data = readCurrentLocked();
    if (data == null) {
      // 文件被清掉或损坏：已经在 readCurrentLocked 里回到内置包，这次不算换包。
      return null;
    }
    if (afterNavigation) mStartupGate.promotedAfterNavigation();
    return data;
  }

  /** 读当前包（换包重建、回退重建都走这里）；null 表示内置包。 */
  public synchronized byte[] readCurrentBundle() {
    if (mPackagedBundleOnly || mStateFailed) return null;
    return readCurrentLocked();
  }

  /** Called immediately before business-bundle render, never while waiting for the launch check. */
  public synchronized boolean markBundleLoadStarted() {
    if (mStateFailed) return true; // Host already selected the installed builtin.
    if (mPackagedBundleOnly) return true;
    if (!mBootAttempts.claim(mCurrent, mAwaitingBoot)) return true;
    mUnconfirmedBoots += 1;
    if (!saveStateLocked()) { mCurrent = ""; mAwaitingBoot = false; mUnconfirmedBoots = 0; return false; }
    return true;
  }

  public synchronized boolean isAwaitingBoot() {
    return !mPackagedBundleOnly && !mStateFailed && mAwaitingBoot;
  }
  public synchronized boolean isEnabled() { return !mPackagedBundleOnly && !mStateFailed; }

  public synchronized boolean hasPending() {
    return isEnabled() && !mPending.isEmpty() && mStartupGate.allowsPending();
  }

  synchronized boolean hasNavigationPending() {
    return isEnabled() && !mPending.isEmpty() && mStartupGate.navigationOnly();
  }

  /** 前端报告新包首屏已挂载。 */
  public synchronized boolean reportBooted() {
    if (mPackagedBundleOnly || mStateFailed) return true;
    if (!mAwaitingBoot && mUnconfirmedBoots == 0) return true;
    Log.i(TAG, "bundle boot confirmed: " + shortSha(mCurrent));
    mAwaitingBoot = false;
    mUnconfirmedBoots = 0;
    return saveStateLocked();
  }

  /** 新包起不来（超时或加载失败）：拉黑它，回到上一版或内置包。返回 true 表示确实换了包，需要重建页面。 */
  public synchronized boolean rollbackUnbootedBundle(String reason) {
    if (mPackagedBundleOnly || mStateFailed) return false;
    if (!mAwaitingBoot || mCurrent.isEmpty()) return false;
    Log.w(TAG, "rolling back bundle " + shortSha(mCurrent) + ": " + reason);
    rollbackLocked();
    return true;
  }

  public synchronized String currentLabel() {
    return mPackagedBundleOnly || mStateFailed || mCurrent.isEmpty() ? "builtin" : shortSha(mCurrent);
  }

  public synchronized void setReadyListener(ReadyListener listener) {
    mReadyListener = listener;
  }

  public synchronized void clearReadyListener(ReadyListener listener) {
    if (mReadyListener == listener) mReadyListener = null;
  }

  /**
   * Main-thread launch gate. Freeze the already available local fallback, then check/download.
   * Failure/no update returns immediately; the entire network + verification wait is capped at 5s.
   * The download may finish later, but it cannot reopen or replace this launch's chosen page.
   */
  public StartupRequest prepareStartup(StartupListener listener) {
    if (mPackagedBundleOnly || mStateFailed) {
      StartupRequest request;
      synchronized (this) {
        if (mStartupRequest != null) mStartupRequest.cancel();
        request = new StartupRequest(listener);
        mStartupRequest = request;
      }
      // Asynchronous delivery lets the Activity store its request before the callback fires.
      mMainHandler.post(() -> deliverPackagedToStartup(request));
      return request;
    }
    StartupRequest request;
    boolean firstLaunch;
    boolean waiting;
    synchronized (this) {
      if (mStartupRequest != null) mStartupRequest.cancel();
      firstLaunch = mStartupGate.begin(SystemClock.elapsedRealtime());
      // Exactly once per process. Only select/read here; crash-loop counting starts at render.
      if (firstLaunch) mStartupFallback = readStartupBundle();
      request = new StartupRequest(listener);
      mStartupRequest = request;
      waiting = mStartupGate.isWaiting();
    }
    if (firstLaunch) {
      mMainHandler.postDelayed(mStartupTimeout,
          mStartupGate.remainingMillis(SystemClock.elapsedRealtime()));
      // 冷启动只检查一次，重建 Activity 时复用同一份结果。
      startCheck("launch", true);
    } else if (!waiting) {
      // Do not promote a launch download that missed its deadline during Activity recreation.
      // Read current, not a stale first-launch snapshot: a foreground update may have run since.
      mMainHandler.post(() -> deliverCurrentToStartup(request));
    }
    return request;
  }

  public final class StartupRequest {
    private StartupListener mListener;

    private StartupRequest(StartupListener listener) {
      mListener = listener;
    }

    /** Detach this Activity only: the process-owned deadline/check survive Activity recreation. */
    public void cancel() {
      synchronized (MizarBundleUpdater.this) {
        mListener = null;
        if (mStartupRequest == this) mStartupRequest = null;
      }
    }
  }

  private void finishStartup() {
    StartupListener listener;
    byte[] data;
    synchronized (this) {
      MizarStartupUpdateGate.Decision decision = mStartupGate.finish(SystemClock.elapsedRealtime());
      if (decision == MizarStartupUpdateGate.Decision.IGNORE) return;
      boolean fallback = decision == MizarStartupUpdateGate.Decision.USE_STARTUP_FALLBACK;
      data = mStartupFallback;
      if (!fallback && !mPending.isEmpty()) {
        promotePendingLocked();
        data = readCurrentLocked();
      }
      listener = takeStartupListenerLocked();
      mStartupFallback = null;
      Log.i(TAG, "launch bundle selected: " + currentLabel()
          + (fallback ? " (5s fallback)" : " (check complete)"));
    }
    mMainHandler.removeCallbacks(mStartupTimeout);
    if (listener != null) listener.onStartupBundleReady(data);
  }

  private void deliverCurrentToStartup(StartupRequest request) {
    StartupListener listener;
    byte[] data;
    synchronized (this) {
      if (mStartupRequest != request) return;
      data = readCurrentLocked();
      listener = takeStartupListenerLocked();
    }
    if (listener != null) listener.onStartupBundleReady(data);
  }

  private void deliverPackagedToStartup(StartupRequest request) {
    StartupListener listener;
    synchronized (this) {
      if (mStartupRequest != request) return;
      listener = takeStartupListenerLocked();
    }
    if (listener != null) listener.onStartupBundleReady(null);
  }

  private StartupListener takeStartupListenerLocked() {
    if (mStartupRequest == null) return null;
    StartupListener listener = mStartupRequest.mListener;
    mStartupRequest.mListener = null;
    mStartupRequest = null;
    return listener;
  }

  private boolean promotePendingLocked() {
    if (mStateFailed) return false;
    String oldCurrent = mCurrent, oldPrevious = mPrevious, oldPending = mPending;
    boolean oldAwaiting = mAwaitingBoot; int oldBoots = mUnconfirmedBoots;
    String next = mPending;
    mPending = "";
    if (next.equals(mCurrent) || !bundleFile(next).isFile()) {
      saveStateLocked();
      return false;
    }
    if (!mCurrent.isEmpty()) mPrevious = mCurrent;
    mCurrent = next;
    mAwaitingBoot = true;
    mUnconfirmedBoots = 0;
    Log.i(TAG, "promoted bundle " + shortSha(next));
    if (!saveStateLocked()) { mCurrent = oldCurrent; mPrevious = oldPrevious; mPending = oldPending; mAwaitingBoot = oldAwaiting; mUnconfirmedBoots = oldBoots; return false; }
    cleanupLocked();
    return true;
  }

  private void rollbackLocked() {
    if (!mCurrent.isEmpty()) addBadLocked(mCurrent);
    String fallback = "";
    if (!mPrevious.isEmpty() && !mBad.contains(mPrevious) && bundleFile(mPrevious).isFile()) {
      fallback = mPrevious;
    }
    mCurrent = fallback;
    mPrevious = "";
    if (mBad.contains(mPending)) mPending = "";
    mAwaitingBoot = false;
    mUnconfirmedBoots = 0;
    saveStateLocked();
    cleanupLocked();
  }

  private byte[] readCurrentLocked() {
    if (mStateFailed || mCurrent.isEmpty()) return null;
    File file = bundleFile(mCurrent);
    byte[] data = null;
    try (InputStream input = new FileInputStream(file)) {
      data = TemplateBundleReader.readLocal(input);
      if (!mCurrent.equals(hex(MessageDigest.getInstance("SHA-256").digest(data)))) data = null;
    } catch (Exception error) {
      data = null;
      Log.w(TAG, "current bundle unreadable, using builtin: " + error.getMessage());
    }
    if (data == null || data.length == 0) {
      mCurrent = "";
      mAwaitingBoot = false;
      mUnconfirmedBoots = 0;
      saveStateLocked();
      return null;
    }
    return data;
  }

  // ---------------------------------------------------------------------------------------------
  // 检测与下载

  /** 真实后台返回不受上次检查的 60 秒限制；并发请求仍合并。 */
  public void checkForUpdate(String reason) {
    if (mPackagedBundleOnly || mStateFailed) return;
    boolean foreground = "foreground".equals(reason);
    ReadyListener deferredReady = null;
    synchronized (this) {
      if (mStartupGate.isWaiting() || mStartupGate.awaitingPresentation()) return;
      if (foreground) {
        mStartupGate.returnedToForeground();
        if (!mPending.isEmpty()) deferredReady = mReadyListener;
      }
    }
    if (deferredReady != null) mMainHandler.post(deferredReady::onBundleReady);
    startCheck(reason, foreground);
  }

  private void startCheck(String reason, boolean force) {
    if (mPackagedBundleOnly || mStateFailed) return;
    synchronized (this) {
      long now = SystemClock.elapsedRealtime();
      if (mChecking || (!force && mLastCheckAt != 0 && now - mLastCheckAt < CHECK_INTERVAL_MS)) return;
      mChecking = true;
      mLastCheckAt = now;
    }
    mExecutor.execute(() -> {
      try {
        runCheck(reason);
      } catch (Throwable error) {
        Log.w(TAG, "update check failed (" + reason + "): " + error);
      } finally {
        boolean startupWaiting;
        synchronized (this) {
          mChecking = false;
          startupWaiting = mStartupGate.isWaiting();
        }
        if (startupWaiting) mMainHandler.post(this::finishStartup);
      }
    });
  }

  private void runCheck(String reason) throws Exception {
    String base = manifestBaseUrl();
    if (base.isEmpty()) return;
    String etag;
    synchronized (this) {
      if (mStateFailed) return;
      if (!cleanupLocked()) throw new IOException("previous cache cleanup is incomplete");
      etag = mEtag;
    }
    HttpURLConnection connection = open(new URL(base + MANIFEST_FILE));
    String newEtag, body;
    try {
    if (!etag.isEmpty()) connection.setRequestProperty("If-None-Match", etag);
    int status = connection.getResponseCode();
    if (status == HttpURLConnection.HTTP_NOT_MODIFIED) {
      connection.disconnect();
      return;
    }
    if (status != HttpURLConnection.HTTP_OK) {
      connection.disconnect();
      Log.i(TAG, "manifest unavailable (" + reason + "): HTTP " + status);
      return;
    }
    newEtag = connection.getHeaderField("ETag");
    try (InputStream input = connection.getInputStream()) {
      body = new String(readStream(input, 256 * 1024), StandardCharsets.UTF_8);
    }
    } finally { connection.disconnect(); }

    JSONObject manifest = new JSONObject(body);
    long revision = revision(manifest.opt("bundleRevision"));
    if (!isNewer(revision, mBuiltinRevision, mAcceptedRevision)) {
      Log.i(TAG, "skip stale or unversioned bundle: remote=" + revision
          + " builtin=" + mBuiltinRevision + " accepted=" + mAcceptedRevision);
      rememberEtag(newEtag);
      return;
    }
    JSONObject bundle = manifest.optJSONObject("bundle");
    Object schema = manifest.opt("schema"), bytes = bundle == null ? null : bundle.opt("size");
    if (!(schema instanceof Number) || ((Number)schema).doubleValue() != 1 || bundle == null || !(bytes instanceof Number) || ((Number)bytes).doubleValue() != Math.rint(((Number)bytes).doubleValue())) throw new IOException("unsupported manifest");
    if (!(bundle.opt("file") instanceof String) || !(bundle.opt("sha256") instanceof String) || manifest.has("minHostVersion") && !(manifest.opt("minHostVersion") instanceof String)) throw new IOException("invalid manifest types");
    String file = bundle.optString("file");
    String sha = bundle.optString("sha256").toLowerCase(Locale.ROOT);
    long size = bundle.optLong("size", -1);
    java.util.regex.Matcher name = BUNDLE_NAME.matcher(file);
    if (!SHA256.matcher(sha).matches() || !name.matches() || !sha.startsWith(name.group(1))
        || size <= 0 || size > MAX_BUNDLE_BYTES) {
      throw new IOException("invalid manifest bundle entry");
    }
    String minHost = manifest.optString("minHostVersion", "");
    if (!minHost.isEmpty() && (!validHostVersion(minHost) || !validHostVersion(BuildConfig.VERSION_NAME))) throw new IOException("invalid numeric host version");
    if (!minHost.isEmpty() && compareVersions(BuildConfig.VERSION_NAME, minHost) < 0) {
      Log.i(TAG, "remote bundle needs host " + minHost + ", current host " + BuildConfig.VERSION_NAME);
      rememberEtag(newEtag);
      return;
    }
    String builtinSha = builtinSha();
    synchronized (this) {
      boolean sameCurrent = sha.equals(mCurrent) || (mCurrent.isEmpty() && sha.equals(builtinSha));
      if (sameCurrent || sha.equals(mPending) || mBad.contains(sha)) {
        if (!mBad.contains(sha)) {
          if (sameCurrent) mPending = "";
          mAcceptedRevision = revision;
        }
        mEtag = newEtag != null ? newEtag : "";
        saveStateLocked();
        return;
      }
    }

    File target = bundleFile(sha);
    synchronized (this) { if (mStateFailed) return; mStagingSha = sha; }
    try {
    if (!target.isFile() || target.length() != size || !sha.equals(sha256(target))) {
      download(base, file, sha, size, target, manifest.optJSONObject("inlineDelta"));
    }
    ReadyListener listener;
    synchronized (this) {
      if (mStateFailed) return;
      if (mBad.contains(sha)) return;
      if (sha.equals(builtinSha) && mCurrent.isEmpty()) return;
      String oldPending = mPending, oldEtag = mEtag;
      long oldRevision = mAcceptedRevision;
      mAcceptedRevision = revision;
      mPending = sha.equals(mCurrent) ? "" : sha;
      mEtag = newEtag != null ? newEtag : "";
      if (!saveStateLocked()) { mAcceptedRevision = oldRevision; mPending = oldPending; mEtag = oldEtag; throw new IOException("bundle state could not be committed"); }
      cleanupLocked();
      listener = hasPending() || hasNavigationPending() ? mReadyListener : null;
      Log.i(TAG, "bundle ready: " + shortSha(sha) + " (" + reason + ")");
    }
    if (listener != null) mMainHandler.post(listener::onBundleReady);
    } finally { synchronized (this) { if (mStagingSha.equals(sha)) mStagingSha = ""; } }
  }

  private void download(String base, String file, String sha, long size, File target, JSONObject delta) throws Exception {
    File staging = new File(mRoot, "staging");
    if (!staging.mkdirs() && !isCacheDirectory(staging)) throw new IOException("cannot create staging");
    File temp = new File(staging, sha + ".part");
    try {
      if (!deleteRecursively(temp)) throw new IOException("stale partial bundle");
      boolean assembled = false;
      if (delta != null) {
        String current;
        synchronized (this) { current = mCurrent; }
        File local = current.isEmpty() ? null : bundleFile(current);
        try {
          assembled = MizarInlineDelta.assemble(delta, sha, size, temp, local, readSegments(local),
              MizarHostConfig.read(mContext).inlineSegments(),
              () -> mContext.getAssets().open(BUILTIN_ASSET),
              (path, hash, length, dest) -> downloadVerified(base + path, hash, length, dest))
              && temp.length() == size && sha.equals(sha256(temp));
        } catch (Exception invalid) {
          Log.i(TAG, "inline delta unavailable; retrying complete bundle");
        }
      }
      if (!assembled) {
        if (!deleteRecursively(temp) || !temp.createNewFile()) throw new IOException("cannot create staging file");
        downloadVerified(base + file, sha, size, temp);
      }
      File dir = target.getParentFile();
      if (dir == null || (!dir.mkdirs() && !isCacheDirectory(dir))) throw new IOException("cannot create bundle dir");
      if (!temp.renameTo(target)) throw new IOException("cannot move bundle into place");
      // 整包回退也保留合法索引，避免本次换图较多后，下一次仍只能走整包。
      if (delta != null) saveSegments(target, delta.optJSONArray("segments"));
    } finally {
      deleteRecursively(temp);
    }
  }

  // 片段索引只是缓存提示。过期、损坏或丢失均不可影响已验证的主包。
  private static JSONArray readSegments(File local) {
    if (local == null) return null;
    try {
      byte[] bytes = readFile(new File(local.getParentFile(), "inline.json"), 32 * 1024);
      return new JSONArray(new String(bytes, StandardCharsets.UTF_8));
    } catch (Exception missing) { return null; }
  }

  private static void saveSegments(File target, JSONArray segments) {
    if (segments == null) return;
    File index = new File(target.getParentFile(), "inline.json");
    try {
      MizarInlineDelta.validateSegments(segments, target.length());
      byte[] bytes = segments.toString().getBytes(StandardCharsets.UTF_8);
      if (bytes.length > 32 * 1024 || !index.createNewFile()) return;
      try (FileOutputStream out = new FileOutputStream(index)) { out.write(bytes); }
    } catch (IOException unavailable) { Log.i(TAG, "inline index unavailable"); }
  }

  private static void downloadVerified(String url, String sha, long size, File temp) throws Exception {
    // Android HttpURLConnection 默认协商并解码 gzip，以下始终校验解压后的大小和 SHA。
    HttpURLConnection connection = open(new URL(url));
    try {
      int status = connection.getResponseCode();
      if (status != HttpURLConnection.HTTP_OK) throw new IOException("bundle HTTP " + status);
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      long written = 0;
      try (InputStream input = connection.getInputStream();
           FileOutputStream output = new FileOutputStream(temp)) {
        byte[] buffer = new byte[64 * 1024];
        int read;
        while ((read = input.read(buffer)) != -1) {
          written += read;
          if (written > size) throw new IOException("bundle larger than manifest size");
          digest.update(buffer, 0, read);
          output.write(buffer, 0, read);
        }
        output.flush(); output.getFD().sync();
      }
      String actual = hex(digest.digest());
      if (written != size || !actual.equals(sha)) {
        throw new IOException("bundle checksum mismatch: " + shortSha(actual) + " size " + written);
      }
    } finally {
      connection.disconnect();
    }
  }

  private static HttpURLConnection open(URL url) throws IOException {
    HttpURLConnection connection = (HttpURLConnection) url.openConnection();
    connection.setConnectTimeout(10_000);
    connection.setReadTimeout(30_000);
    connection.setUseCaches(false);
    connection.setInstanceFollowRedirects(false);
    connection.setRequestProperty("Cache-Control", "no-cache");
    return connection;
  }

  /** Only the readonly, staged HTTPS trust directory. Debug URL loading is a separate policy. */
  private String manifestBaseUrl() {
    if ("explorer".equals(BuildConfig.FLAVOR)) return "";
    String base = MizarHostConfig.bundleBaseUrl(mContext);
    if (base == null) return "";
    base = base.trim();
    if (!base.startsWith("https://")) return "";
    return base.endsWith("/") ? base : base + "/";
  }


  // ---------------------------------------------------------------------------------------------
  // 状态文件

  private void loadState() {
    File file = new File(mRoot, "state.json");
    if (!file.isFile()) return;
    try {
      JSONObject state = new JSONObject(new String(readFile(file, 64 * 1024), StandardCharsets.UTF_8));
      if (state.optInt("schema", 0) != 2) return;
      mAcceptedRevision = revision(state.opt("acceptedRevision"));
      mCurrent = validSha(state.optString("current"));
      mPrevious = validSha(state.optString("previous"));
      mPending = validSha(state.optString("pending"));
      mEtag = state.optString("etag", "");
      mHostStamp = state.optString("hostStamp", "");
      mBuiltinSha = validSha(state.optString("builtinSha"));
      mAwaitingBoot = state.optBoolean("awaitingBoot", false);
      mUnconfirmedBoots = state.optInt("unconfirmedBoots", 0);
      JSONArray bad = state.optJSONArray("bad");
      if (bad != null) {
        for (int index = 0; index < bad.length(); index += 1) {
          String sha = validSha(bad.optString(index));
          if (!sha.isEmpty()) mBad.add(sha);
        }
      }
    } catch (Exception error) {
      Log.w(TAG, "state unreadable, starting from builtin: " + error.getMessage());
    }
  }

  /** 安装包升级（或覆盖安装）后内置包变了：丢掉为旧安装包下载的包，回到新的内置包。 */
  private synchronized void syncHostStamp() {
    String stamp = hostStamp();
    if (stamp.equals(mHostStamp) && mBuiltinRevision > 0 && mAcceptedRevision >= mBuiltinRevision
        && (mAcceptedRevision > mBuiltinRevision || (mCurrent.isEmpty() && mPending.isEmpty() && mPrevious.isEmpty()))) return;
    selectLocalStartup();
    mAcceptedRevision = mBuiltinRevision;
    Log.i(TAG, "host changed (" + mHostStamp + " -> " + stamp + "), resetting downloaded bundles");
    mHostStamp = stamp;
    mCurrent = "";
    mPrevious = "";
    mPending = "";
    mEtag = "";
    mBuiltinSha = "";
    mAwaitingBoot = false;
    mUnconfirmedBoots = 0;
    mBad.clear();
    saveStateLocked();
    cleanupLocked();
  }

  /** Isolated QA APKs ignore old downloaded state even when installed over the same package. */
  private synchronized void resetToPackagedBundle() {
    if (mCurrent.isEmpty() && mPrevious.isEmpty() && mPending.isEmpty()
        && mEtag.isEmpty() && !mAwaitingBoot && mUnconfirmedBoots == 0 && mBad.isEmpty()) return;
    mCurrent = "";
    mPrevious = "";
    mPending = "";
    mEtag = "";
    mAwaitingBoot = false;
    mUnconfirmedBoots = 0;
    mBad.clear();
    saveStateLocked();
  }

  private boolean saveStateLocked() {
    if (mStateFailed) return false;
    try {
      if (!mRoot.isDirectory() && !mRoot.mkdirs()) throw new IOException("cannot create " + mRoot);
      JSONObject state = new JSONObject();
      state.put("schema", 2);
      state.put("acceptedRevision", mAcceptedRevision);
      state.put("hostStamp", mHostStamp);
      state.put("current", mCurrent);
      state.put("previous", mPrevious);
      state.put("pending", mPending);
      state.put("etag", mEtag);
      state.put("builtinSha", mBuiltinSha);
      state.put("awaitingBoot", mAwaitingBoot);
      state.put("unconfirmedBoots", mUnconfirmedBoots);
      state.put("bad", new JSONArray(mBad));
      File temp = new File(mRoot, "state.json.tmp");
      try (FileOutputStream output = new FileOutputStream(temp)) {
        output.write(state.toString().getBytes(StandardCharsets.UTF_8));
        output.flush();
        output.getFD().sync();
      }
      if (!temp.renameTo(new File(mRoot, "state.json"))) throw new IOException("cannot replace state");
      return true;
    } catch (Exception error) {
      mStateFailed = true;
      Log.w(TAG, "state not saved: " + error.getMessage());
      return false;
    }
  }

  private void addBadLocked(String sha) {
    mBad.add(sha);
    while (mBad.size() > MAX_BAD_ENTRIES) {
      mBad.remove(mBad.iterator().next());
    }
  }

  /** 只保留 current / previous / pending 三份包。 */
  private boolean cleanupLocked() {
    if (mStateFailed) return false;
    if (!isCacheDirectory(mRoot)) return !mRoot.exists();
    File[] children = mRoot.listFiles();
    if (children == null) return !mRoot.exists();
    boolean cleaned = true;
    File staging = new File(mRoot,"staging");
    if (staging.exists()) {
      if (!isCacheDirectory(staging)) return false;
      File[] parts = staging.listFiles(); if (parts == null) cleaned = false;
      else for (File part : parts) {
        boolean partial = part.getName().matches("[0-9a-f]{64}\\.part") && !part.getName().equals(mStagingSha + ".part");
        boolean orphan = mStagingSha.isEmpty() && part.getName().matches("inline-[0-9]+\\.part");
        if ((partial || orphan) && !deleteRecursively(part)) cleaned = false;
      }
    }
    for (File child : children) {
      String name = child.getName();
      if (!child.isDirectory() || !SHA256.matcher(name).matches()) continue;
      if (name.equals(mCurrent) || name.equals(mPrevious) || name.equals(mPending) || name.equals(mStagingSha)) continue;
      if (!deleteRecursively(child)) cleaned = false;
    }
    return cleaned;
  }

  private String builtinSha() {
    synchronized (this) {
      if (!mBuiltinSha.isEmpty()) return mBuiltinSha;
    }
    try (InputStream input = mContext.getAssets().open(BUILTIN_ASSET)) {
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      byte[] buffer = new byte[64 * 1024];
      int read;
      while ((read = input.read(buffer)) != -1) digest.update(buffer, 0, read);
      String sha = hex(digest.digest());
      synchronized (this) {
        mBuiltinSha = sha;
        saveStateLocked();
      }
      return sha;
    } catch (Exception error) {
      Log.w(TAG, "builtin bundle hash unavailable: " + error.getMessage());
      return "";
    }
  }

  private void rememberEtag(String etag) {
    synchronized (this) {
      mEtag = etag != null ? etag : "";
      saveStateLocked();
    }
  }

  private String hostStamp() {
    long updated = 0;
    try {
      PackageInfo info = mContext.getPackageManager().getPackageInfo(mContext.getPackageName(), 0);
      updated = info.lastUpdateTime;
    } catch (PackageManager.NameNotFoundException ignored) {
    }
    String trust = "unavailable";
    try { trust = hex(MessageDigest.getInstance("SHA-256").digest(MizarHostConfig.bundleBaseUrl(mContext).getBytes(StandardCharsets.UTF_8))); }
    catch (Exception unavailable) { /* No raw configured URL goes into logs/state. */ }
    return BuildConfig.VERSION_CODE + ":" + updated + ":" + trust + ":" + mBuiltinRevision;
  }

  private File bundleFile(String sha) {
    return new File(new File(mRoot, sha), BUNDLE_FILE);
  }

  // ---------------------------------------------------------------------------------------------
  // 工具

  static long revision(Object value) {
    if (!(value instanceof Number)) return 0;
    double n = ((Number)value).doubleValue();
    return n > 0 && n <= 9007199254740991L && n == Math.rint(n) ? (long)n : 0;
  }

  static boolean isNewer(long remote, long builtin, long accepted) {
    return builtin > 0 && remote > Math.max(builtin, accepted);
  }

  static int compareVersions(String left, String right) {
    if (!validHostVersion(left) || !validHostVersion(right)) throw new IllegalArgumentException("Invalid numeric host version");
    int compared = MizarPolicy.compare(left, right);
    if (compared >= -1 && compared <= 1) return compared;
    String[] a = left.split("\\.");
    String[] b = right.split("\\.");
    for (int index = 0; index < Math.max(a.length, b.length); index += 1) {
      String x = index < a.length ? a[index].replaceFirst("^0+(?!$)", "") : "0";
      String y = index < b.length ? b[index].replaceFirst("^0+(?!$)", "") : "0";
      if (x.length() != y.length()) return x.length() < y.length() ? -1 : 1;
      int order = x.compareTo(y); if (order != 0) return order < 0 ? -1 : 1;
    }
    return 0;
  }

  private static boolean validHostVersion(String value) { return value != null && value.length() <= 64 && value.matches("[0-9]+(?:\\.[0-9]+){0,3}"); }

  private static String validSha(String value) {
    return value != null && SHA256.matcher(value).matches() ? value : "";
  }

  private static String shortSha(String sha) {
    return sha == null || sha.length() < 12 ? String.valueOf(sha) : sha.substring(0, 12);
  }

  private static String sha256(File file) {
    if (!file.isFile() || file.length() < 1 || file.length() > MAX_BUNDLE_BYTES) return "";
    try (InputStream input = new FileInputStream(file)) {
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      byte[] buffer = new byte[64 * 1024];
      int read;
      while ((read = input.read(buffer)) != -1) digest.update(buffer, 0, read);
      return hex(digest.digest());
    } catch (Exception error) {
      return "";
    }
  }

  private static String hex(byte[] bytes) {
    StringBuilder builder = new StringBuilder(bytes.length * 2);
    for (byte value : bytes) builder.append(String.format(Locale.ROOT, "%02x", value));
    return builder.toString();
  }

  private static byte[] readFile(File file, int maxBytes) throws IOException {
    try (InputStream input = new FileInputStream(file)) {
      return readStream(input, maxBytes);
    }
  }

  private static byte[] readStream(InputStream input, int maxBytes) throws IOException {
    java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream();
    byte[] buffer = new byte[64 * 1024];
    int read;
    int total = 0;
    while ((read = input.read(buffer)) != -1) {
      total += read;
      if (total > maxBytes) throw new IOException("stream larger than " + maxBytes);
      output.write(buffer, 0, read);
    }
    return output.toByteArray();
  }

  // An OEM can alias the app data path. Check the entry itself, not whether
  // any ancestor changed spelling when resolving its canonical path.
  private static boolean isCacheDirectory(File file) {
    try { return OsConstants.S_ISDIR(Os.lstat(file.getPath()).st_mode); }
    catch (ErrnoException error) { return false; }
  }

  private static boolean deleteRecursively(File file) {
    try {
      if (OsConstants.S_ISDIR(Os.lstat(file.getPath()).st_mode)) {
        File[] children = file.listFiles();
        if (children == null) return false;
        for (File child : children) if (!deleteRecursively(child)) return false;
      }
      // remove(3) unlinks the entry itself, including symbolic links.
      Os.remove(file.getPath());
      return true;
    } catch (ErrnoException error) {
      if (error.errno == OsConstants.ENOENT) return true;
      Log.w(TAG, "bundle cleanup failed, errno=" + error.errno);
      return false;
    }
  }
}
