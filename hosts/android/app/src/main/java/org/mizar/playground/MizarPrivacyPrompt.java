package org.mizar.playground;

import android.app.Activity;
import android.app.Dialog;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.method.LinkMovementMethod;
import android.text.style.ClickableSpan;
import android.text.TextPaint;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** 首次启动原生门禁：不创建 WebView/Lynx，不加载图片或业务包，不把浏览协议当作同意。 */
final class MizarPrivacyPrompt {
    private final Activity activity;
    private MizarPrivacyDecision decision;
    private Dialog dialog;
    private boolean disposed, presented;
    private float maxWidth;
    private Runnable ready;
    MizarPrivacyPrompt(Activity activity) { this.activity = activity; }
    void begin(Runnable ready) {
        if (disposed || decision != null) return;
        this.ready = ready;
        try {
            MizarPrivacyConfig config = MizarPrivacyConfig.read(activity);
            decision = new MizarPrivacyDecision(config.enabled, config.version, MizarPrivacyConfig.store(activity));
            if (decision.phase() == MizarPrivacyDecision.Phase.ALLOWED) { release(); return; }
            if (decision.phase() != MizarPrivacyDecision.Phase.PENDING) { failure(); return; }
            show(config);
        } catch (Exception invalid) { failure(); }
    }
    private boolean current() { return !disposed && !activity.isFinishing() && !activity.isDestroyed(); }
    private int dp(float value) { return Math.round(value * activity.getResources().getDisplayMetrics().density); }
    private GradientDrawable background(int color, float radius) {
        GradientDrawable shape = new GradientDrawable(); shape.setColor(color); shape.setCornerRadius(dp(radius)); return shape;
    }
    private TextView text(String value, float size, int color) {
        TextView view = new TextView(activity); view.setText(value); view.setTextSize(size); view.setTextColor(color);
        view.setIncludeFontPadding(false); return view;
    }
    private void show(MizarPrivacyConfig config) {
        if (!current()) return;
        Dialog next = new Dialog(activity); dialog = next; next.requestWindowFeature(Window.FEATURE_NO_TITLE);
        MizarPrivacyConfig.Style style = config.style;
        maxWidth = style.maxWidth;
        LinearLayout root = new LinearLayout(activity); root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(24), dp(26), dp(24), dp(22));
        TextView title = text(config.title, style.titleSize, style.title); title.setGravity(Gravity.CENTER);
        title.setTypeface(null, android.graphics.Typeface.BOLD);
        root.addView(title, new LinearLayout.LayoutParams(-1, -2));
        TextView body = text("", style.textSize, style.text); body.setLineSpacing(dp(5), 1);
        body.setMovementMethod(LinkMovementMethod.getInstance()); body.setHighlightColor(Color.TRANSPARENT);
        SpannableStringBuilder content = new SpannableStringBuilder();
        for (MizarPrivacyConfig.Segment segment : config.content) {
            if (segment.link == null) { content.append(segment.text); continue; }
            MizarPrivacyConfig.Agreement agreement = config.agreements.get(segment.link);
            int start = content.length(); content.append(agreement.title);
            content.setSpan(new ClickableSpan() {
                @Override public void updateDrawState(TextPaint paint) { paint.setColor(style.link); paint.setUnderlineText(false); }
                @Override public void onClick(View view) {
                    if (!current() || decision == null || decision.phase() != MizarPrivacyDecision.Phase.PENDING) return;
                    try {
                        // URI 仅来自原生严格校验过的 HTTPS 配置；外部返回仍停留在本弹窗。
                        activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(agreement.url)).addCategory(Intent.CATEGORY_BROWSABLE));
                    } catch (RuntimeException unavailable) {
                        android.widget.Toast.makeText(activity, "暂时无法打开协议，请稍后重试", android.widget.Toast.LENGTH_SHORT).show();
                    }
                }
            }, start, content.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        }
        body.setText(content);
        LinearLayout.LayoutParams bodyLayout = new LinearLayout.LayoutParams(-1, -2); bodyLayout.topMargin = dp(20); bodyLayout.bottomMargin = dp(24);
        root.addView(body, bodyLayout);
        LinearLayout buttons = new LinearLayout(activity); buttons.setGravity(Gravity.CENTER_VERTICAL);
        TextView refuse = text(config.refuseText, style.buttonSize, style.refuseText);
        TextView accept = text(config.acceptText, style.buttonSize, style.acceptText);
        refuse.setGravity(Gravity.CENTER); accept.setGravity(Gravity.CENTER);
        refuse.setBackground(background(style.refuseBackground, 12)); accept.setBackground(background(style.acceptBackground, 12));
        refuse.setPadding(dp(8), dp(12), dp(8), dp(12)); accept.setPadding(dp(8), dp(12), dp(8), dp(12));
        refuse.setMinHeight(dp(48)); accept.setMinHeight(dp(48));
        refuse.setContentDescription(config.refuseText); accept.setContentDescription(config.acceptText);
        refuse.setFocusable(true); accept.setFocusable(true);
        View.AccessibilityDelegate buttonRole = new View.AccessibilityDelegate() {
            @Override public void onInitializeAccessibilityNodeInfo(View host, android.view.accessibility.AccessibilityNodeInfo info) {
                super.onInitializeAccessibilityNodeInfo(host, info); info.setClassName(android.widget.Button.class.getName());
            }
        };
        refuse.setAccessibilityDelegate(buttonRole); accept.setAccessibilityDelegate(buttonRole);
        refuse.setOnClickListener(view -> refuse());
        accept.setOnClickListener(view -> {
            if (!current() || decision == null || dialog != next) return;
            if (!decision.accept()) { failure(); return; }
            release();
        });
        LinearLayout.LayoutParams left = new LinearLayout.LayoutParams(0, -2, 1); left.rightMargin = dp(6);
        LinearLayout.LayoutParams right = new LinearLayout.LayoutParams(0, -2, 1); right.leftMargin = dp(6);
        buttons.addView(refuse, left); buttons.addView(accept, right); root.addView(buttons, new LinearLayout.LayoutParams(-1, -2));
        // 整卡只有一个滚动区：常规屏自然高度，小屏/横屏/大字号下操作按钮仍可滚动触达。
        ScrollView card = new ScrollView(activity) {
            @Override protected void onMeasure(int width, int height) {
                int maximum = Math.max(1, getResources().getDisplayMetrics().heightPixels - dp(64));
                if (View.MeasureSpec.getMode(height) != View.MeasureSpec.UNSPECIFIED)
                    maximum = Math.min(maximum, View.MeasureSpec.getSize(height));
                super.onMeasure(width, View.MeasureSpec.makeMeasureSpec(maximum, View.MeasureSpec.AT_MOST));
            }
        };
        card.setFillViewport(false); card.setBackground(background(style.background, style.radius)); card.setClipToOutline(true);
        card.addView(root, new ScrollView.LayoutParams(-1, -2));
        next.setContentView(card); next.setCancelable(true); next.setCanceledOnTouchOutside(false);
        next.setOnCancelListener(ignored -> refuse());
        next.show();
        presented = true;
        Window window = next.getWindow();
        if (window != null) {
            window.setBackgroundDrawableResource(android.R.color.transparent);
            window.setLayout(Math.min(dp(style.maxWidth), Math.max(dp(200), activity.getResources().getDisplayMetrics().widthPixels - dp(40))), ViewGroup.LayoutParams.WRAP_CONTENT);
            window.setDimAmount(0.55f);
        }
    }
    private void release() {
        if (!current() || decision == null || !decision.claimLaunch()) return;
        dismiss(); Runnable callback = ready; ready = null;
        if (current() && callback != null) callback.run();
    }
    private void failure() {
        dismiss();
        if (!current()) return;
        Dialog next = new android.app.AlertDialog.Builder(activity).setTitle("隐私提示暂不可用")
                .setMessage("隐私配置读取或同意记录保存失败，请退出后重试。")
                .setPositiveButton("退出", (ignored, which) -> refuse()).create();
        dialog = next; next.setCanceledOnTouchOutside(false); next.setOnCancelListener(ignored -> refuse()); next.show();
    }
    void refuse() {
        if (!current()) return;
        if (decision != null) decision.refuse();
        ready = null; dismiss(); activity.finishAndRemoveTask();
    }
    void configurationChanged() {
        if (current() && dialog != null && maxWidth > 0 && dialog.getWindow() != null) {
            dialog.getWindow().setLayout(Math.min(dp(maxWidth), Math.max(dp(200), activity.getResources().getDisplayMetrics().widthPixels - dp(40))), ViewGroup.LayoutParams.WRAP_CONTENT);
            dialog.getWindow().getDecorView().requestLayout();
        }
    }
    boolean wasPresented() { return presented; }
    private void dismiss() { Dialog previous = dialog; dialog = null; if (previous != null) previous.dismiss(); }
    void dispose() { disposed = true; ready = null; if (decision != null) decision.dispose(); dismiss(); }
}
