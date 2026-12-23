package org.mizar.playground;

import android.content.Context;
import android.content.res.AssetManager;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.WeakHashMap;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Build-owned configuration only. No intent, remote manifest or page can replace the trusted origin. */
final class MizarHostConfig {
    // 同一 APK 资源会被启动、桥接能力探测和前台更新检查反复读取。只共享不可变字段，
    // 不持有 Activity；替换资源时重新读取，打开、解析或关闭失败均不缓存。
    private static final WeakHashMap<AssetManager, MizarHostConfig> CACHE = new WeakHashMap<>();
    private static final MizarHostConfig EMPTY = new MizarHostConfig(new JSONObject(), null);
    final String appId, environment, builtinSha;
    final Number bundleRevision;
    private final String baseUrl, inlineSource;

    private MizarHostConfig(JSONObject config, String source) {
        appId = config.optString("appId", "");
        environment = config.optString("environment", "");
        builtinSha = config.optString("builtinSha", "");
        Object revision = config.opt("bundleRevision");
        bundleRevision = revision instanceof Number ? (Number) revision : null;
        baseUrl = trustedBaseUrl(config.optString("bundleBaseURL", ""));
        inlineSource = config.optJSONArray("inlineSegments") == null ? null : source;
    }

    static synchronized MizarHostConfig read(Context context) {
        try {
            AssetManager assets = context.getAssets();
            MizarHostConfig cached = CACHE.get(assets);
            if (cached != null) return cached;
            java.io.ByteArrayOutputStream buffer = new java.io.ByteArrayOutputStream();
            try (InputStream input = assets.open("mizar-host-config.json")) {
                byte[] bytes = new byte[1024]; int length;
                while ((length = input.read(bytes)) != -1) {
                    if (buffer.size() + length > 32 * 1024) return EMPTY;
                    buffer.write(bytes, 0, length);
                }
            }
            String source = new String(buffer.toByteArray(), StandardCharsets.UTF_8);
            JSONObject config = new JSONObject(source);
            MizarHostConfig loaded = new MizarHostConfig(config, source);
            CACHE.put(assets, loaded);
            return loaded;
        } catch (Exception invalid) { return EMPTY; }
    }

    // 仅实际重组增量包时在下载线程构造独立的可变索引。
    JSONArray inlineSegments() throws JSONException {
        return inlineSource == null ? null : new JSONObject(inlineSource).optJSONArray("inlineSegments");
    }

    static boolean ownsResume(Context context, JSONObject resume) {
        MizarHostConfig config = read(context);
        return !config.appId.isEmpty() && config.appId.equals(resume.optString("appId", ""))
            && !config.environment.isEmpty() && config.environment.equals(resume.optString("environment", ""));
    }
    static String bundleBaseUrl(Context context) {
        return "app".equals(BuildConfig.FLAVOR) ? read(context).baseUrl : "";
    }
    private static String trustedBaseUrl(String base) {
        try {
            URI url = new URI(base);
            if (!"https".equals(url.getScheme()) || url.getHost() == null || url.getUserInfo() != null || url.getQuery() != null || url.getFragment() != null) return "";
            return base.endsWith("/") ? base : base + "/";
        } catch (Exception ignored) { return ""; }
    }
}
