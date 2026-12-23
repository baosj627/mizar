package org.mizar.playground;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.Arrays;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

/** Explicit foreground OS raw HTML only. No coerceToText/Html conversion,
 * ContentResolver, listener, URL/file read, renderer, or rollback of an OS clip.
 */
final class MizarClipboardHTML {
    static final List<String> OPERATIONS = Arrays.asList("getClipboardHTML", "setClipboardHTML");
    interface Host { Context context(); boolean foreground(); }
    private static final AtomicInteger RUNNING = new AtomicInteger();
    private final Host host;
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile boolean disposed;
    MizarClipboardHTML(Host host) { this.host = host; }
    static boolean handles(String action) { return OPERATIONS.contains(action); }
    private void check() throws Failure { if (disposed || !host.foreground()) throw new Failure("CANCELLED"); }
    private static void keys(JSONObject args, String... allowed) throws JSONException { if (args == null) throw new JSONException("Invalid clipboard fields"); for (Iterator<String> it = args.keys(); it.hasNext();) if (!Arrays.asList(allowed).contains(it.next())) throw new JSONException("Unknown clipboard field"); }
    private static int maximum(JSONObject args) throws JSONException { Object raw = args.opt("maxBytes"); if (raw == null) return 65536; if (!(raw instanceof Number)) throw new JSONException("Invalid byte budget"); double value = ((Number)raw).doubleValue(); int exact = ((Number)raw).intValue(); if (Double.isNaN(value) || Double.isInfinite(value) || value != exact || exact < 1 || exact > 65536) throw new JSONException("Invalid byte budget"); return exact; }
    private static int bytes(String value, int maximum, String invalid) throws Failure {
        if (value.length() > maximum) throw new Failure("RESOURCE_EXHAUSTED"); int count = 0;
        for (int index = 0; index < value.length(); index++) { char code = value.charAt(index); if (code < 0x80) count++; else if (code < 0x800) count += 2; else if (code >= 0xd800 && code <= 0xdbff) { if (++index >= value.length()) throw new Failure(invalid); char low = value.charAt(index); if (low < 0xdc00 || low > 0xdfff) throw new Failure(invalid); count += 4; } else if (code >= 0xdc00 && code <= 0xdfff) throw new Failure(invalid); else count += 3; if (count > maximum) throw new Failure("RESOURCE_EXHAUSTED"); }
        return count;
    }
    private static Map<String,Object> result(String key, Object value) { Map<String,Object> result = new LinkedHashMap<>(); result.put(key, value); result.put("source", "android-clipboard"); return result; }
    private static void reply(BridgeResult.Once done, Map<String,Object> value) { try { done.complete(value); } catch (RuntimeException ignored) {} }
    void invoke(String action, JSONObject args, BridgeResult.Once done) {
        if (Looper.myLooper() != Looper.getMainLooper()) { main.post(() -> invoke(action, args, done)); return; }
        boolean entered = false; Map<String,Object> envelope;
        try {
            check(); if (!handles(action)) throw new Failure("UNSUPPORTED"); final boolean write = "setClipboardHTML".equals(action);
            keys(args, write ? new String[]{"html", "text"} : new String[]{"maxBytes"});
            String html = null, text = null; int maximum = 65536;
            if (write) { Object h = args.opt("html"), t = args.opt("text"); if (!(h instanceof String) || !(t instanceof String) || args.length() != 2) throw new JSONException("Explicit HTML and fallback required"); html = (String)h; text = (String)t; if (bytes(html, 65536, "INVALID_ARGUMENT") + bytes(text, 65536, "INVALID_ARGUMENT") > 65536) throw new Failure("RESOURCE_EXHAUSTED"); }
            else maximum = maximum(args);
            if (RUNNING.incrementAndGet() > 4) { RUNNING.decrementAndGet(); throw new Failure("RESOURCE_EXHAUSTED"); } entered = true;
            ClipboardManager board = (ClipboardManager)host.context().getSystemService(Context.CLIPBOARD_SERVICE); if (board == null) throw new Failure("UNSUPPORTED"); check();
            if (write) { board.setPrimaryClip(ClipData.newHtmlText("Mizar", text, html)); check(); envelope = BridgeResult.success(result("written", true)); }
            else { ClipData clip = board.getPrimaryClip(); check(); String raw = clip == null || clip.getItemCount() == 0 ? null : clip.getItemAt(0).getHtmlText(); if (raw != null) bytes(raw, maximum, "SYSTEM_ERROR"); check(); envelope = BridgeResult.success(result("html", raw)); }
        } catch (JSONException error) { envelope = BridgeResult.failure("INVALID_ARGUMENT", "Invalid raw HTML clipboard options."); }
        catch (Exception error) { envelope = BridgeResult.failure(error instanceof Failure ? ((Failure)error).code : error instanceof SecurityException ? "PERMISSION_DENIED" : "SYSTEM_ERROR", "The OS raw HTML clipboard operation did not complete."); }
        finally { if (entered) RUNNING.decrementAndGet(); } // Only after the actual synchronous OS call returned.
        reply(done, envelope);
    }
    void dispose() { disposed = true; } // No OS cancellation/clear or synthetic physical ACK.
    private static final class Failure extends Exception { private static final long serialVersionUID = 1L; final String code; Failure(String code) { this.code = code; } }
}
