package org.mizar.playground;

import android.annotation.TargetApi;
import android.app.Activity;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewTreeObserver;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import com.lynx.tasm.LynxView;
import java.util.ArrayList;
import java.util.List;

/** Holds the actual Android 12 exit view without preventing Lynx layout/draw. */
final class MizarStartupSplash {
    interface Host { LynxView current(); boolean foreground(); void retry(); default void presented(LynxView view) {} default void previewed(LynxView view) {} default void contentReady(LynxView view) {} }
    private interface SplashHandle { void remove(); }
    private static final long TIMEOUT_MS = 15000;
    private static final int MAX_REPLIES = 16;
    private final Activity activity;
    private final Host host;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final MizarStartupGate gate = new MizarStartupGate();
    private final List<BridgeResult.Once> replies = new ArrayList<>();
    private final List<BridgeResult.Once> previewReplies = new ArrayList<>();
    private FrameLayout root;
    private LynxView owner;
    private View legacy;
    private LinearLayout error;
    private Button retry;
    private SplashHandle systemSplash;
    private ViewTreeObserver observer;
    private ViewTreeObserver.OnDrawListener draw;
    private Runnable timeout, reveal, previewAck;
    private boolean warmUpdate, deadlinePaused;
    private long deadline, remaining;
    private boolean disposed, splashReleased, windowEntered, initialPresented, drawnInForeground, retrying, retryAvailable;

    MizarStartupSplash(Activity activity, Host host) {
        this(activity, host, false);
    }
    MizarStartupSplash(Activity activity, Host host, boolean afterPrivacyPrompt) {
        this.activity = activity; this.host = host;
        // 隐私窗已经展示后，系统启动图已自然退出；不能等待不会重放的旧退出句柄。
        if (afterPrivacyPrompt) splashReleased = true;
        else if (Build.VERSION.SDK_INT >= 31) Api31.install(activity, this);
    }

    void begin(LynxView view, FrameLayout container, boolean waitForOta) {
        if (disposed || view == null || container == null) return;
        clearWait(); settle(BridgeResult.failure("CANCELLED", "Startup owner was replaced.")); settlePreview(BridgeResult.failure("CANCELLED", "Startup owner was replaced."));
        root = container; owner = view; drawnInForeground = false; retrying = retryAvailable = false;
        long token = gate.start(view, waitForOta);
        // Before API31 this is the exact window-background drawable, not a
        // separately scaled logo. API31 retains the OS-provided splash itself.
        if (Build.VERSION.SDK_INT < 31 && !initialPresented && legacy == null) {
            legacy = new FrameLayout(activity); legacy.setBackgroundResource(R.drawable.mizar_launch_background); legacy.setClickable(true);
            root.addView(legacy, new FrameLayout.LayoutParams(-1, -1));
        }
        if (error != null) { if (retry != null) { retry.setText("正在重试…"); retry.setEnabled(false); } error.bringToFront(); }
        timeout = () -> onDeadline(view, token);
        warmUpdate = initialPresented && waitForOta;
        remaining = TIMEOUT_MS;
        deadlinePaused = warmUpdate && !host.foreground();
        if (!deadlinePaused) {
            deadline = android.os.SystemClock.uptimeMillis() + remaining;
            main.postDelayed(timeout, TIMEOUT_MS);
        }
    }

    void protect() { if (legacy != null) legacy.bringToFront(); if (error != null) error.bringToFront(); }
    private boolean current(LynxView view, long token) { return !disposed && !activity.isFinishing() && !activity.isDestroyed() && host.current() == view && gate.current(view, token); }
    void loaded(LynxView view) { if (current(view, gate.generation()) && gate.loaded(view)) observe(); }
    void firstScreen(LynxView view) { if (current(view, gate.generation()) && gate.firstScreen(view)) observe(); }
    void otaRendered(LynxView view) { if (current(view, gate.generation()) && gate.otaRendered(view)) { observe(); scheduleReveal(view, gate.generation()); } }

    void frontendReady(LynxView view, BridgeResult.Once result) {
        if (!current(view, gate.generation())) { result.complete(BridgeResult.failure("CANCELLED", "Startup runtime is no longer current.")); return; }
        if (gate.settled(view)) { result.complete(BridgeResult.success(null)); return; }
        if (replies.size() >= MAX_REPLIES) { result.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "Too many startup receipts.")); return; }
        if (!gate.frontendReady(view)) { result.complete(BridgeResult.failure("MEDIA_ERROR", "Startup requires retry.")); return; }
        host.contentReady(view);
        replies.add(result); observe();
    }

    void frontendPreview(LynxView view, BridgeResult.Once result) {
        if (!current(view, gate.generation())) { result.complete(BridgeResult.failure("CANCELLED", "Startup runtime is no longer current.")); return; }
        if (gate.previewSettled(view)) { result.complete(BridgeResult.success(null)); return; }
        if (previewReplies.size() >= MAX_REPLIES) { result.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "Too many preview receipts.")); return; }
        if (!gate.previewReady(view)) { result.complete(BridgeResult.failure("MEDIA_ERROR", "Startup requires retry.")); return; }
        previewReplies.add(result); observe();
    }

    private void observe() {
        LynxView view = owner; long token = gate.generation();
        if (!current(view, token) || !host.foreground() || !gate.canObserve(view, token) || draw != null) return;
        observer = view.getViewTreeObserver();
        if (!observer.isAlive()) { observer = null; return; }
        final boolean[] received = { false };
        draw = () -> {
            if (received[0] || !current(view, token) || !host.foreground() || !view.isAttachedToWindow() || view.getVisibility() != View.VISIBLE || view.getWidth() < 1 || view.getHeight() < 1) return;
            received[0] = true;
            if (!gate.drawn(view, token)) return;
            drawnInForeground = true;
            // Neither remove OnDrawListener nor SplashScreenView during draw.
            view.post(() -> { if (!current(view, token)) return; clearDraw(); scheduleReveal(view, token); });
        };
        observer.addOnDrawListener(draw); view.invalidate();
    }

    private void scheduleReveal(LynxView view, long token) {
        if (reveal != null || awaitingSystemExit() || previewAck != null || !drawnInForeground || !current(view, token) || (!gate.canReveal(view, token, host.foreground()) && !gate.canPreview(view, token, host.foreground()))) return;
        reveal = () -> {
            reveal = null;
            if (awaitingSystemExit() || !drawnInForeground || !current(view, token) || !view.isAttachedToWindow() || !view.isShown() || view.getWidth() < 1 || view.getHeight() < 1) return;
            if (!gate.canReveal(view, token, host.foreground())) {
                if (!gate.canPreview(view, token, host.foreground())) return;
                // 仅呈现 IFR 壳；超时、业务 ready、开发包及 OTA 提交仍由原路径负责。
                removeLegacy(); removeError(); removeSystemSplash(); host.previewed(view);
                previewAck = () -> {
                    previewAck = null;
                    if (!current(view, token)) return;
                    if (!drawnInForeground || !view.isAttachedToWindow() || !view.isShown() || view.getWidth() < 1 || view.getHeight() < 1 || !gate.previewed(view, token, host.foreground())) { observe(); return; }
                    settlePreview(BridgeResult.success(null)); scheduleReveal(view, token);
                };
                view.postOnAnimation(previewAck); return;
            }
            presentBusiness(view, token);
        };
        view.postOnAnimation(reveal);
    }

    private void presentBusiness(LynxView view, long token) {
        if (!gate.revealed(view, token, host.foreground())) return;
        clearWait(); initialPresented = true;
        removeLegacy(); removeError(); removeSystemSplash();
        if (current(view, token)) host.presented(view);
        settle(BridgeResult.success(null));
        settlePreview(BridgeResult.success(null));
    }

    private void onDeadline(LynxView view, long token) {
        if (!current(view, token)) return;
        // The last animation runnable may still be queued. A deadline is not
        // a rendering failure if this exact visible owner already drew and the
        // independent business/OTA receipts are complete. Never promote IFR.
        if (drawnInForeground && gate.canReveal(view, token, host.foreground())
                && view.isAttachedToWindow() && view.isShown() && view.getWidth() > 0 && view.getHeight() > 0
                && (!awaitingSystemExit() || (view.hasWindowFocus() && !Api31.hasTransferredView(activity)))) {
            presentBusiness(view, token); return;
        }
        failed(view, token, "TIMEOUT");
    }

    void failed(LynxView view) { failed(view, gate.generation(), "MEDIA_ERROR"); }
    private void failed(LynxView view, long token, String code) {
        if (!current(view, token) || !gate.failed(view, token)) return;
        if ("TIMEOUT".equals(code)) android.util.Log.w("MizarStartup", "First screen timeout: "
                + gate.readinessSummary() + " foreground=" + host.foreground() + " drawnInForeground=" + drawnInForeground
                + " awaitingSystemExit=" + awaitingSystemExit() + " entered=" + windowEntered + " windowFocus=" + view.hasWindowFocus()
                + " attached=" + view.isAttachedToWindow() + " shown=" + view.isShown() + " size=" + view.getWidth() + "x" + view.getHeight());
        clearWait(); showError();
        // Put an explicit recoverable failure view in place before retiring the
        // held system screen. Late exit callbacks remove their original handle.
        root.postOnAnimation(() -> {
            if (!current(view, token)) return;
            removeLegacy(); removeSystemSplash();
            settle(BridgeResult.failure(code, "Startup did not produce a presentable frame; retry is available."));
            settlePreview(BridgeResult.failure(code, "Startup did not produce a presentable frame; retry is available."));
        });
    }

    private void showError() {
        if (root == null) return;
        if (error == null) {
            error = new LinearLayout(activity); error.setOrientation(LinearLayout.VERTICAL); error.setGravity(Gravity.CENTER); error.setBackgroundColor(android.graphics.Color.WHITE); error.setClickable(true);
            TextView title = new TextView(activity); title.setText("启动加载失败"); title.setTextSize(18); title.setTextColor(android.graphics.Color.DKGRAY);
            TextView note = new TextView(activity); note.setText("请检查连接后重试"); note.setTextSize(14); note.setTextColor(android.graphics.Color.GRAY);
            retry = new Button(activity); retry.setText("重试"); retry.setOnClickListener(button -> {
                if (disposed || retrying || !retryAvailable || activity.isFinishing()) return;
                retrying = true; retryAvailable = false; retry.setEnabled(false);
                try { host.retry(); } catch (RuntimeException failure) { retrying = false; retryAvailable = true; retry.setEnabled(true); }
            });
            error.addView(title); error.addView(note); error.addView(retry); root.addView(error, new FrameLayout.LayoutParams(-1, -1));
        }
        retrying = false; retryAvailable = true; retry.setText("重试"); retry.setEnabled(true); error.bringToFront();
    }

    void foreground() {
        if (disposed) return;
        if (timeout != null && deadlinePaused) {
            deadlinePaused = false;
            deadline = android.os.SystemClock.uptimeMillis() + remaining;
            main.postDelayed(timeout, remaining);
        }
        observe();
    }
    void windowEntered() {
        windowEntered = true;
        if (owner != null) scheduleReveal(owner, gate.generation());
    }
    void background() {
        if (disposed) return; drawnInForeground = false; clearDraw();
        if (reveal != null && owner != null) owner.removeCallbacks(reveal); reveal = null;
        if (previewAck != null && owner != null) owner.removeCallbacks(previewAck); previewAck = null;
        // 冷启动保留系统启动图的绝对期限；应用内换包只计前台时间，与 OTA 确认窗口一致。
        if (warmUpdate && timeout != null && !deadlinePaused) {
            deadlinePaused = true;
            remaining = Math.max(0, deadline - android.os.SystemClock.uptimeMillis());
            main.removeCallbacks(timeout);
        }
    }

    private void hold(SplashHandle handle) {
        if (disposed || splashReleased) { handle.remove(); Api31.clear(activity); return; }
        if (systemSplash != null) systemSplash.remove(); systemSplash = handle;
        // A ready Lynx card can precede delivery of the OS exit view. The
        // bootstrap ACK must wait until this actual handle can be removed.
        if (owner != null) scheduleReveal(owner, gate.generation());
    }
    private boolean awaitingSystemExit() {
        // Android only delivers the exit listener when a starting window was
        // actually shown. A fully entered window with no transferred splash
        // has nothing to wait for (notably a warm Activity launch).
        return Build.VERSION.SDK_INT >= 31 && !splashReleased && systemSplash == null
                && (!windowEntered || Api31.hasTransferredView(activity));
    }
    private void removeSystemSplash() {
        splashReleased = true;
        SplashHandle handle = systemSplash; systemSplash = null;
        if (handle != null) handle.remove();
        // Transfer can race a warm-window completion. Keep the listener until
        // it can remove that real view, or until the Activity is destroyed.
        if (Build.VERSION.SDK_INT >= 31 && (handle != null || disposed)) Api31.clear(activity);
    }
    private void removeLegacy() { if (legacy != null && root != null) root.removeView(legacy); legacy = null; }
    private void removeError() { if (error != null) { retry.setOnClickListener(null); if (root != null) root.removeView(error); } error = null; retry = null; }
    private void settle(java.util.Map<String, Object> value) { List<BridgeResult.Once> pending = new ArrayList<>(replies); replies.clear(); for (BridgeResult.Once reply : pending) reply.complete(value); }
    private void settlePreview(java.util.Map<String, Object> value) { List<BridgeResult.Once> pending = new ArrayList<>(previewReplies); previewReplies.clear(); for (BridgeResult.Once reply : pending) reply.complete(value); }
    private void clearDraw() { if (observer != null && observer.isAlive() && draw != null) observer.removeOnDrawListener(draw); observer = null; draw = null; }
    private void clearWait() {
        if (timeout != null) main.removeCallbacks(timeout); timeout = null; clearDraw();
        if (reveal != null && owner != null) owner.removeCallbacks(reveal); reveal = null;
        if (previewAck != null && owner != null) owner.removeCallbacks(previewAck); previewAck = null;
    }
    void dispose() {
        if (disposed) return; disposed = true; clearWait(); gate.dispose();
        removeLegacy(); removeError(); removeSystemSplash(); settle(BridgeResult.failure("CANCELLED", "Startup host was destroyed.")); settlePreview(BridgeResult.failure("CANCELLED", "Startup host was destroyed.")); owner = null; root = null;
    }

    @TargetApi(31)
    private static final class Api31 {
        static void install(Activity activity, MizarStartupSplash owner) {
            activity.getSplashScreen().setOnExitAnimationListener(view -> owner.hold(view::remove));
        }
        static void clear(Activity activity) { activity.getSplashScreen().clearOnExitAnimationListener(); }
        static boolean hasTransferredView(Activity activity) {
            // Android attaches the transferred SplashScreenView directly to
            // DecorView before delivering its listener on a later frame.
            View decor = activity.getWindow().peekDecorView();
            if (!(decor instanceof android.view.ViewGroup)) return false;
            android.view.ViewGroup group = (android.view.ViewGroup) decor;
            for (int i = 0; i < group.getChildCount(); i++)
                if (group.getChildAt(i) instanceof android.window.SplashScreenView) return true;
            return false;
        }
    }
}
