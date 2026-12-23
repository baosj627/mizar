// Copyright 2026 Mizar. All rights reserved.
package org.mizar.sdk;

import android.app.Activity;
import android.graphics.Color;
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
import androidx.annotation.Nullable;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import java.lang.ref.WeakReference;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.WeakHashMap;

/** Non-modal top disclosure shown at the same time as Android's own permission dialog. */
final class MizarPermissionPurposeBanner {
  private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
  private static final Map<Activity, Map<Integer, BannerRecord>> ACTIVE = new WeakHashMap<>();

  private MizarPermissionPurposeBanner() {}

  static void show(Activity activity, int requestCode, String purpose) {
    if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
    if (Looper.myLooper() != Looper.getMainLooper()) {
      MAIN_HANDLER.post(() -> show(activity, requestCode, purpose));
      return;
    }

    Window window = activity.getWindow();
    View decor = window != null ? window.getDecorView() : null;
    if (!(decor instanceof ViewGroup)) return;
    ViewGroup parent = (ViewGroup) decor;
    BannerRecord previous = removeRecord(activity, requestCode);
    if (previous != null) removeView(previous);

    LinearLayout banner = new LinearLayout(activity);
    banner.setOrientation(LinearLayout.VERTICAL);
    banner.setGravity(Gravity.CENTER_VERTICAL);
    banner.setClickable(false);
    banner.setFocusable(false);
    banner.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
    banner.setElevation(dp(activity, 18));
    banner.setPadding(dp(activity, 16), dp(activity, 10), dp(activity, 16), dp(activity, 12));
    banner.setBackground(background(0xFFFFF4DD, 0xFFE9A637));

    TextView title = new TextView(activity);
    title.setText("权限用途说明");
    title.setTextColor(0xFF4A3213);
    title.setTextSize(14f);
    title.setTypeface(Typeface.DEFAULT_BOLD);
    banner.addView(
        title,
        new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

    TextView body = new TextView(activity);
    body.setText(purpose);
    body.setTextColor(0xFF5E4A2B);
    body.setTextSize(13f);
    body.setLineSpacing(0f, 1.1f);
    LinearLayout.LayoutParams bodyParams =
        new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    bodyParams.topMargin = dp(activity, 3);
    banner.addView(body, bodyParams);

    FrameLayout.LayoutParams params =
        new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.TOP);
    parent.addView(banner, params);
    ViewCompat.setOnApplyWindowInsetsListener(
        banner,
        (view, insets) -> {
          Insets safe =
              insets.getInsets(
                  WindowInsetsCompat.Type.statusBars()
                      | WindowInsetsCompat.Type.displayCutout());
          view.setPadding(
              dp(activity, 16),
              safe.top + dp(activity, 10),
              dp(activity, 16),
              dp(activity, 12));
          return insets;
        });
    ViewCompat.requestApplyInsets(banner);

    BannerRecord record = new BannerRecord(parent, banner, title, body);
    synchronized (ACTIVE) {
      Map<Integer, BannerRecord> records = ACTIVE.get(activity);
      if (records == null) {
        records = new LinkedHashMap<>();
        ACTIVE.put(activity, records);
      }
      records.put(requestCode, record);
    }
  }

  static void complete(@Nullable Activity activity, int requestCode, String status) {
    if (activity == null) return;
    if (Looper.myLooper() != Looper.getMainLooper()) {
      MAIN_HANDLER.post(() -> complete(activity, requestCode, status));
      return;
    }
    BannerRecord record = removeRecord(activity, requestCode);
    if (record == null) return;
    LinearLayout view = record.view();
    TextView title = record.title();
    TextView body = record.body();
    if (view == null || title == null || body == null) return;

    long delay;
    if (MizarPermissionState.AUTHORIZED.equals(status)) {
      title.setText("权限已允许");
      body.setText("你可以继续使用当前功能");
      view.setBackground(background(0xFFEAF8EF, 0xFF55A96A));
      title.setTextColor(0xFF245B31);
      body.setTextColor(0xFF376A42);
      delay = 900L;
    } else if (MizarPermissionState.LIMITED.equals(status)) {
      title.setText("权限已部分允许");
      body.setText("已允许访问你选择的照片和视频");
      view.setBackground(background(0xFFEAF8EF, 0xFF55A96A));
      title.setTextColor(0xFF245B31);
      body.setTextColor(0xFF376A42);
      delay = 1400L;
    } else if (MizarPermissionState.PERMANENTLY_DENIED.equals(status)) {
      title.setText("权限未开启");
      body.setText("该权限已被长期拒绝，本次功能不会继续；可前往系统设置手动开启");
      view.setBackground(background(0xFFFFECEA, 0xFFD9584E));
      title.setTextColor(0xFF7D251F);
      body.setTextColor(0xFF7D3A34);
      delay = 2600L;
    } else {
      title.setText("权限已拒绝");
      body.setText("本次功能不会继续，你可以稍后再次使用并选择允许");
      view.setBackground(background(0xFFFFECEA, 0xFFD9584E));
      title.setTextColor(0xFF7D251F);
      body.setTextColor(0xFF7D3A34);
      delay = 2200L;
    }
    MAIN_HANDLER.postDelayed(() -> removeView(record), delay);
  }

  static void releaseForActivity(@Nullable Activity activity) {
    if (activity == null) return;
    Map<Integer, BannerRecord> records;
    synchronized (ACTIVE) {
      records = ACTIVE.remove(activity);
    }
    if (records == null) return;
    for (BannerRecord record : records.values()) removeView(record);
  }

  @Nullable
  private static BannerRecord removeRecord(Activity activity, int requestCode) {
    synchronized (ACTIVE) {
      Map<Integer, BannerRecord> records = ACTIVE.get(activity);
      if (records == null) return null;
      BannerRecord record = records.remove(requestCode);
      if (records.isEmpty()) ACTIVE.remove(activity);
      return record;
    }
  }

  private static void removeView(BannerRecord record) {
    ViewGroup parent = record.parent();
    View view = record.view();
    if (parent != null && view != null && view.getParent() == parent) {
      try {
        parent.removeView(view);
      } catch (Throwable ignored) {
      }
    }
  }

  private static GradientDrawable background(int fill, int stroke) {
    GradientDrawable drawable = new GradientDrawable();
    drawable.setColor(fill);
    drawable.setStroke(1, stroke);
    drawable.setCornerRadius(0f);
    return drawable;
  }

  private static int dp(Activity activity, int value) {
    return Math.round(value * activity.getResources().getDisplayMetrics().density);
  }

  private static final class BannerRecord {
    private final WeakReference<ViewGroup> parentRef;
    private final WeakReference<LinearLayout> viewRef;
    private final WeakReference<TextView> titleRef;
    private final WeakReference<TextView> bodyRef;

    BannerRecord(ViewGroup parent, LinearLayout view, TextView title, TextView body) {
      parentRef = new WeakReference<>(parent);
      viewRef = new WeakReference<>(view);
      titleRef = new WeakReference<>(title);
      bodyRef = new WeakReference<>(body);
    }

    @Nullable ViewGroup parent() { return parentRef.get(); }

    @Nullable LinearLayout view() { return viewRef.get(); }

    @Nullable TextView title() { return titleRef.get(); }

    @Nullable TextView body() { return bodyRef.get(); }
  }
}

