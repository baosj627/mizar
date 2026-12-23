package org.mizar.request;

import java.net.URI;
import java.net.HttpCookie;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.json.JSONObject;
import org.json.JSONArray;

/** Runtime-private memory jar, not Android/WebView/system CookieManager. */
public final class RequestCookieStore {
    public static final String[] OPERATIONS = {"configureRequestCookies", "getRequestCookies", "setRequestCookie", "removeRequestCookies"};
    public static final class Failure extends RuntimeException { public final String code; Failure(String code) { super("Application Cookie scope rejected."); this.code = code; } }
    private final Set<String> origins = new LinkedHashSet<>();
    private final Set<String> hosts = new LinkedHashSet<>();
    private final Map<String, Entry> entries = new LinkedHashMap<>();
    private long generation; private boolean disposed;
    private static final class Entry {
        String name, value, domain, path, sameSite; boolean secure, httpOnly, hostOnly; Long expires;
        String key() { return name + "\n" + domain + "\n" + path; }
        boolean matches(URI url) { String host = url.getHost().toLowerCase(Locale.ROOT), p = url.getRawPath(); if (p == null || p.isEmpty()) p = "/"; return (hostOnly ? host.equals(domain) : host.equals(domain) || host.endsWith("." + domain)) && (p.equals(path) || p.startsWith(path) && (path.endsWith("/") || p.length() > path.length() && p.charAt(path.length()) == '/')) && (!secure || "https".equalsIgnoreCase(url.getScheme())); }
        Map<String, Object> packet() { Map<String, Object> value = new LinkedHashMap<>(); value.put("name", name); value.put("value", this.value); value.put("domain", domain); value.put("path", path); value.put("secure", secure); value.put("httpOnly", false); value.put("hostOnly", hostOnly); value.put("expiresAt", expires); value.put("sameSite", sameSite); return value; }
    }
    public static boolean handles(String action) { for (String operation : OPERATIONS) if (operation.equals(action)) return true; return false; }
    private static URI uri(String value) {
        try { URI result = URI.create(value); if (!result.isAbsolute() || !result.getScheme().matches("(?i)https?") || result.getHost() == null || result.getUserInfo() != null || result.getFragment() != null || result.getPort() == 0 || result.getPort() > 65535 || value.length() > 8192 || value.matches("(?s).*[\\s\\\\\\x00-\\x1f\\x7f].*")) throw new Exception(); return result; }
        catch (Exception error) { throw new Failure("INVALID_ARGUMENT"); }
    }
    private static String origin(URI value) { int port = value.getPort(), standard = "https".equalsIgnoreCase(value.getScheme()) ? 443 : 80; return value.getScheme().toLowerCase(Locale.ROOT) + "://" + value.getHost().toLowerCase(Locale.ROOT) + (port < 0 || port == standard ? "" : ":" + port); }
    private URI scope(String value) { if (disposed) throw new Failure("CANCELLED"); if (origins.isEmpty()) throw new Failure("NOT_INITIALIZED"); URI url = uri(value); if (!origins.contains(origin(url))) throw new Failure("INVALID_ARGUMENT"); return url; }
    private static void keys(JSONObject value, String... allowed) { Set<String> names = new LinkedHashSet<>(java.util.Arrays.asList(allowed)); for (java.util.Iterator<String> it = value.keys(); it.hasNext();) if (!names.contains(it.next())) throw new Failure("INVALID_ARGUMENT"); }
    private void purge() { long now = System.currentTimeMillis(); for (java.util.Iterator<Entry> it = entries.values().iterator(); it.hasNext();) { Entry entry = it.next(); if (entry.expires != null && entry.expires <= now) it.remove(); } }
    public synchronized long generation() { return generation; }
    public synchronized Object invoke(String action, JSONObject args) throws Exception {
        if (disposed) throw new Failure("CANCELLED");
        if ("configureRequestCookies".equals(action)) {
            keys(args, "origins", "allowInsecureLocalhost"); JSONArray input = args.getJSONArray("origins"); if (input.length() < 1 || input.length() > 16) throw new Failure("INVALID_ARGUMENT"); Set<String> next = new LinkedHashSet<>(), domains = new LinkedHashSet<>();
            if (args.has("allowInsecureLocalhost") && !(args.get("allowInsecureLocalhost") instanceof Boolean)) throw new Failure("INVALID_ARGUMENT");
            for (int i = 0; i < input.length(); i++) { URI value = uri(input.getString(i)); if (value.getRawQuery() != null || value.getPath() != null && !value.getPath().isEmpty() && !"/".equals(value.getPath()) || !"https".equalsIgnoreCase(value.getScheme()) && !(args.optBoolean("allowInsecureLocalhost", false) && java.util.Arrays.asList("localhost", "127.0.0.1", "[::1]").contains(value.getHost()))) throw new Failure("INVALID_ARGUMENT"); if (!next.add(origin(value))) throw new Failure("INVALID_ARGUMENT"); domains.add(value.getHost().toLowerCase(Locale.ROOT)); }
            origins.clear(); origins.addAll(next); hosts.clear(); hosts.addAll(domains); entries.clear(); generation++; return null;
        }
        if ("getRequestCookies".equals(action)) { keys(args, "url"); URI url = scope(args.getString("url")); purge(); ArrayList<Map<String, Object>> values = new ArrayList<>(); for (Entry entry : entries.values()) if (!entry.httpOnly && entry.matches(url)) values.add(entry.packet()); return values; }
        if ("removeRequestCookies".equals(action)) { keys(args, "url", "name"); URI url = scope(args.getString("url")); String name = args.has("name") ? args.getString("name") : null; if (name != null && !validName(name)) throw new Failure("INVALID_ARGUMENT"); for (java.util.Iterator<Entry> it = entries.values().iterator(); it.hasNext();) { Entry entry = it.next(); if (entry.matches(url) && (name == null || name.equals(entry.name))) it.remove(); } generation++; return null; }
        if (!"setRequestCookie".equals(action)) throw new Failure("UNSUPPORTED");
        keys(args, "url", "name", "value", "domain", "path", "secure", "httpOnly", "expiresAt", "sameSite"); URI url = scope(args.getString("url")); Entry entry = new Entry();
        for (String field : new String[] {"secure", "httpOnly"}) if (args.has(field) && !(args.get(field) instanceof Boolean)) throw new Failure("INVALID_ARGUMENT");
        entry.name = args.getString("name"); entry.value = args.getString("value"); entry.domain = args.optString("domain", url.getHost()).toLowerCase(Locale.ROOT).replaceFirst("^\\.", ""); entry.hostOnly = !args.has("domain"); entry.path = args.optString("path", "/");
        entry.secure = args.optBoolean("secure", false); entry.httpOnly = args.optBoolean("httpOnly", false); entry.sameSite = args.has("sameSite") ? args.getString("sameSite") : null;
        if (args.has("expiresAt")) { Object expiry = args.get("expiresAt"); if (!(expiry instanceof Number) || ((Number)expiry).doubleValue() != ((Number)expiry).longValue() || ((Number)expiry).longValue() < 0 || ((Number)expiry).doubleValue() > 8640000000000000d) throw new Failure("INVALID_ARGUMENT"); entry.expires = ((Number)expiry).longValue(); }
        put(url, entry); generation++; return null;
    }
    private static boolean validName(String value) { return value != null && value.matches("[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}"); }
    private void put(URI url, Entry entry) {
        String host = url.getHost().toLowerCase(Locale.ROOT);
        if (!validName(entry.name) || entry.value == null || entry.value.length() > 4096 || !entry.value.matches("[\\x21\\x23-\\x2b\\x2d-\\x3a\\x3c-\\x5b\\x5d-\\x7e]*") || !hosts.contains(entry.domain) || !(host.equals(entry.domain) || !entry.hostOnly && host.endsWith("." + entry.domain)) || !entry.path.startsWith("/") || entry.path.length() > 1024 || entry.path.matches("(?s).*[\\x00-\\x20\\x7f;\\\\].*") || entry.secure && !"https".equalsIgnoreCase(url.getScheme()) || entry.sameSite != null && !entry.sameSite.matches("strict|lax|none") || "none".equals(entry.sameSite) && !entry.secure || entry.name.startsWith("__Secure-") && !entry.secure || entry.name.startsWith("__Host-") && (!entry.secure || !entry.hostOnly || !"/".equals(entry.path))) throw new Failure("INVALID_ARGUMENT");
        purge(); if (entry.expires != null && entry.expires <= System.currentTimeMillis()) { entries.remove(entry.key()); return; }
        if (!entries.containsKey(entry.key()) && entries.size() >= 128) throw new Failure("RESOURCE_EXHAUSTED"); int bytes = entry.name.length() + entry.value.length(); for (Entry current : entries.values()) if (!current.key().equals(entry.key())) bytes += current.name.length() + current.value.length(); if (bytes > 32768) throw new Failure("RESOURCE_EXHAUSTED"); entries.put(entry.key(), entry);
    }
    public synchronized String header(String value) { URI url = scope(value); purge(); ArrayList<Entry> matching = new ArrayList<>(); for (Entry entry : entries.values()) if (entry.matches(url)) matching.add(entry); java.util.Collections.sort(matching, (a, b) -> Integer.compare(b.path.length(), a.path.length())); StringBuilder output = new StringBuilder(); for (Entry entry : matching) { if (output.length() != 0) output.append("; "); output.append(entry.name).append('=').append(entry.value); if (output.length() > 8192) throw new Failure("RESOURCE_EXHAUSTED"); } return output.toString(); }
    public synchronized void accept(String value, String header, long requestGeneration) {
        if (disposed || generation != requestGeneration) return; URI url; try { url = scope(value); } catch (Failure ignored) { return; }
        if (header == null || header.length() > 8192) return;
        try { for (HttpCookie cookie : HttpCookie.parse(header)) { Entry entry = new Entry(); entry.name = cookie.getName(); entry.value = cookie.getValue(); entry.hostOnly = cookie.getDomain() == null; entry.domain = entry.hostOnly ? url.getHost().toLowerCase(Locale.ROOT) : cookie.getDomain().toLowerCase(Locale.ROOT).replaceFirst("^\\.", ""); String path = url.getRawPath(); int slash = path == null ? -1 : path.lastIndexOf('/'); entry.path = cookie.getPath() == null ? slash <= 0 ? "/" : path.substring(0, slash) : cookie.getPath(); entry.secure = cookie.getSecure(); entry.httpOnly = header.matches("(?is).*;\\s*httponly\\s*(?:;.*)?$"); java.util.regex.Matcher same = java.util.regex.Pattern.compile("(?i);\\s*samesite\\s*=\\s*(strict|lax|none)(?:;|$)").matcher(header); entry.sameSite = same.find() ? same.group(1).toLowerCase(Locale.ROOT) : null; long age = cookie.getMaxAge(); entry.expires = age < 0 ? null : age > 34560000 ? System.currentTimeMillis() + 34560000000L : System.currentTimeMillis() + age * 1000; try { put(url, entry); } catch (Failure ignored) { /* A rejected server cookie never expands authority. */ } } }
        catch (IllegalArgumentException ignored) { /* Invalid Set-Cookie is ignored per HTTP cookie processing. */ }
    }
    public synchronized void close() { disposed = true; entries.clear(); origins.clear(); hosts.clear(); generation++; }
}
