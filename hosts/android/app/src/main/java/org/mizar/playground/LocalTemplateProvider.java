package org.mizar.playground;

import android.content.Context;
import com.lynx.tasm.provider.AbsTemplateProvider;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.Proxy;
import java.net.SocketTimeoutException;
import android.os.SystemClock;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/** Loads the generated local asset, or a strictly local-network URL in Debug builds. */
final class LocalTemplateProvider extends AbsTemplateProvider {
    private static final ExecutorService BUNDLE_IO = Executors.newSingleThreadExecutor();
    // 本地包、开发缓存和 Release 不需要调试网络栈。仅在 BUNDLE_IO 拉取调试 URL 时初始化。
    private static final class DebugHttp {
        static final OkHttpClient CLIENT = new OkHttpClient.Builder()
                .proxy(Proxy.NO_PROXY).followRedirects(false).followSslRedirects(false)
                .retryOnConnectionFailure(false).connectTimeout(2500, TimeUnit.MILLISECONDS)
                .readTimeout(5000, TimeUnit.MILLISECONDS).build();
    }
    private final Context appContext;
    private final MizarDevelopmentCache developmentCache;
    private final DevBundleCacheSession developmentSession = new DevBundleCacheSession();
    private volatile boolean fallback;
    private volatile boolean retired;

    LocalTemplateProvider(Context context) {
        appContext = context.getApplicationContext();
        developmentCache = new MizarDevelopmentCache(appContext);
    }

    @Override
    public void loadTemplate(String uri, Callback callback) {
        BUNDLE_IO.execute(() -> {
            byte[] bundle;
            try {
                if (DevBundlePolicy.ASSET_NAME.equals(uri)) {
                    bundle = loadPackaged();
                } else {
                    if (!BuildConfig.DEBUG) throw new IOException("Release loads only the packaged bundle.");
                    if (DevBundlePolicy.CACHED_DEVELOPMENT.equals(uri)) bundle = loadCachedOrPackaged();
                    else {
                        URI url = DevBundlePolicy.requireLocalDevUrl(uri);
                        try {
                            bundle = loadDebugUrl(url);
                            if (!retired) try { developmentSession.stage(developmentCache.stage(bundle)); }
                            catch (IOException cacheFailure) { android.util.Log.w("MizarDevCache", "Development bundle could not be cached; current page is still available."); }
                        } catch (IOException unavailable) {
                            // A fallback is deliberately NOT an acknowledgement of the
                            // requested CLI revision. MainActivity publishes failed instead.
                            fallback = true;
                            developmentSession.failed();
                            bundle = loadCachedOrPackaged();
                        }
                    }
                }
            } catch (IOException | RuntimeException error) {
                if (!retired) callback.onFailed("Mizar bundle load failed: " + error.getMessage());
                return;
            }
            // Do not invoke onFailed if the success consumer itself throws.
            if (!retired) callback.onSuccess(bundle);
        });
    }

    boolean usedFallback() { return fallback; }
    void loaded() { cacheSignal(() -> developmentSession.loaded()); }
    void firstScreen() { cacheSignal(() -> developmentSession.firstScreen()); }
    void presented() { cacheSignal(() -> developmentSession.presented()); }
    void failed() { BUNDLE_IO.execute(() -> developmentSession.failed()); }
    void retire() { retired = true; BUNDLE_IO.execute(() -> developmentSession.retire()); }
    interface CacheSignal { void run() throws IOException; }
    private void cacheSignal(CacheSignal signal) {
        if (!BuildConfig.DEBUG || retired) return;
        BUNDLE_IO.execute(() -> {
            if (retired) return;
            try { signal.run(); }
            catch (IOException failure) { android.util.Log.w("MizarDevCache", "Development bundle could not be retained."); }
        });
    }
    private byte[] loadPackaged() throws IOException {
        try (InputStream input = appContext.getAssets().open(DevBundlePolicy.ASSET_NAME)) {
            return TemplateBundleReader.readLocal(input);
        }
    }
    private byte[] loadCachedOrPackaged() throws IOException {
        try { return developmentCache.read(); }
        catch (IOException noGoodCache) { return loadPackaged(); }
    }

    private byte[] loadDebugUrl(URI uri) throws IOException {
        return DevBundleRetry.load(deadline -> loadDebugUrlOnce(uri, deadline), SystemClock::elapsedRealtime, Thread::sleep);
    }

    private byte[] loadDebugUrlOnce(URI uri, long deadline) throws IOException {
        OkHttpClient base = DebugHttp.CLIENT;
        long remaining = deadline - SystemClock.elapsedRealtime();
        if (remaining <= 0) throw new SocketTimeoutException("Debug bundle load timed out.");
        // Reuse the host's existing OkHttp dependency. callTimeout bounds the
        // whole connection + headers + body, not just one blocking read.
        OkHttpClient client = base.newBuilder().callTimeout(remaining, TimeUnit.MILLISECONDS).build();
        Request request = new Request.Builder().url(uri.toString()).header("Connection", "close").build();
        try (Response response = client.newCall(request).execute()) {
            int status = response.code();
            if (status < 200 || status >= 300) throw new IOException("Local dev server returned HTTP " + status + ".");
            ResponseBody body = response.body();
            if (body == null) throw new IOException("Bundle is empty.");
            long declaredLength = body.contentLength();
            TemplateBundleReader.requireDeclaredLength(declaredLength);
            try (InputStream input = body.byteStream()) {
                return TemplateBundleReader.read(input, declaredLength);
            }
        }
    }

}
