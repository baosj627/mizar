// Adapted from Mizar LocalMapPolicy (Copyright 2026 Mizar).
// Mizar uses fixed public provider endpoints and never imports provider.json or its Key.
package org.mizar.playground;

import java.net.URI;
import java.net.URLDecoder;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/** No Android dependency: the local map is a sealed document, not a general URL/native proxy. */
public final class MizarMapPolicy {
  public static final String ORIGIN = "https://appassets.androidplatform.net";
  public static final String PREFIX = "/mizar-local-map/";
  public static final String ENTRY = ORIGIN + PREFIX + "index.html";
  private static final Set<String> FILES = new HashSet<>(Arrays.asList(
      "index.html", "picker.css", "picker.js", "core.js", "tianditu.js", "context.js", "leaflet/leaflet.js",
      "leaflet/leaflet.css", "leaflet/LICENSE.txt"));

  private MizarMapPolicy() {}

  public static String assetPath(String url) {
    try {
      URI uri = new URI(url);
      if (!ORIGIN.equals(uri.getScheme() + "://" + uri.getRawAuthority())
          || uri.getRawQuery() != null || uri.getRawFragment() != null
          || !uri.getRawPath().equals(uri.getPath()) || !uri.getPath().startsWith(PREFIX)) return null;
      String file = uri.getPath().substring(PREFIX.length());
      return FILES.contains(file) ? "local-map/" + file : null;
    } catch (Exception ignored) { return null; }
  }

  public static boolean messageSource(String origin, boolean mainFrame, String currentUrl) {
    return mainFrame && ORIGIN.equals(origin) && ENTRY.equals(currentUrl);
  }

  public static boolean id(Object value, int maximum) {
    return value instanceof String && ((String) value).length() > 0
        && ((String) value).length() <= maximum && ((String) value).matches("[A-Za-z0-9_.:-]+");
  }

  public static boolean coordinates(Object longitude, Object latitude) {
    return finite(longitude, -180, 180) && finite(latitude, -90, 90);
  }

  public static boolean key(Object value) {
    return value instanceof String && ((String) value).matches("[A-Za-z0-9_-]{1,256}");
  }

  public static boolean endpoint(String url) {
    try {
      URI uri = new URI(url);
      return "https".equals(uri.getScheme()) && uri.getHost() != null
          && uri.getRawUserInfo() == null && uri.getRawQuery() == null && uri.getRawFragment() == null
          && (uri.getPort() == -1 || uri.getPort() == 443)
          && uri.getRawPath().equals(uri.getPath()) && !uri.getPath().contains("..");
    } catch (Exception ignored) { return false; }
  }

  /** Let the WebView load the official browser SDK, including its own JSONP services.
   * No custom headers, native proxy, non-HTTPS resources, or unrelated remote scripts. */
  public static boolean browserResource(String url, String sdkUrl) {
    try {
      URI sdk = new URI(sdkUrl), uri = new URI(url);
      if (!endpoint(sdkUrl) || !"api.tianditu.gov.cn".equals(sdk.getHost()) || !"/api".equals(sdk.getPath())
          || url.length() > 16384 || !"https".equals(uri.getScheme()) || uri.getRawUserInfo() != null
          || uri.getRawFragment() != null || (uri.getPort() != -1 && uri.getPort() != 443)
          || !uri.getRawPath().equals(uri.getPath())) return false;
      String host = uri.getHost(), path = uri.getPath();
      if (host == null || path.contains("..")) return false;
      if (host.equals(sdk.getHost())) return path.equals("/api") || path.equals("/qv")
          || path.equals("/apiserver/ajaxproxy")
          || path.matches("/v4\\.0/(components|service|military)\\.js")
          || path.matches("/v4\\.0/(css|image)/[A-Za-z0-9_./-]+\\.(css|png|jpg|gif|svg)");
      return host.matches("t[0-7]\\.tianditu\\.gov\\.cn") && path.matches("/(vec|cva)_c/wmts");
    } catch (Exception ignored) { return false; }
  }

  public static boolean parameters(String operation, Map<String, Object> params) {
    if (params == null) return false;
    if ("reverse".equals(operation)) {
      return keys(params, "lon", "lat", "ver") && coordinates(params.get("lon"), params.get("lat"))
          && (integer(params.get("ver"), 1, 1) || "1".equals(params.get("ver")));
    }
    if (!"search".equals(operation)) return false;
    Object word = params.get("keyWord");
    if (!(word instanceof String) || ((String) word).length() > 100
        || ((String) word).matches("(?s).*[\\x00-\\x1f].*")
        || !integer(params.get("level"), 1, 18) || !bounds(params.get("mapBound"))
        || !integer(params.get("start"), 0, 0) || !integer(params.get("count"), 1, 20)) return false;
    if (integer(params.get("queryType"), 3, 3)) {
      return keys(params, "keyWord", "level", "mapBound", "queryType", "start", "count",
          "pointLonlat", "queryRadius") && pair(params.get("pointLonlat"))
          && integer(params.get("queryRadius"), 1, 10000);
    }
    if (((String) word).trim().isEmpty()) return false;
    if (integer(params.get("queryType"), 1, 1)) {
      return keys(params, "keyWord", "level", "mapBound", "queryType", "start", "count");
    }
    if (integer(params.get("queryType"), 12, 12)) {
      return keys(params, "keyWord", "level", "mapBound", "queryType", "start", "count", "specify")
          && params.get("specify") instanceof String && ((String) params.get("specify")).matches("[0-9]{1,12}");
    }
    return false;
  }

  /** Only the two provider-owned WMTS endpoints, exact key and bounded tile coordinates. */
  public static boolean tile(String url, String vector, String label, String key) {
    try {
      URI uri = new URI(url);
      String base = uri.getScheme() + "://" + uri.getRawAuthority() + uri.getRawPath();
      if ((!base.equals(vector) && !base.equals(label)) || uri.getRawFragment() != null
          || uri.getRawQuery() == null || url.length() > 4096) return false;
      Map<String, String> query = new HashMap<>();
      for (String part : uri.getRawQuery().split("&")) {
        String[] item = part.split("=", 2);
        if (item.length != 2) return false;
        String name = URLDecoder.decode(item[0], "UTF-8").toUpperCase(java.util.Locale.ROOT);
        if (query.put(name, URLDecoder.decode(item[1], "UTF-8")) != null) return false;
      }
      return query.size() == 11 && "WMTS".equals(query.get("SERVICE"))
          && "GetTile".equals(query.get("REQUEST")) && "1.0.0".equals(query.get("VERSION"))
          && (base.equals(vector) ? "vec" : "cva").equals(query.get("LAYER"))
          && "default".equals(query.get("STYLE")) && "c".equals(query.get("TILEMATRIXSET"))
          && "tiles".equals(query.get("FORMAT")) && key.equals(query.get("TK"))
          && tileCoordinates(query);
    } catch (Exception ignored) { return false; }
  }

  private static boolean tileNumber(String value, int maximum) {
    return value != null && value.matches("[0-9]{1,6}") && Integer.parseInt(value) <= maximum;
  }

  private static boolean tileCoordinates(Map<String, String> query) {
    String zoom = query.get("TILEMATRIX");
    if (!tileNumber(zoom, 18) || Integer.parseInt(zoom) < 1) return false;
    int matrix = Integer.parseInt(zoom);
    return tileNumber(query.get("TILECOL"), (1 << matrix) - 1)
        && tileNumber(query.get("TILEROW"), (1 << (matrix - 1)) - 1);
  }

  private static boolean keys(Map<String, Object> values, String... keys) {
    return values.keySet().equals(new HashSet<>(Arrays.asList(keys)));
  }

  private static boolean finite(Object value, double min, double max) {
    if (!(value instanceof Number)) return false;
    double number = ((Number) value).doubleValue();
    return Double.isFinite(number) && number >= min && number <= max;
  }

  private static boolean integer(Object value, int min, int max) {
    return finite(value, min, max) && ((Number) value).doubleValue() == ((Number) value).intValue();
  }

  private static double[] numbers(Object value, int count) {
    if (!(value instanceof String) || ((String) value).length() > 160) return null;
    String[] parts = ((String) value).split(",", -1);
    if (parts.length != count) return null;
    double[] result = new double[count];
    try {
      for (int i = 0; i < count; i++) {
        if (!parts[i].matches("-?[0-9]+(?:\\.[0-9]+)?(?:[eE][+-]?[0-9]+)?")) return null;
        result[i] = Double.parseDouble(parts[i]);
        if (!Double.isFinite(result[i])) return null;
      }
      return result;
    } catch (Exception ignored) { return null; }
  }

  private static boolean pair(Object value) {
    double[] p = numbers(value, 2);
    return p != null && coordinates(p[0], p[1]);
  }

  private static boolean bounds(Object value) {
    double[] p = numbers(value, 4);
    return p != null && coordinates(p[0], p[1]) && coordinates(p[2], p[3])
        && p[0] <= p[2] && p[1] <= p[3];
  }
}
