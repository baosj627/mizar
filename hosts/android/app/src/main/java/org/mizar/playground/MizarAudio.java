package org.mizar.playground;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaMetadataRetriever;
import android.media.MediaPlayer;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.net.Uri;
import org.json.JSONObject;
import java.io.File;
import java.io.FileDescriptor;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.HashSet;
import java.util.UUID;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;

/** Frontground-only OS media owners. Existing managed files remain the sole path authority. */
@SuppressWarnings("deprecation")
final class MizarAudio {
    static final Set<String> OPERATIONS = new HashSet<>(java.util.Arrays.asList("createAudioContext", "audioContextCommand", "closeAudioContext"));
    static { OPERATIONS.addAll(MizarAudioRouting.OPERATIONS); }
    interface Files {
        File acquire(String id); void release(String id);
        File directory(); boolean reserve(String id, long bytes); boolean commit(String id, File file);
        void discard(String id, File file);
    }
    interface Permission { void request(Consumer<Boolean> result); }
    private static final long MAX_BYTES = 16L * 1024 * 1024;
    private static Session microphoneLease;
    private static final Set<MizarAudio> cleanup = new HashSet<>();
    private final Context context;
    private final Files files;
    private final Permission permission;
    private final BooleanSupplier foreground;
    private final Consumer<Map<String, Object>> events;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final AudioManager audio;
    private MizarAudioRouting routing;
    private final Map<String, Session> sessions = new LinkedHashMap<>();
    private boolean disposed, focused, receiverAttached;
    private static class Session {
        final String id, kind; String state = "idle", sourceId, outputId; File output;
        MediaPlayer player; MediaRecorder recorder; FileDescriptor outputDescriptor;
        boolean loop, mixWithOthers, permissionPending, closing, paused, claimed; float volume = 1; long sequence; int limit;
        BridgeResult.Once pending; Map<String, Object> recorded;
        Session(String id, String kind) { this.id = id; this.kind = kind; }
    }
    private final BroadcastReceiver noisy = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent intent) { if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) interrupt("routechange"); }
    };
    private final AudioManager.OnAudioFocusChangeListener focus = change -> main.post(() -> { routing.focusChanged(change); if(change<0)interrupt("interruption",change==AudioManager.AUDIOFOCUS_LOSS_TRANSIENT||change==AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK);else if(change==AudioManager.AUDIOFOCUS_GAIN)abandonFocusIfIdle(); });
    MizarAudio(Context context, Files files, Permission permission, BooleanSupplier foreground, Consumer<Map<String, Object>> events) {
        this.context = context.getApplicationContext(); this.files = files; this.permission = permission; this.foreground = foreground; this.events = events;
        audio = (AudioManager)this.context.getSystemService(Context.AUDIO_SERVICE);
        routing = new MizarAudioRouting(this,this.context,foreground,events);
    }
    static boolean supportsRecorderPause() { return Build.VERSION.SDK_INT >= 24; }
    void invoke(String action, String json, BridgeResult.Once done) {
        if (Looper.myLooper() != Looper.getMainLooper()) { main.post(() -> invoke(action, json, done)); return; }
        try {
            if (json == null || json.length() > 4096) throw new IllegalArgumentException();
            JSONObject args = new JSONObject(json); if(MizarAudioRouting.handles(action)){routing.invoke(action,args,done);return;} String id = args.getString("contextId");
            if (!id.matches("mz-audio-[A-Za-z0-9-]{1,100}")) throw new IllegalArgumentException();
            if ("closeAudioContext".equals(action)) { exact(args, "contextId"); Session s = sessions.get(id); if (s == null) { done.complete(BridgeResult.success(MizarDeviceFragment.map("closed", true))); return; } close(s, done); return; }
            if (disposed) { fail(done, "CANCELLED"); return; }
            if ("createAudioContext".equals(action)) {
                exact(args, "contextId", "kind"); String kind = args.getString("kind");
                if (!kind.equals("player") && !kind.equals("recorder") || sessions.containsKey(id)) throw new IllegalArgumentException();
                if (sessions.size() >= 4) { fail(done, "RESOURCE_EXHAUSTED"); return; }
                sessions.put(id, new Session(id, kind)); done.complete(BridgeResult.success(MizarDeviceFragment.map("created", true))); return;
            }
            if (!"audioContextCommand".equals(action)) { fail(done, "UNSUPPORTED"); return; }
            Session s = sessions.get(id); if (s == null || s.closing) { fail(done, "CANCELLED"); return; }
            String operation = args.getString("action");
            if ("getState".equals(operation)) { exact(args, "contextId", "action"); reply(s, done); return; }
            if (s.permissionPending || s.pending != null) { fail(done, "RESOURCE_EXHAUSTED"); return; }
            if (s.kind.equals("player")) player(s, operation, args, done); else recorder(s, operation, args, done);
        } catch (org.json.JSONException | IllegalArgumentException error) { fail(done, "INVALID_ARGUMENT"); }
        catch (Exception error) { fail(done, "MEDIA_ERROR"); }
    }
    private static void exact(JSONObject value, String... allowed) {
        Set<String> keys = new HashSet<>(java.util.Arrays.asList(allowed));
        if (value.length() != keys.size()) throw new IllegalArgumentException();
        for (java.util.Iterator<String> iterator = value.keys(); iterator.hasNext();) if (!keys.contains(iterator.next())) throw new IllegalArgumentException();
    }
    private static double number(JSONObject args, String key, double min, double max) throws Exception {
        Object value = args.get(key); if (!(value instanceof Number)) throw new IllegalArgumentException(); double n = ((Number)value).doubleValue(); if (!Double.isFinite(n) || n < min || n > max) throw new IllegalArgumentException(); return n;
    }
    private void player(Session s, String op, JSONObject args, BridgeResult.Once done) throws Exception {
        if ("load".equals(op)) {
            boolean hasMix = args.has("mixWithOthers");
            if (hasMix) exact(args, "contextId", "action", "fileId", "loop", "volume", "mixWithOthers");
            else exact(args, "contextId", "action", "fileId", "loop", "volume");
            if (hasMix && !(args.get("mixWithOthers") instanceof Boolean)) throw new IllegalArgumentException();
            if (!(args.get("loop") instanceof Boolean)) throw new IllegalArgumentException();
            float volume = (float)number(args, "volume", 0, 1); String fileId = args.getString("fileId");
            releasePlayer(s); File source = files.acquire(fileId);
            if (source == null) { fail(done, "INVALID_ARGUMENT"); return; }
            s.sourceId = fileId; s.volume = volume; s.loop = args.getBoolean("loop"); s.mixWithOthers = hasMix && args.getBoolean("mixWithOthers");
            MediaPlayer player = new MediaPlayer(); s.player = player; s.pending = done;
            player.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build());
            player.setLooping(s.loop); player.setVolume(volume, volume);
            player.setOnPreparedListener(p -> { if (!current(s, p)) return; BridgeResult.Once reply = s.pending; s.pending = null; if (s.closing || disposed) { close(s, reply); return; } if (p.getDuration() <= 0 || p.getDuration() > 86400000) { fail(reply, "MEDIA_ERROR"); close(s, null); return; } s.state = "ready"; reply(s, reply); emit(s, "statechange", null); });
            player.setOnCompletionListener(p -> { if (current(s, p)) { s.state = "ended"; abandonFocusIfIdle(); emit(s, "ended", null); } });
            player.setOnErrorListener((p, what, extra) -> { if (!current(s, p)) return true; BridgeResult.Once pending = s.pending; s.pending = null; s.state = "error"; fail(pending, "MEDIA_ERROR"); emit(s, "error", "MEDIA_ERROR"); if (s.closing) close(s, null); return true; });
            try { player.setDataSource(source.getAbsolutePath()); player.prepareAsync(); }
            catch (Exception error) { s.pending = null; releasePlayer(s); throw error; }
            return;
        }
        if (s.player == null || s.state.equals("idle")) { fail(done, "INVALID_ARGUMENT"); return; }
        MediaPlayer p = s.player;
        if ("volume".equals(op)) { exact(args, "contextId", "action", "volume"); s.volume = (float)number(args, "volume", 0, 1); p.setVolume(s.volume, s.volume); }
        else if ("seek".equals(op) || "stop".equals(op)) {
            exact(args, "contextId", "action", "seek".equals(op) ? "seconds" : "action");
            double seconds = "seek".equals(op) ? number(args, "seconds", 0, p.getDuration() / 1000.0) : 0;
            if ("stop".equals(op)) { if (p.isPlaying()) p.pause(); s.state = "stopped"; abandonFocusIfIdle(); }
            s.pending = done; p.setOnSeekCompleteListener(player -> { if (!current(s, player)) return; BridgeResult.Once pending = s.pending; s.pending = null; if (s.closing) close(s, pending); else { reply(s, pending); emit(s, "statechange", null); } });
            p.seekTo((int)Math.round(seconds * 1000)); return;
        }
        else if ("play".equals(op)) { exact(args, "contextId", "action"); if (!foreground.getAsBoolean()) { fail(done, "CANCELLED"); return; } if (!s.mixWithOthers && !focus()) { fail(done, "MEDIA_ERROR"); return; } if (s.mixWithOthers) observeNoisyRoute(); p.start(); s.state = "playing"; tick(s); }
        else if ("pause".equals(op)) { exact(args, "contextId", "action"); if (p.isPlaying()) p.pause(); s.state = "paused"; abandonFocusIfIdle(); }
        else { fail(done, "UNSUPPORTED"); return; }
        reply(s, done); emit(s, "statechange", null);
    }
    private void recorder(Session s, String op, JSONObject args, BridgeResult.Once done) throws Exception {
        if ("recordStart".equals(op)) {
            exact(args, "contextId", "action", "maxDuration"); int limit = (int)number(args, "maxDuration", 1, 300); if (args.getDouble("maxDuration") != limit) throw new IllegalArgumentException();
            if (s.recorder != null || s.recorded != null || s.output != null || microphoneLease != null) { fail(done, "RESOURCE_EXHAUSTED"); return; }
            if (!foreground.getAsBoolean()) { fail(done, "CANCELLED"); return; }
            microphoneLease = s; s.permissionPending = true; s.limit = limit; s.pending = done;
            permission.request(granted -> main.post(() -> {
                s.permissionPending = false; BridgeResult.Once reply = s.pending; s.pending = null;
                if (!granted || s.closing || disposed || !foreground.getAsBoolean()) { microphoneLease = null; fail(reply, granted ? "CANCELLED" : "PERMISSION_DENIED"); if (s.closing) close(s, null); return; }
                try { startRecorder(s); reply(s, reply); emit(s, "statechange", null); }
                catch (Exception error) { fail(reply, "MEDIA_ERROR"); close(s, null); }
            })); return;
        }
        exact(args, "contextId", "action");
        if ("recordCancel".equals(op)) { endRecorder(s, false); done.complete(BridgeResult.success(MizarDeviceFragment.map("cancelled", true))); return; }
        if ("recordStop".equals(op)) { if (s.recorded == null) endRecorder(s, true); if (s.recorded == null) { fail(done, "INVALID_ARGUMENT"); return; } s.claimed = true; done.complete(BridgeResult.success(MizarDeviceFragment.map("file", s.recorded))); return; }
        if (s.recorder == null || !s.state.equals("recording") && !s.state.equals("paused")) { fail(done, "INVALID_ARGUMENT"); return; }
        if (!supportsRecorderPause()) { fail(done, "UNSUPPORTED"); return; }
        if ("recordPause".equals(op) && s.state.equals("recording")) { s.recorder.pause(); s.state = "paused"; s.paused = true; }
        else if ("recordResume".equals(op) && s.state.equals("paused")) { if (!foreground.getAsBoolean()) { fail(done, "CANCELLED"); return; } s.recorder.resume(); s.state = "recording"; s.paused = false; }
        else { fail(done, "INVALID_ARGUMENT"); return; }
        reply(s, done); emit(s, "statechange", null);
    }
    private void startRecorder(Session s) throws Exception {
        s.outputId = UUID.randomUUID().toString();
        if (!files.reserve(s.outputId, MAX_BYTES)) throw new IllegalStateException("Recorder quota exhausted");
        s.output = new File(files.directory(), "mizar-record-" + s.outputId + ".m4a");
        s.outputDescriptor = android.system.Os.open(s.output.getPath(), android.system.OsConstants.O_CREAT | android.system.OsConstants.O_EXCL | android.system.OsConstants.O_WRONLY | android.system.OsConstants.O_NOFOLLOW, 0600);
        MediaRecorder r = new MediaRecorder(); s.recorder = r;
        r.setAudioSource(MediaRecorder.AudioSource.MIC); r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4); r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
        r.setAudioSamplingRate(44100); r.setAudioChannels(1); r.setAudioEncodingBitRate(64000); r.setOutputFile(s.outputDescriptor); r.setMaxDuration(s.limit * 1000); r.setMaxFileSize(MAX_BYTES);
        r.setOnInfoListener((recorder, what, extra) -> { if (s.recorder != recorder) return; if (what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED || what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_FILESIZE_REACHED) { try { endRecorder(s, true); emit(s, "ended", null); } catch (Exception e) { s.state = "error"; emit(s, "error", "MEDIA_ERROR"); } } });
        r.setOnErrorListener((recorder, what, extra) -> { if (s.recorder != recorder) return; try { endRecorder(s, false); } catch (Exception ignored) {} s.state = "error"; emit(s, "error", "MEDIA_ERROR"); });
        r.prepare(); if (!foreground.getAsBoolean() || disposed || s.closing) throw new IllegalStateException("Recorder left foreground"); r.start(); s.state = "recording";
    }
    private void endRecorder(Session s, boolean keep) throws Exception {
        Exception failure = null;
        if (s.recorder != null) {
            MediaRecorder r = s.recorder;
            try { r.stop(); } catch (RuntimeException error) { failure = error; keep = false; }
            // Actual release precedes FD close, file admission and microphone lease return.
            try { r.release(); s.recorder = null; } catch (RuntimeException error) { throw error; }
        }
        if (s.outputDescriptor != null) { android.system.Os.close(s.outputDescriptor); s.outputDescriptor = null; }
        if (s.output != null) {
            if (keep) {
                long size = s.output.length(); MediaMetadataRetriever metadata = new MediaMetadataRetriever(); double duration;
                try { metadata.setDataSource(s.output.getAbsolutePath()); duration = Double.parseDouble(metadata.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)) / 1000.0; if (!"yes".equals(metadata.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO))) throw new IllegalStateException("No audio track"); }
                finally { metadata.release(); }
                if (size < 1 || size > MAX_BYTES || duration <= 0 || duration > s.limit + 1 || !files.commit(s.outputId, s.output)) throw new IllegalStateException("Invalid recorded audio");
                s.recorded = MizarDeviceFragment.map("id", s.outputId, "path", Uri.fromFile(s.output).toString(), "size", size, "name", "recording.m4a", "mimeType", "audio/mp4", "duration", duration); s.output = null; s.outputId = null;
            } else { files.discard(s.outputId, s.output); s.output = null; s.outputId = null; }
        }
        if (microphoneLease == s) microphoneLease = null;
        s.state = "stopped"; s.paused = false;
        if (failure != null && keep) throw failure;
    }
    private boolean current(Session s, MediaPlayer p) { return sessions.get(s.id) == s && s.player == p; }
    private void releasePlayer(Session s) {
        if (s.player != null) { s.player.release(); s.player = null; }
        if (s.sourceId != null) { files.release(s.sourceId); s.sourceId = null; }
        abandonFocusIfIdle();
    }
    private void close(Session s, BridgeResult.Once done) {
        s.closing = true;
        if (s.permissionPending) { if (done != null) main.postDelayed(() -> close(s, done), 25); return; }
        try {
            if (s.pending != null) { BridgeResult.Once pending = s.pending; s.pending = null; fail(pending, "CANCELLED"); }
            releasePlayer(s); endRecorder(s, false);
            if (s.recorded != null && !s.claimed) { String id = (String)s.recorded.get("id"); files.discard(id, new File(Uri.parse((String)s.recorded.get("path")).getPath())); s.recorded = null; }
            sessions.remove(s.id); s.state = "closed";
            if (done != null) done.complete(BridgeResult.success(MizarDeviceFragment.map("closed", true)));
            detachIfIdle();
        } catch (Exception failure) { cleanup.add(this); fail(done, "MEDIA_ERROR"); }
    }
    private boolean focus() {
        if (focused) return true;
        if (audio == null || audio.requestAudioFocus(focus, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) return false;
        focused = true;
        observeNoisyRoute();
        return true;
    }
    private void observeNoisyRoute() { if (!receiverAttached) { context.registerReceiver(noisy, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)); receiverAttached = true; } }
    private void abandonFocusIfIdle() { if (!focused) return; for (Session s : sessions.values()) if (!s.mixWithOthers && s.player != null && s.state.equals("playing")) return; audio.abandonAudioFocus(focus); focused = false; }
    private void detachIfIdle() { if (!sessions.isEmpty()) return; if (receiverAttached) { context.unregisterReceiver(noisy); receiverAttached = false; } abandonFocusIfIdle(); cleanup.remove(this); }
    private Map<String, Object> snapshot(Session s) {
        double current = 0, duration = 0;
        if (s.player != null && !s.state.equals("idle") && s.pending == null) try { current = s.player.getCurrentPosition() / 1000.0; duration = s.player.getDuration() / 1000.0; } catch (RuntimeException ignored) {}
        if (s.recorded != null) duration = ((Number)s.recorded.get("duration")).doubleValue();
        return MizarDeviceFragment.map("state", s.state, "currentTime", Math.max(0, current), "duration", Math.max(0, duration), "volume", (double)s.volume, "loop", s.loop);
    }
    private void reply(Session s, BridgeResult.Once done) { if (done != null) done.complete(BridgeResult.success(MizarDeviceFragment.map("snapshot", snapshot(s)))); }
    private void emit(Session s, String type, String error) { if (disposed || s.closing) return; Map<String, Object> event = snapshot(s); event.put("contextId", s.id); event.put("sequence", ++s.sequence); event.put("type", type); if (error != null) event.put("errorCode", error); events.accept(event); }
    private void tick(Session s) { main.postDelayed(() -> { if (!disposed && !s.closing && s.state.equals("playing") && sessions.get(s.id) == s) { emit(s, "timeupdate", null); tick(s); } }, 500); }
    private void interrupt(String type) { interrupt(type,false); }
    private void interrupt(String type,boolean preserveTransientFocus) { for (Session s : new java.util.ArrayList<>(sessions.values())) { try { if (s.player != null && s.state.equals("playing")) { s.player.pause(); s.state = "paused"; emit(s, type, null); } if (s.recorder != null || s.permissionPending) { if (s.permissionPending) s.closing = true; else endRecorder(s, false); emit(s, type, null); } } catch (Exception e) { s.state = "error"; emit(s, "error", "MEDIA_ERROR"); } } if(!preserveTransientFocus)abandonFocusIfIdle(); }
    MediaRecorder activeRoutingRecorder(String id){for(Session s:sessions.values())if((id==null||s.id.equals(id))&&s.kind.equals("recorder")&&!s.closing&&s.recorder!=null&&s.state.equals("recording"))return s.recorder;return null;}
    void routeDisconnected(){interrupt("routechange");}
    void background() { interrupt("interruption"); }
    void dispose() { disposed = true; cleanup.add(this); routing.dispose(); for (Session s : new java.util.ArrayList<>(sessions.values())) close(s, null); if (sessions.isEmpty()) detachIfIdle(); }
    private static void fail(BridgeResult.Once done, String code) { if (done != null) done.complete(BridgeResult.failure(code, "Owned audio operation did not complete.")); }
}
