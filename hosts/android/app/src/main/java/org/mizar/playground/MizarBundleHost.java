package org.mizar.playground;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewTreeObserver;
import android.view.animation.PathInterpolator;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.ProgressBar;
import android.widget.Button;
import android.view.Gravity;
import com.lynx.tasm.LynxView;
import java.util.LinkedHashMap;
import java.util.Map;
import org.json.JSONObject;

/** Original updater's snapshot -> destroy -> rebuild -> frontend/layout/draw barriers. */
final class MizarBundleHost {
    private static final int MAX_SNAPSHOT_PIXELS = 4 * 1024 * 1024;
    private static final long BOOT_TIMEOUT_MS = 8000;
    interface Host { LynxView current(); FrameLayout root(); void rebuild(byte[] bytes); default void rendered(LynxView view) {} }
    private final MainActivity activity;
    private final Host host;
    private final MizarBundleUpdater updater;
    private final MizarBundleUpdater.ReadyListener ready;
    private MizarBundleUpdater.StartupRequest startup;
    private FrameLayout cover;
    private ImageView snapshot;
    private View loading;
    private Button retry;
    private LynxView owner;
    private Runnable timeout;
    private ViewTreeObserver.OnDrawListener draw;
    private ViewTreeObserver observer;
    private boolean firstScreen, booted, contentReady, committed, presented, observing, disposed;
    private long bootRemaining, bootDeadline;
    private long drawGeneration;
    private String resume;

    MizarBundleHost(MainActivity activity, Host host) {
        this.activity = activity; this.host = host; updater = MizarBundleUpdater.shared(activity);
        ready = () -> { LynxView view = host.current(); if (!disposed && view != null) view.sendGlobalEvent("MizarBundleReady", new com.lynx.react.bridge.JavaOnlyArray()); };
        updater.setReadyListener(ready);
    }
    void prepare(MizarBundleUpdater.StartupListener listener) {
        // 本地直入已有启动页保护，不再叠加查包用的白色转圈。
        if (updater.needsLaunchCheck()) showCover(null);
        startup = updater.prepareStartup(bytes -> { if (!disposed) listener.onStartupBundleReady(bytes); });
    }
    // 只接受已移除启动图的业务首帧；IFR 预览和加载回执都不能提前发起检查。
    void presented(LynxView view) {
        if (presented || !committed || !visibleDraw(view, drawGeneration)) return;
        presented = true;
        updater.firstScreenPresented();
    }
    // 只有 onStop 后的真实返回走这里。首帧尚未显示时，不能把首次进入误当成可热切换。
    void foreground() { if (!disposed && presented) updater.checkForUpdate("foreground"); }
    void background() {
        if (snapshot != null && timeout != null) bootRemaining = Math.max(0, bootDeadline - android.os.SystemClock.uptimeMillis());
        drawGeneration++; clearWait(); observing = false;
    }
    void resumed() { if (disposed) return; armTimeout(); awaitDraw(); }
    private void armTimeout() {
        if (timeout != null || committed || owner == null || !activity.isBundleForeground() || (!updater.isAwaitingBoot() && cover == null)) return;
        LynxView view = owner;
        final long generation = drawGeneration;
        bootDeadline = android.os.SystemClock.uptimeMillis() + bootRemaining;
        timeout = () -> { if (generation == drawGeneration && !committed && activity.isBundleForeground()) failed(view, "boot timeout"); };
        host.root().postDelayed(timeout, bootRemaining);
    }
    boolean started(LynxView view) {
        drawGeneration++; clearWait(); owner = view; firstScreen = booted = observing = committed = presented = false;
        contentReady = snapshot == null; bootRemaining = BOOT_TIMEOUT_MS;
        boolean journaled = updater.markBundleLoadStarted();
        armTimeout();
        return journaled;
    }
    void firstScreen(LynxView view) { if (current(view)) { firstScreen = true; awaitDraw(); } }
    // IFR 只可露出冷启动占位。换包时旧画面保留到新业务页量测、启动回执和可见帧均通过。
    void preview(LynxView view) { if (snapshot == null && firstScreen && visibleDraw(view, drawGeneration)) removeCover(); }
    void contentReady(LynxView view) { if (current(view)) { contentReady = true; awaitDraw(); } }
    void failed(LynxView view, String reason) {
        if (!current(view)) return; drawGeneration++; clearWait();
        if (updater.rollbackUnbootedBundle(reason)) host.rebuild(updater.readCurrentBundle());
        else {
            if (cover == null) showCover(null);
            setLoading(false);
            retry.setVisibility(View.VISIBLE);
            retry.setOnClickListener(button -> {
                retry.setVisibility(View.GONE);
                setLoading(true);
                host.rebuild(updater.readCurrentBundle());
            });
        }
    }
    private boolean current(LynxView view) { return !disposed && view != null && owner == view && host.current() == view && !activity.isFinishing(); }
    private boolean authority(Object context) { return current(host.current()) && host.current().getLynxContext() == context; }
    void invoke(Object context, String action, String json, BridgeResult.Once result) {
        if (!authority(context)) { result.complete(BridgeResult.failure("CANCELLED", "Bundle update runtime is no longer current.")); return; }
        try {
            if (json == null || json.length() > 65536) throw new IllegalArgumentException();
            JSONObject input = new JSONObject(json);
            if (!"applyPendingBundle".equals(action) && input.length() != 0) throw new IllegalArgumentException();
            if ("getBundleUpdateState".equals(action)) {
                Map<String,Object> state = new LinkedHashMap<>(); state.put("mode", "native-manifest"); state.put("enabled", updater.isEnabled()); state.put("pending", updater.hasPending()); state.put("current", updater.currentLabel()); state.put("awaitingBoot", updater.isAwaitingBoot());
                if (resume != null) state.put("resume", resumePacket(new JSONObject(resume)));
                // 旧运行时严格校验 data，导航提示仅放在回执信封。
                Map<String,Object> reply = BridgeResult.success(state);
                if (updater.hasNavigationPending()) reply.put("navigationPending", true);
                result.complete(reply);
            } else if ("checkBundleUpdate".equals(action)) { updater.checkForUpdate("manual"); result.complete(BridgeResult.success(null)); }
            else if ("reportBundleBooted".equals(action)) { result.complete(BridgeResult.success(null)); booted = true; awaitDraw(); }
            else if ("applyPendingBundle".equals(action)) {
                boolean afterNavigation = input.has("afterNavigation");
                if (afterNavigation && (!Boolean.TRUE.equals(input.get("afterNavigation")) || !input.has("resumeStack"))) throw new IllegalArgumentException();
                if (input.length() != (input.has("resumeStack") ? 1 : 0) + (afterNavigation ? 1 : 0)) throw new IllegalArgumentException();
                if (input.has("resumeStack") && !MizarHostConfig.ownsResume(activity, input.getJSONObject("resumeStack"))) throw new IllegalArgumentException();
                String nextResume = input.has("resumeStack") ? new JSONObject(resumePacket(input.getJSONObject("resumeStack"))).toString() : null;
                boolean eligible = updater.hasPending() || (afterNavigation && updater.hasNavigationPending());
                if (!presented || cover != null || !eligible || !capture()) { result.complete(BridgeResult.success(MizarDeviceFragment.map("applied", false))); return; }
                byte[] data = updater.promotePendingForApply(afterNavigation);
                if (data == null) { removeCover(); result.complete(BridgeResult.success(MizarDeviceFragment.map("applied", false))); return; }
                resume = nextResume;
                result.complete(BridgeResult.success(MizarDeviceFragment.map("applied", true)));
                // Native receipt first, then retire the old card. Never overlap two runtimes.
                activity.getWindow().getDecorView().post(() -> { if (!disposed) host.rebuild(data); });
            } else result.complete(BridgeResult.failure("UNSUPPORTED", "Unknown bundle update action."));
        } catch (Exception invalid) { result.complete(BridgeResult.failure("INVALID_ARGUMENT", "Invalid local bundle resume snapshot.")); }
    }
    private static Map<String,Object> resumePacket(JSONObject input) throws Exception {
        if (input.length() != (input.has("state") ? 5 : 4) || !(input.get("v") instanceof Number) || ((Number)input.get("v")).doubleValue() != 1 || !(input.get("appId") instanceof String) || !(input.get("environment") instanceof String) || input.getString("appId").length() > 256 || input.getString("environment").length() > 64 || input.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 65536) throw new IllegalArgumentException();
        org.json.JSONArray entries = input.getJSONArray("stack"); if (entries.length() < 1 || entries.length() > 50) throw new IllegalArgumentException();
        java.util.List<Map<String,Object>> stack = new java.util.ArrayList<>();
        for (int index = 0; index < entries.length(); index++) {
            JSONObject entry = entries.getJSONObject(index); String url = entry.getString("url");
            if (entry.length() != (entry.has("pane") ? 2 : 1) || !url.startsWith("/") || url.startsWith("//") || url.length() > 4096 || url.indexOf('#') >= 0 || url.indexOf('\\') >= 0) throw new IllegalArgumentException();
            for (int offset = 0; offset < url.length(); offset++) if (url.charAt(offset) < 32) throw new IllegalArgumentException();
            Map<String,Object> item = new LinkedHashMap<>(); item.put("url", url);
            if (entry.has("pane")) { String pane = entry.getString("pane"); if (!java.util.Arrays.asList("auto","single","detail").contains(pane)) throw new IllegalArgumentException(); item.put("pane", pane); }
            stack.add(item);
        }
        Map<String,Object> result = MizarDeviceFragment.map("v", 1, "appId", input.getString("appId"), "environment", input.getString("environment"), "stack", stack);
        if (input.has("state")) {
            JSONObject state = input.getJSONObject("state"); if (state.length() > 16 || state.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 8192) throw new IllegalArgumentException();
            Map<String,String> values = new LinkedHashMap<>(); java.util.Iterator<String> keys = state.keys();
            while (keys.hasNext()) { String key = keys.next(); Object value = state.get(key); if (!key.matches("[A-Za-z0-9_.:-]{1,64}") || java.util.Arrays.asList("__proto__","constructor","prototype").contains(key) || !(value instanceof String) || ((String)value).getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 1024) throw new IllegalArgumentException(); values.put(key,(String)value); }
            result.put("state",values);
        }
        return result;
    }
    private boolean capture() {
        LynxView view = host.current();
        if (!visibleDraw(view, drawGeneration)) return false;
        int width = view.getWidth(), height = view.getHeight();
        // 高分屏、折叠屏仍保留完整旧画面，ARGB 快照不超过 16 MiB。
        double scale = Math.min(1, Math.sqrt(MAX_SNAPSHOT_PIXELS / ((double) width * height)));
        int w = Math.max(1, (int) (width * scale)), h = Math.max(1, (int) (height * scale));
        if (w > MAX_SNAPSHOT_PIXELS / h) return false;
        Bitmap bitmap = null;
        try {
            bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(bitmap);
            if (w != width || h != height) canvas.scale((float) w / width, (float) h / height);
            view.draw(canvas);
            showCover(bitmap); return true;
        } catch (RuntimeException | OutOfMemoryError failed) { if (bitmap != null) bitmap.recycle(); removeCover(); return false; }
    }
    private int dp(int value) { return Math.round(value * activity.getResources().getDisplayMetrics().density); }
    private void showCover(Bitmap bitmap) {
        if (cover != null) return;
        cover = new FrameLayout(activity); cover.setClickable(true); cover.setBackgroundColor(android.graphics.Color.WHITE);
        // Warm updates retain the last good frame. Cold startup is a neutral
        // loading guard, not a second branded splash after the system logo.
        if (bitmap != null) { snapshot = new ImageView(activity); snapshot.setImageBitmap(bitmap);
            snapshot.setScaleType(ImageView.ScaleType.FIT_XY);
            cover.addView(snapshot, new FrameLayout.LayoutParams(-1, -1));
            loading = new RefreshLoading(activity);
            cover.addView(loading, new FrameLayout.LayoutParams(-1, -1));
        } else {
            ProgressBar spinner = new ProgressBar(activity);
            spinner.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(0xffd83a48));
            loading = spinner;
            cover.addView(loading, new FrameLayout.LayoutParams(dp(32), dp(32), Gravity.CENTER));
        }
        retry = new Button(activity); retry.setText("加载失败，重试"); retry.setVisibility(android.view.View.GONE); cover.addView(retry,new FrameLayout.LayoutParams(-2,-2,Gravity.CENTER));
        host.root().addView(cover,new FrameLayout.LayoutParams(-1,-1));
        setLoading(true);
    }
    private void setLoading(boolean active) {
        if (loading instanceof RefreshLoading) ((RefreshLoading) loading).setActive(active);
        else loading.setVisibility(active ? View.VISIBLE : View.GONE);
    }

    // 旧页面已卸载，按阻塞请求的紧凑样式在快照正中绘制，蒙层与卡片一起延迟显示。
    private static final class RefreshLoading extends View {
        private static final long DELAY_MS = 180, SLOW_MS = 5000;
        private static final long PULSE_MS = 1050, STAGGER_MS = 160;
        private static final PathInterpolator EASE = new PathInterpolator(.42f, 0, .58f, 1);
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final float density, baseline;
        private long started;
        private String text;
        private final Runnable reveal = () -> {
            setContentDescription(text);
            setVisibility(VISIBLE);
        };
        private final Runnable slow = () -> {
            text = "加载较慢，请稍候";
            setContentDescription(text);
            invalidate();
        };
        RefreshLoading(MainActivity activity) {
            super(activity);
            density = activity.getResources().getDisplayMetrics().density;
            setBackgroundColor(0x3d181a1f);
            paint.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
            paint.setTextAlign(Paint.Align.CENTER);
            paint.setTextSize(14 * density);
            baseline = 25 * density - (paint.ascent() + paint.descent()) / 2;
        }
        void setActive(boolean active) {
            removeCallbacks(reveal);
            removeCallbacks(slow);
            setVisibility(active ? INVISIBLE : GONE);
            if (!active) return;
            text = "正在加载内容";
            started = SystemClock.uptimeMillis();
            postDelayed(reveal, DELAY_MS);
            postDelayed(slow, SLOW_MS);
        }
        @Override protected void onDraw(Canvas canvas) {
            if (!isShown() || getWidth() <= 0 || getHeight() <= 0) return;
            float cx = getWidth() / 2f, cy = getHeight() / 2f;
            paint.setColor(0xf022242a);
            canvas.drawRoundRect(cx - 76 * density, cy - 49 * density, cx + 76 * density, cy + 49 * density,
                    18 * density, 18 * density, paint);
            paint.setColor(0xffffffff);
            canvas.drawText(text, cx, cy + baseline, paint);

            // 与请求动画共用节奏：相邻圆点错开 160ms，在同一帧时钟上绘制，无额外定时器。
            long elapsed = SystemClock.uptimeMillis() - started - DELAY_MS;
            paint.setColor(0xffff9ba2);
            for (int i = 0; i < 3; i++) {
                long phase = Math.max(0, elapsed - i * STAGGER_MS) % PULSE_MS;
                float pulse = EASE.getInterpolation(1 - Math.abs(1 - 2f * phase / PULSE_MS));
                paint.setAlpha(Math.round(255 * (.35f + .65f * pulse)));
                float radius = 4 * density * (.72f + .28f * pulse);
                canvas.drawCircle(cx + (i - 1) * 14 * density, cy - 16 * density, radius, paint);
            }
            postInvalidateOnAnimation();
        }
    }
    private void awaitDraw() {
        LynxView view = owner; if (!current(view) || !activity.isBundleForeground() || committed || !contentReady || !firstScreen || !booted || observing) return; observing = true;
        final long generation = drawGeneration;
        final boolean[] drawn = { false };
        observer = view.getViewTreeObserver(); draw = () -> { if (drawn[0] || !visibleDraw(view, generation)) return; drawn[0] = true; view.post(() -> {
            if (!visibleDraw(view, generation)) return; clearDraw(); view.postOnAnimation(() -> { if (!visibleDraw(view, generation)) return; clearWait(); if (!updater.reportBooted()) { host.rebuild(null); return; } committed = true; resume = null; removeCover(); host.rendered(view); });
        }); }; observer.addOnDrawListener(draw); view.invalidate();
    }
    // Removing a draw listener cannot retract its already queued post/frame.
    // A hidden or retired generation must never commit a remote boot or expose
    // the next runtime; returning foreground requires a fresh visible draw.
    private boolean visibleDraw(LynxView view, long generation) { return generation == drawGeneration && current(view) && activity.isBundleForeground() && view.isAttachedToWindow() && view.isShown() && view.getWidth() > 0 && view.getHeight() > 0; }
    private void clearDraw() { if (observer != null && observer.isAlive() && draw != null) observer.removeOnDrawListener(draw); draw = null; observer = null; }
    private void clearWait() { if (timeout != null) host.root().removeCallbacks(timeout); timeout = null; clearDraw(); }
    private void removeCover() {
        if (cover == null) return;
        if (loading != null) setLoading(false);
        cover.animate().cancel();
        host.root().removeView(cover);
        if (snapshot != null) snapshot.setImageDrawable(null);
        if (retry != null) retry.setOnClickListener(null);
        snapshot = null; retry = null; loading = null; cover = null;
    }
    void dispose() { if (disposed) return; disposed = true; drawGeneration++; clearWait(); startupCancel(); updater.clearReadyListener(ready); removeCover(); owner = null; resume = null; }
    private void startupCancel() { if (startup != null) startup.cancel(); startup = null; }
}
