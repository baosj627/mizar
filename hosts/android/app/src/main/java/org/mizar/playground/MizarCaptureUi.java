package org.mizar.playground;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.TextView;
import androidx.camera.view.PreviewView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

/** Presentation only. Session, camera resource lifetime and result validation stay in their existing owners. */
final class MizarCaptureUi extends FrameLayout {
    static final int BACKGROUND = Color.rgb(9, 11, 16), CORAL = Color.rgb(255, 101, 92);
    private final float density;
    private final boolean scan, video;
    private final int maxDuration;
    private final PreviewView preview;
    private final FrameLayout top, bottom;
    private final TextView title, timer, hint, detail;
    private final BackView back;
    private final FlipCameraView flip;
    private final ShutterView shutter;
    private final ScanFrameView scanFrame;
    private final ScanActionView albumAction, torchAction;
    private final TextView albumLabel, torchLabel;
    private boolean torchAvailable, torchOn, scanBusy, torchBusy;
    private Insets safe = Insets.NONE;
    private boolean recording;
    private boolean flipAvailable, flipReady, captureBusy, frontCamera;

    MizarCaptureUi(Context context, PreviewView preview, boolean scan, boolean video, int maxDuration, boolean allowAlbum,
            OnClickListener cancel, OnClickListener capture, OnClickListener chooseAlbum, OnClickListener toggleTorch, OnClickListener flipCamera) {
        super(context); density = getResources().getDisplayMetrics().density;
        this.preview = preview; this.scan = scan; this.video = video; this.maxDuration = maxDuration;
        setBackgroundColor(BACKGROUND);
        addView(preview, new FrameLayout.LayoutParams(-1, -1));
        scanFrame = scan ? new ScanFrameView(context, density) : null;
        if (scanFrame != null) addView(scanFrame, new FrameLayout.LayoutParams(-1, -1));
        top = new FrameLayout(context); top.setBackgroundColor(BACKGROUND); addView(top);
        bottom = new FrameLayout(context); bottom.setBackgroundColor(BACKGROUND); addView(bottom);
        back = new BackView(context, density); back.setContentDescription("返回");
        back.setOnClickListener(cancel); top.addView(back);
        flip = scan ? null : new FlipCameraView(context, density);
        if (flip != null) {
            flip.setEnabled(false); flip.setContentDescription("翻转摄像头");
            flip.setOnClickListener(flipCamera); top.addView(flip);
        }
        title = label(scan ? "扫一扫" : video ? "拍视频" : "拍照", 17, Color.WHITE);
        title.setTypeface(Typeface.DEFAULT, Typeface.NORMAL); top.addView(title);
        timer = label("", 13, Color.WHITE); timer.setVisibility(INVISIBLE); top.addView(timer);
        hint = label(scan ? "将二维码 / 条码放入框内" : "相机启动中…", 14, Color.WHITE); bottom.addView(hint);
        detail = label(scan ? "对准即可自动识别" : video ? "最长 " + maxDuration + " 秒" : "", 12, Color.rgb(158, 161, 170)); bottom.addView(detail);
        shutter = scan ? null : new ShutterView(context, density, video);
        if (shutter != null) {
            shutter.setEnabled(false); shutter.setContentDescription(video ? "开始录制" : "拍照");
            shutter.setOnClickListener(capture); bottom.addView(shutter);
        }
        albumAction = scan && allowAlbum ? new ScanActionView(context, density, false) : null;
        albumLabel = albumAction != null ? label("相册", 12, Color.WHITE) : null;
        if (albumAction != null) {
            albumAction.setContentDescription("从相册选择图片识别"); albumAction.setOnClickListener(chooseAlbum);
            albumAction.setEnabled(false); bottom.addView(albumAction); bottom.addView(albumLabel);
        }
        torchAction = scan ? new ScanActionView(context, density, true) : null;
        torchLabel = torchAction != null ? label("手电筒", 12, Color.WHITE) : null;
        if (torchAction != null) {
            torchAction.setContentDescription("手电筒不可用"); torchAction.setOnClickListener(toggleTorch);
            torchAction.setEnabled(false); bottom.addView(torchAction); bottom.addView(torchLabel);
        }
        ViewCompat.setOnApplyWindowInsetsListener(this, (view, insets) -> {
            safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            requestLayout(); return insets;
        });
        ViewCompat.requestApplyInsets(this);
    }
    private TextView label(String text, int size, int color) {
        TextView view = new TextView(getContext()); view.setText(text); view.setTextSize(size);
        view.setTextColor(color); view.setGravity(Gravity.CENTER); view.setIncludeFontPadding(false);
        view.setSingleLine(true); return view;
    }
    void cameraReady() {
        captureBusy = false; refreshFlip();
        if (shutter != null) { shutter.setEnabled(true); hint.setText(video ? "轻触开始录制" : "轻触拍照"); }
        if (albumAction != null) albumAction.setEnabled(true);
    }
    void flipCapability(boolean available, boolean front, boolean ready) {
        flipAvailable = available; frontCamera = front; flipReady = ready; refreshFlip();
    }
    void switchingCamera() {
        captureBusy = true; flipReady = false; refreshFlip();
        if (shutter != null) shutter.setEnabled(false);
        hint.setText("正在切换摄像头…");
    }
    private void refreshFlip() {
        if (flip == null) return;
        flip.setEnabled(flipAvailable && flipReady && !captureBusy && !recording);
        flip.setContentDescription(!flipAvailable ? "此设备没有可切换的摄像头"
                : frontCamera ? "切换到后置摄像头" : "切换到前置摄像头");
        flip.invalidate();
    }
    void scanBusy(boolean busy, String message) {
        scanBusy = busy; hint.setText(message != null ? message : "将二维码 / 条码放入框内");
        if (albumAction != null) albumAction.setEnabled(!busy);
        refreshTorch();
    }
    void torchCapability(boolean available) { torchAvailable = available; refreshTorch(); }
    void torchPending(boolean pending) { torchBusy = pending; refreshTorch(); }
    void torchState(boolean enabled) { torchOn = enabled; refreshTorch(); }
    private void refreshTorch() {
        if (torchAction == null) return;
        torchAction.active = torchOn; torchAction.setEnabled(torchAvailable && !scanBusy && !torchBusy); torchAction.invalidate();
        String label = !torchAvailable ? "手电筒" : torchOn ? "轻触关闭" : "轻触照亮";
        torchAction.setContentDescription(!torchAvailable ? "此设备没有可用闪光灯" : label);
        torchLabel.setText(label); torchLabel.setTextColor(torchOn ? CORAL : Color.WHITE);
        torchLabel.setAlpha(torchAvailable ? 1f : .4f);
    }
    void preparing() {
        captureBusy = true; refreshFlip();
        if (shutter != null) shutter.setEnabled(false);
        hint.setText(video ? "正在启动录制…" : "处理中…");
    }
    void recordingStarted() {
        recording = true; refreshFlip(); shutter.recording = true; shutter.setEnabled(true); shutter.invalidate();
        shutter.setContentDescription("停止录制"); hint.setText("轻触结束录制");
        updateRecordingTime(0); timer.setVisibility(VISIBLE);
    }
    void updateRecordingTime(long durationNanos) {
        if (!recording) return;
        SpannableString value = new SpannableString("●  " + CaptureUiLayout.recordingTime(durationNanos));
        value.setSpan(new ForegroundColorSpan(CORAL), 0, 1, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        timer.setText(value);
    }
    void processing() {
        recording = false; captureBusy = true; refreshFlip();
        if (shutter != null) { shutter.setEnabled(false); shutter.setContentDescription("处理中"); }
        hint.setText("处理中…");
    }
    @Override protected void onAttachedToWindow() { super.onAttachedToWindow(); ViewCompat.requestApplyInsets(this); }
    private int px(int dp) { return Math.round(dp * density); }
    private void position(View view, int left, int top, int width, int height) {
        view.measure(MeasureSpec.makeMeasureSpec(Math.max(0, width), MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(Math.max(0, height), MeasureSpec.EXACTLY));
        view.layout(left, top, left + width, top + height);
    }
    @Override protected void onLayout(boolean changed, int left, int topValue, int right, int bottomValue) {
        int width = Math.max(1, right - left - safe.left - safe.right);
        int height = Math.max(1, bottomValue - topValue - safe.top - safe.bottom);
        CaptureUiLayout.Plan plan = CaptureUiLayout.calculate(Math.max(1, Math.round(width / density)), Math.max(1, Math.round(height / density)), scan, video);
        int header = px(plan.header), footer = px(plan.footer), rail = px(plan.rail);
        int previewWidth = width - rail, previewHeight = Math.max(0, height - header - footer);
        position(preview, safe.left, safe.top + header, previewWidth, previewHeight);
        if (scanFrame != null) {
            scanFrame.frame = px(plan.frame);
            position(scanFrame, safe.left, safe.top + header, previewWidth, previewHeight); scanFrame.invalidate();
        }
        position(this.top, safe.left, safe.top, width, header);
        position(back, px(10), Math.max(0, (Math.min(header, px(56)) - px(44)) / 2), px(44), px(44));
        if (flip != null) position(flip, width - px(54), Math.max(0, (Math.min(header, px(56)) - px(44)) / 2), px(44), px(44));
        position(title, px(62), px(video ? 10 : 14), Math.max(0, width - px(124)), px(26));
        position(timer, px(62), px(42), Math.max(0, width - px(124)), px(20));
        if (plan.sideRail) {
            position(this.bottom, safe.left + previewWidth, safe.top + header, rail, previewHeight);
            int controlTop = Math.max(px(36), (previewHeight - px(76)) / 2);
            position(hint, 0, Math.max(0, controlTop - px(34)), rail, px(24));
            position(shutter, (rail - px(76)) / 2, controlTop, px(76), px(76));
            position(detail, 0, controlTop + px(90), rail, px(22));
        } else {
            position(this.bottom, safe.left, safe.top + height - footer, width, footer);
            if (scan) {
                boolean tiny = footer < px(128), compact = footer < px(164);
                int labelsTop = px(compact ? 6 : 14), iconsTop = px(tiny ? 34 : compact ? 64 : 78);
                position(hint, px(12), labelsTop, Math.max(0, width - px(24)), px(24));
                detail.setVisibility(tiny ? INVISIBLE : VISIBLE);
                position(detail, px(12), labelsTop + px(30), Math.max(0, width - px(24)), px(18));
                int torchCenter = albumAction != null ? width / 2 + px(62) : width / 2;
                if (albumAction != null) {
                    int center = width / 2 - px(62);
                    position(albumAction, center - px(26), iconsTop, px(52), px(48));
                    position(albumLabel, center - px(44), iconsTop + px(52), px(88), px(18));
                }
                position(torchAction, torchCenter - px(26), iconsTop, px(52), px(48));
                position(torchLabel, torchCenter - px(44), iconsTop + px(52), px(88), px(18));
            } else {
                boolean compact = footer < px(140);
                int controlTop = compact ? px(24) : px(48);
                int controlSize = Math.min(px(76), Math.max(px(44), footer - controlTop - px(video ? 24 : 8)));
                position(hint, px(12), compact ? 0 : px(13), Math.max(0, width - px(24)), px(24));
                position(shutter, (width - controlSize) / 2, controlTop, controlSize, controlSize);
                position(detail, px(12), controlTop + controlSize + px(compact ? 4 : 12), Math.max(0, width - px(24)), px(compact ? 18 : 22));
            }
        }
    }
    private static final class ScanActionView extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG); private final float density; private final boolean torch;
        boolean active;
        ScanActionView(Context context, float density, boolean torch) { super(context); this.density = density; this.torch = torch; setClickable(true); setFocusable(true); }
        @Override public CharSequence getAccessibilityClassName() { return android.widget.Button.class.getName(); }
        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas); paint.setColor(active ? CORAL : Color.WHITE); paint.setAlpha(isEnabled() ? 255 : 100);
            paint.setStyle(Paint.Style.STROKE); paint.setStrokeWidth(1.8f * density); paint.setStrokeCap(Paint.Cap.ROUND); paint.setStrokeJoin(Paint.Join.ROUND);
            canvas.save(); canvas.translate(getWidth() / 2f, getHeight() / 2f);
            if (torch) {
                // A real flashlight outline: lamp head, grip and switch, not a lightning bolt.
                Path body = new Path(); body.moveTo(-7 * density, -13 * density); body.lineTo(7 * density, -13 * density);
                body.lineTo(7 * density, -8 * density); body.lineTo(4 * density, -3 * density); body.lineTo(4 * density, 12 * density);
                body.quadTo(4 * density, 14 * density, 2 * density, 14 * density); body.lineTo(-2 * density, 14 * density);
                body.quadTo(-4 * density, 14 * density, -4 * density, 12 * density); body.lineTo(-4 * density, -3 * density);
                body.lineTo(-7 * density, -8 * density); body.close(); canvas.drawPath(body, paint);
                canvas.drawLine(-7 * density, -8 * density, 7 * density, -8 * density, paint);
                canvas.drawLine(-1 * density, 2 * density, 1 * density, 2 * density, paint);
                if (active) {
                    canvas.drawLine(-7 * density, -17 * density, -9 * density, -21 * density, paint);
                    canvas.drawLine(0, -18 * density, 0, -23 * density, paint);
                    canvas.drawLine(7 * density, -17 * density, 9 * density, -21 * density, paint);
                }
            } else {
                canvas.drawRoundRect(new RectF(-14 * density, -11 * density, 14 * density, 11 * density), 3 * density, 3 * density, paint);
                canvas.drawCircle(7 * density, -5 * density, 2 * density, paint);
                Path hills = new Path(); hills.moveTo(-12 * density, 8 * density); hills.lineTo(-4 * density, -1 * density);
                hills.lineTo(2 * density, 5 * density); hills.lineTo(6 * density, 1 * density); hills.lineTo(12 * density, 8 * density); canvas.drawPath(hills, paint);
            }
            canvas.restore();
        }
    }
    private static final class FlipCameraView extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG); private final float density;
        FlipCameraView(Context context, float density) { super(context); this.density = density; setClickable(true); setFocusable(true); }
        @Override public CharSequence getAccessibilityClassName() { return android.widget.Button.class.getName(); }
        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas); paint.setColor(Color.WHITE); paint.setAlpha(isEnabled() ? 255 : 90);
            paint.setStyle(Paint.Style.STROKE); paint.setStrokeWidth(1.8f);
            paint.setStrokeCap(Paint.Cap.ROUND); paint.setStrokeJoin(Paint.Join.ROUND);
            canvas.save(); canvas.translate(getWidth() / 2f, getHeight() / 2f); canvas.scale(density, density);
            Path body = new Path(); body.moveTo(-12, -8); body.lineTo(-6, -8); body.lineTo(-3, -12);
            body.lineTo(3, -12); body.lineTo(6, -8); body.lineTo(12, -8);
            body.quadTo(14, -8, 14, -6); body.lineTo(14, 9); body.quadTo(14, 11, 12, 11);
            body.lineTo(-12, 11); body.quadTo(-14, 11, -14, 9); body.lineTo(-14, -6); body.quadTo(-14, -8, -12, -8);
            canvas.drawPath(body, paint);
            // Two curved arrows inside the camera, not a stretched raster icon.
            canvas.drawArc(new RectF(-6, -5, 6, 7), 205, 130, false, paint);
            canvas.drawArc(new RectF(-6, -5, 6, 7), 25, 130, false, paint);
            Path arrows = new Path(); arrows.moveTo(2, -4); arrows.lineTo(5.5f, -1.5f); arrows.lineTo(6, -5.5f);
            arrows.moveTo(-2, 6); arrows.lineTo(-5.5f, 3.5f); arrows.lineTo(-6, 7.5f);
            canvas.drawPath(arrows, paint); canvas.restore();
        }
    }
    private static final class BackView extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG); private final float density;
        BackView(Context context, float density) { super(context); this.density = density; setClickable(true); setFocusable(true); }
        @Override public CharSequence getAccessibilityClassName() { return android.widget.Button.class.getName(); }
        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas); paint.setColor(Color.WHITE); paint.setStrokeWidth(2 * density);
            paint.setStyle(Paint.Style.STROKE); paint.setStrokeCap(Paint.Cap.ROUND); paint.setStrokeJoin(Paint.Join.ROUND);
            float x = getWidth() / 2f, y = getHeight() / 2f;
            Path path = new Path(); path.moveTo(x + 3 * density, y - 8 * density); path.lineTo(x - 5 * density, y); path.lineTo(x + 3 * density, y + 8 * density);
            canvas.drawPath(path, paint);
        }
    }
    private static final class ShutterView extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG); private final float density; private final boolean video;
        boolean recording;
        ShutterView(Context context, float density, boolean video) { super(context); this.density = density; this.video = video; setClickable(true); setFocusable(true); }
        @Override public CharSequence getAccessibilityClassName() { return android.widget.Button.class.getName(); }
        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas); float radius = Math.min(getWidth(), getHeight()) / 2f - 2 * density;
            float x = getWidth() / 2f, y = getHeight() / 2f;
            paint.setColor(Color.WHITE); paint.setAlpha(isEnabled() ? 255 : 145); paint.setStyle(Paint.Style.STROKE); paint.setStrokeWidth(2.5f * density);
            canvas.drawCircle(x, y, radius, paint); paint.setStyle(Paint.Style.FILL); paint.setColor(video ? CORAL : Color.WHITE); paint.setAlpha(isEnabled() ? 255 : 145);
            if (recording) {
                float half = Math.min(12 * density, radius * .42f);
                canvas.drawRoundRect(new RectF(x - half, y - half, x + half, y + half), 3 * density, 3 * density, paint);
            } else canvas.drawCircle(x, y, radius - 5.5f * density, paint);
        }
    }
    private static final class ScanFrameView extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG); private final float density; int frame;
        ScanFrameView(Context context, float density) { super(context); this.density = density; setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO); }
        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas); float left = (getWidth() - frame) / 2f, top = (getHeight() - frame) / 2f, right = left + frame, bottom = top + frame;
            paint.setStyle(Paint.Style.FILL); paint.setColor(Color.argb(112, 9, 11, 16));
            canvas.drawRect(0, 0, getWidth(), top, paint); canvas.drawRect(0, bottom, getWidth(), getHeight(), paint);
            canvas.drawRect(0, top, left, bottom, paint); canvas.drawRect(right, top, getWidth(), bottom, paint);
            paint.setColor(CORAL); paint.setStyle(Paint.Style.STROKE); paint.setStrokeWidth(2.5f * density); paint.setStrokeCap(Paint.Cap.ROUND); paint.setStrokeJoin(Paint.Join.ROUND);
            float length = Math.min(24 * density, frame / 4f), curve = Math.min(6 * density, length / 2);
            for (int corner = 0; corner < 4; corner++) {
                canvas.save(); canvas.translate((corner == 1 || corner == 2) ? right : left, corner >= 2 ? bottom : top); canvas.rotate(corner * 90);
                Path path = new Path(); path.moveTo(0, length); path.lineTo(0, curve); path.quadTo(0, 0, curve, 0); path.lineTo(length, 0); canvas.drawPath(path, paint); canvas.restore();
            }
        }
    }
}
