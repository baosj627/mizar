package org.mizar.playground;

import android.app.ActivityManager;
import android.app.UiModeManager;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.View;
import android.view.ViewTreeObserver;

/** 照片已解码时才做局部静态毛玻璃。无窗口截图、无二次下载/解码；按钮本身仍绘制前景及 ripple。 */
final class MizarPhotoMaterial {
    interface Source { Bitmap current(RectF destination); }

    private final View photo;
    private final Source source;
    private final View[] buttons;
    private final Chip[] chips;
    private final RectF imageRect = new RectF(), dest = new RectF();
    private final Rect crop = new Rect();
    private final Paint resample = new Paint(Paint.FILTER_BITMAP_FLAG);
    private final int[] location = new int[2];
    private int[] pixels, scratch;
    private Bitmap tile;
    private Canvas tileCanvas;
    private boolean queued, disposed, disabled, policyRead, enhanced;
    private final Runnable render = this::update;
    private final View.OnLayoutChangeListener layout = (v,l,t,r,b,ol,ot,or_,ob) -> refresh();
    private final ViewTreeObserver.OnWindowFocusChangeListener focus = this::windowFocus;
    private ViewTreeObserver observer;
    private final View.OnAttachStateChangeListener attachment = new View.OnAttachStateChangeListener() {
        @Override public void onViewAttachedToWindow(View v) { observeFocus(); }
        @Override public void onViewDetachedFromWindow(View v) { stopObservingFocus(); }
    };

    MizarPhotoMaterial(View photo, Source source, View... buttons) {
        this.photo = photo; this.source = source; this.buttons = buttons;
        chips = new Chip[buttons.length];
        for (int i = 0; i < buttons.length; i++) {
            chips[i] = new Chip();
            buttons[i].setBackgroundTintList(null);
            buttons[i].setBackground(new RippleDrawable(ColorStateList.valueOf(0x55ffffff), chips[i], null));
            buttons[i].addOnLayoutChangeListener(layout);
        }
        photo.addOnLayoutChangeListener(layout);
        photo.addOnAttachStateChangeListener(attachment);
        if (photo.isAttachedToWindow()) observeFocus();
    }

    private void observeFocus() {
        observer = photo.getViewTreeObserver();
        observer.addOnWindowFocusChangeListener(focus);
        if (photo.hasWindowFocus()) windowFocus(true);
    }
    private void stopObservingFocus() {
        if (observer != null && observer.isAlive()) observer.removeOnWindowFocusChangeListener(focus);
        observer = null; windowFocus(false);
    }
    private void windowFocus(boolean focused) {
        if (!focused) { policyRead = false; enhanced = false; clear(); return; }
        if (disposed || disabled || policyRead) return;
        // Query OS/contrast/memory once per foreground interval, never during a gesture or layout.
        policyRead = true; enhanced = eligible(photo);
        if (enhanced) refresh();
    }

    void refresh() {
        if (!enhanced || queued || disposed || disabled || !photo.isAttachedToWindow()) return;
        queued = true;
        photo.post(render);
    }
    void clear() {
        if (queued) photo.removeCallbacks(render);
        queued = false;
        for (Chip chip : chips) chip.clearSample();
    }
    void dispose() {
        disposed = true; stopObservingFocus();
        photo.removeOnLayoutChangeListener(layout);
        photo.removeOnAttachStateChangeListener(attachment);
        for (View button : buttons) button.removeOnLayoutChangeListener(layout);
    }

    static boolean eligible(View view) {
        // 老机/低配、美化受限或未知设置：不做捕获，不占按钮之外的合成层。
        if (Build.VERSION.SDK_INT < 31 || !view.isHardwareAccelerated()) return false;
        try {
            Context c = view.getContext();
            ActivityManager am = c.getSystemService(ActivityManager.class);
            PowerManager pm = c.getSystemService(PowerManager.class);
            if (am == null || pm == null || am.isLowRamDevice() || am.getMemoryClass() < 192 || pm.isPowerSaveMode()) return false;
            if (Settings.Secure.getInt(c.getContentResolver(), "high_text_contrast_enabled", 0) != 0) return false;
            if (Build.VERSION.SDK_INT >= 34) {
                UiModeManager ui = c.getSystemService(UiModeManager.class);
                if (ui == null || ui.getContrast() > 0f) return false;
            }
            ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(info);
            return !info.lowMemory && info.totalMem >= 3500L * 1024 * 1024;
        } catch (RuntimeException unavailable) { return false; }
    }

    private void update() {
        queued = false;
        if (disposed || !enhanced || !photo.isShown()) { clear(); return; }
        try { sampleButtons(); }
        catch (RuntimeException | OutOfMemoryError unsupportedBitmap) {
            // Decorative only: allocations, vendor bitmap or color space errors must never interrupt preview.
            disabled = true; clear();
        }
    }

    private void sampleButtons() {
        Bitmap bitmap = source.current(imageRect);
        if (bitmap == null || bitmap.isRecycled() || bitmap.getConfig() == Bitmap.Config.HARDWARE || imageRect.isEmpty()) { clear(); return; }
        photo.getLocationInWindow(location);
        float offsetX = location[0], offsetY = location[1];
        for (int i = 0; i < buttons.length; i++) {
            View button = buttons[i]; Chip chip = chips[i];
            if (!button.isShown() || button.getWidth() == 0 || button.getHeight() == 0) { chip.clearSample(); continue; }
            button.getLocationInWindow(location);
            float x = location[0] - offsetX, y = location[1] - offsetY;
            float l = Math.max(x, imageRect.left), t = Math.max(y, imageRect.top);
            float r = Math.min(x + button.getWidth(), imageRect.right), b = Math.min(y + button.getHeight(), imageRect.bottom);
            if (r <= l || b <= t) { chip.clearSample(); continue; } // 黑边不分配纹理
            int w = bitmap.getWidth(), h = bitmap.getHeight();
            crop.set(Math.max(0, (int)Math.floor((l - imageRect.left) * w / imageRect.width())),
                Math.max(0, (int)Math.floor((t - imageRect.top) * h / imageRect.height())),
                Math.min(w, (int)Math.ceil((r - imageRect.left) * w / imageRect.width())),
                Math.min(h, (int)Math.ceil((b - imageRect.top) * h / imageRect.height())));
            if (crop.isEmpty()) { chip.clearSample(); continue; }
            int side = MizarPhotoBlur.SIDE;
            dest.set((l-x)*side/button.getWidth(), (t-y)*side/button.getHeight(),
                (r-x)*side/button.getWidth(), (b-y)*side/button.getHeight());
            if (tile == null) {
                tile = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888); tileCanvas = new Canvas(tile);
                pixels = new int[MizarPhotoBlur.PIXELS]; scratch = new int[MizarPhotoBlur.PIXELS];
            }
            tileCanvas.drawColor(Color.BLACK); tileCanvas.drawBitmap(bitmap, crop, dest, resample);
            tile.getPixels(pixels, 0, side, 0, 0, side, side);
            MizarPhotoBlur.apply(pixels, scratch);
            chip.setSample(pixels);
        }
    }

    private static final class Chip extends Drawable {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        private final Matrix scale = new Matrix();
        private Bitmap sample;
        private BitmapShader shader;
        private boolean active;
        private int alpha = 255;
        void setSample(int[] pixels) {
            int s = MizarPhotoBlur.SIDE;
            if (sample == null) {
                sample = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
                shader = new BitmapShader(sample, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
            }
            sample.setPixels(pixels, 0, s, 0, 0, s, s);
            active = true; invalidateSelf();
        }
        void clearSample() { if (active) { active = false; invalidateSelf(); } }
        @Override public void draw(Canvas c) {
            Rect b = getBounds(); float radius = Math.min(b.width(), b.height()) * .5f;
            if (active) {
                scale.setScale(b.width() / (float)MizarPhotoBlur.SIDE, b.height() / (float)MizarPhotoBlur.SIDE);
                scale.postTranslate(b.left, b.top); shader.setLocalMatrix(scale);
                paint.setColor(Color.WHITE); paint.setAlpha(alpha); paint.setShader(shader);
                c.drawRoundRect(b.left,b.top,b.right,b.bottom,radius,radius,paint); paint.setShader(null);
            }
            // 深色照片和无照片的黑边上都保留烟灰轮廓，拖动暂停采样时不退回黑底。
            paint.setColor(active ? 0xbf3a404a : 0xdd353a43);
            paint.setAlpha(paint.getAlpha() * alpha / 255);
            c.drawRoundRect(b.left,b.top,b.right,b.bottom,radius,radius,paint);
        }
        @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
        @Override public void setAlpha(int a) { alpha = a; invalidateSelf(); }
        @Override public void setColorFilter(ColorFilter f) { paint.setColorFilter(f); invalidateSelf(); }
    }
}
