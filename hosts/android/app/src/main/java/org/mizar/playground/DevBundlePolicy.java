package org.mizar.playground;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

/** No DNS resolution, credentials, public remote loaders, or release URL override. */
final class DevBundlePolicy {
    static final String ASSET_NAME = "main.lynx.bundle";
    static final String CACHED_DEVELOPMENT = "mizar-development://last-ready/main.lynx.bundle";

    private DevBundlePolicy() {}
    interface CacheProbe { boolean hasReady(); }

    static String select(boolean debug, String intentUrl, String configuredUrl) {
        return select(debug, intentUrl, configuredUrl, () -> false);
    }

    static String select(boolean debug, String intentUrl, String configuredUrl, CacheProbe cache) {
        if (!debug) return ASSET_NAME;
        String selected = intentUrl != null && !intentUrl.trim().isEmpty() ? intentUrl : configuredUrl;
        // 有明确调试地址时不在主线程打开缓存、解析模块和查询安装信息；请求失败仍走原校验回退。
        if (selected == null || selected.trim().isEmpty()) return cache.hasReady() ? CACHED_DEVELOPMENT : ASSET_NAME;
        String url = selected.trim();
        requireLocalDevUrl(url);
        return url;
    }

    static URI requireLocalDevUrl(String url) {
        try {
            URI uri = new URI(url);
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (!("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme))
                    || host == null || uri.getUserInfo() != null || uri.getFragment() != null
                    || !isLocalHost(host)) {
                throw new IllegalArgumentException("Debug bundle URL must use HTTP(S) and a local host without credentials.");
            }
            return uri;
        } catch (URISyntaxException error) {
            throw new IllegalArgumentException("Invalid debug bundle URL.", error);
        }
    }

    private static boolean isLocalHost(String host) {
        String normalized = host.toLowerCase(Locale.ROOT);
        if (normalized.equals("localhost") || normalized.equals("[::1]") || normalized.equals("::1")) return true;
        String[] parts = normalized.split("\\.", -1);
        if (parts.length != 4) return false;
        int[] octets = new int[4];
        for (int i = 0; i < 4; i++) {
            if (!parts[i].matches("0|[1-9][0-9]{0,2}")) return false;
            octets[i] = Integer.parseInt(parts[i]);
            if (octets[i] > 255) return false;
        }
        return octets[0] == 127 || octets[0] == 10
                || (octets[0] == 192 && octets[1] == 168)
                || (octets[0] == 172 && octets[1] >= 16 && octets[1] <= 31);
    }
}
