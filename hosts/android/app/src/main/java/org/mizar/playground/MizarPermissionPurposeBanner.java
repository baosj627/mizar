// Disclosure presentation derived from MizarPermissionPurposeBanner.
// Copyright 2026 Mizar. All rights reserved.
package org.mizar.playground;

import android.app.Activity;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Predicate;

/** Framework-owned non-modal top strip; no optional SDK dependency or authorization controls. */
final class MizarPermissionPurposeBanner implements MizarPermissionPurposeRequest.Port {
    private final Handler main = new Handler(Looper.getMainLooper());
    private final WeakReference<Activity> activity;
    private final String[] permissions;
    private final Predicate<Activity> ownerActive;
    private ViewGroup parent;
    private LinearLayout banner;

    MizarPermissionPurposeBanner(Activity activity, String[] permissions, Predicate<Activity> ownerActive) {
        this.activity = new WeakReference<>(activity);
        this.permissions = permissions.clone(); this.ownerActive = ownerActive;
    }
    @Override public boolean active() {
        Activity current = activity.get();
        return current != null && !current.isFinishing() && !current.isDestroyed() && ownerActive.test(current);
    }
    @Override public void show() {
        if (banner != null) return;
        Activity current = activity.get();
        if (current == null) throw new MizarPermissionPurposeRequest.Cancelled();
        List<String> missing = new ArrayList<>();
        for (String permission : permissions)
            if (current.checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) missing.add(permission);
        if (missing.isEmpty()) return; // Already-authorized permissions never show another disclosure.
        Window window = current.getWindow();
        View decor = window != null ? window.getDecorView() : null;
        if (!(decor instanceof ViewGroup)) throw new IllegalStateException("Permission disclosure requires an active host window.");
        parent = (ViewGroup) decor;
        banner = new LinearLayout(current);
        banner.setOrientation(LinearLayout.VERTICAL);
        banner.setGravity(Gravity.CENTER_VERTICAL);
        banner.setClickable(false); banner.setFocusable(false);
        banner.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
        banner.setElevation(dp(current, 18));
        banner.setPadding(dp(current, 16), dp(current, 10), dp(current, 16), dp(current, 12));
        GradientDrawable background = new GradientDrawable();
        background.setColor(0xFFFFF4DD); background.setStroke(1, 0xFFE9A637); background.setCornerRadius(0f);
        banner.setBackground(background);
        TextView title = new TextView(current);
        title.setText("权限用途说明"); title.setTextColor(0xFF4A3213); title.setTextSize(14f);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        banner.addView(title, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        TextView body = new TextView(current);
        body.setText(MizarPermissionPurposeRequest.describe(missing.toArray(new String[0])));
        body.setTextColor(0xFF5E4A2B); body.setTextSize(13f); body.setLineSpacing(0f, 1.1f);
        LinearLayout.LayoutParams bodyParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bodyParams.topMargin = dp(current, 3); banner.addView(body, bodyParams);
        parent.addView(banner, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP));
        ViewCompat.setOnApplyWindowInsetsListener(banner, (view, insets) -> {
            Insets safe = insets.getInsets(WindowInsetsCompat.Type.statusBars() | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(dp(current, 16), safe.top + dp(current, 10), dp(current, 16), dp(current, 12));
            return insets;
        });
        ViewCompat.requestApplyInsets(banner);
    }
    @Override public boolean later(Runnable work, long delay) { return main.postDelayed(work, delay); }
    @Override public void remove(Runnable work) { main.removeCallbacks(work); }
    @Override public void hide() {
        ViewGroup oldParent = parent; View oldBanner = banner;
        parent = null; banner = null;
        if (oldParent != null && oldBanner != null && oldBanner.getParent() == oldParent)
            try { oldParent.removeView(oldBanner); } catch (RuntimeException ignored) { /* Destroyed host. */ }
    }
    private static int dp(Activity activity, int value) {
        return Math.round(value * activity.getResources().getDisplayMetrics().density);
    }
}
