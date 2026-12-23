package org.mizar.playground;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.Choreographer;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.widget.EditText;
import android.widget.FrameLayout;
import com.lynx.tasm.behavior.ui.view.AndroidView;
import java.util.ArrayList;

/** 独立 Debug 硬件绘制实验，不注册 Lynx Behavior，不接入业务路由。 */
public final class RouteSurfaceAuditActivity extends Activity {
    AuditRoot root;
    PaintGateView gate;
    AnimatedView animated;
    StaticView stable;
    EditText input;
    RouteSurfaceCandidateScene candidate;
    RouteIntersectionAuditScene intersection;
    void mountCandidate() { candidate = new RouteSurfaceCandidateScene(this); setContentView(candidate.root); }
    void mountIntersection(String bundleFile) throws Exception {
        intersection = new RouteIntersectionAuditScene(this, bundleFile); setContentView(intersection.root);
    }
    @Override protected void onDestroy() {
        if (candidate != null) candidate.stop();
        if (intersection != null) intersection.stop();
        super.onDestroy();
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        root = new AuditRoot(this);
        root.setFocusableInTouchMode(true);
        root.setBackgroundColor(Color.WHITE);
        gate = new PaintGateView(this);
        gate.setBackgroundColor(Color.rgb(245, 245, 245));
        FrameLayout content = new FrameLayout(this);
        animated = new AnimatedView(this);
        stable = new StaticView(this);
        stable.audit = true;
        // Lynx 卡片也有真实 background；visibility aggregated 会改变 drawable 可见性。
        stable.setBackgroundColor(Color.WHITE);
        input = new EditText(this);
        input.setSingleLine(true);
        input.setFocusable(false);
        input.setHint("仅供绘制实验，不输入账号");
        content.addView(animated, place(220, 120, 20, 20));
        content.addView(stable, place(220, 100, 20, 160));
        content.addView(input, place(320, 70, 20, 290));
        gate.addView(content, new ViewGroup.LayoutParams(-1, -1));
        root.addView(gate, new FrameLayout.LayoutParams(-1, -1));
        root.sibling = new StaticView(this);
        root.addView(root.sibling, place(70, 70, 270, 20));
        setContentView(root);
        root.requestFocus();
    }

    private static FrameLayout.LayoutParams place(int width, int height, int left, int top) {
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(width, height);
        params.leftMargin = left; params.topMargin = top;
        return params;
    }

    void hide(boolean gated) { gate.gateEnabled = gated; gate.setPaintActive(false); }
    void show() { gate.setPaintActive(true); }

    static final class PaintGateView extends AndroidView {
        boolean gateEnabled;
        boolean paintActive = true;
        boolean safetyHooks = true;
        boolean clearDisplayListOnHide = true;
        long blockedDraws, blockedDispatches, blockedInvalidations, propagatedInvalidations;
        long draws, dispatches;
        boolean supportsGate() { return gateEnabled && Build.VERSION.SDK_INT >= 26; }
        boolean blocked() { return supportsGate() && !paintActive; }
        PaintGateView(Context context) { super(context); setWillNotDraw(false); }

        void setPaintActive(boolean active) {
            paintActive = active;
            if (safetyHooks) {
                if (!active) {
                    setDescendantFocusability(FOCUS_BLOCK_DESCENDANTS);
                    clearFocus();
                } else setDescendantFocusability(FOCUS_AFTER_DESCENDANTS);
                setImportantForAccessibility(active ? IMPORTANT_FOR_ACCESSIBILITY_AUTO
                    : IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            }
            setAlpha(active ? 1f : 0f);
            // 强制重录根：隐藏时为空，恢复时仅脏子节点应重新录制。
            if (active || clearDisplayListOnHide) invalidate();
        }

        @Override public void draw(Canvas canvas) {
            if (blocked()) { blockedDraws++; return; }
            draws++; super.draw(canvas);
        }
        @Override protected void dispatchDraw(Canvas canvas) {
            if (blocked()) { blockedDispatches++; return; }
            dispatches++; super.dispatchDraw(canvas);
        }
        // 实验假设：截断隐藏后代的 invalidation，防止根走 SDK 隐藏的
        // dispatchGetDisplayList 分支。必须经真实硬件 Instrumentation 证明，
        // 不能把本 override 或 mock draw 视为已可用于生产的结论。
        @SuppressLint("MissingSuperCall")
        @Override public void onDescendantInvalidated(View child, View target) {
            if (blocked()) { blockedInvalidations++; return; }
            propagatedInvalidations++; super.onDescendantInvalidated(child, target);
        }
        @SuppressWarnings("deprecation")
        @Override public ViewParent invalidateChildInParent(int[] location, Rect dirty) {
            if (blocked()) { blockedInvalidations++; return null; }
            return super.invalidateChildInParent(location, dirty);
        }
        @Override public boolean dispatchTouchEvent(MotionEvent event) {
            return paintActive && super.dispatchTouchEvent(event);
        }
        @Override protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
            super.onLayout(changed, left, top, right, bottom);
            // 此 fixture 无 Lynx logical tree，由本层负责子 View 的实际布局。
            for (int i = 0; i < getChildCount(); i++) getChildAt(i).layout(0, 0, right - left, bottom - top);
        }
        @Override protected void onMeasure(int width, int height) {
            super.onMeasure(width, height);
            for (int i = 0; i < getChildCount(); i++) getChildAt(i).measure(
                MeasureSpec.makeMeasureSpec(getMeasuredWidth(), MeasureSpec.EXACTLY),
                MeasureSpec.makeMeasureSpec(getMeasuredHeight(), MeasureSpec.EXACTLY));
        }
    }

    final class AuditRoot extends FrameLayout implements Choreographer.FrameCallback {
        boolean running, parentPulse, stress;
        long frames, draws;
        StaticView sibling;
        AuditRoot(Context context) { super(context); setWillNotDraw(false); }
        @Override protected void onAttachedToWindow() {
            super.onAttachedToWindow(); running = true; Choreographer.getInstance().postFrameCallback(this);
        }
        @Override protected void onDetachedFromWindow() {
            running = false; Choreographer.getInstance().removeFrameCallback(this); super.onDetachedFromWindow();
        }
        @Override protected void onDraw(Canvas canvas) { draws++; super.onDraw(canvas); }
        @Override public void doFrame(long time) {
            if (!running) return;
            frames++;
            if (sibling != null) sibling.invalidate();
            if (parentPulse) invalidate();
            if (stress && frames % 6 == 0) {
                gate.invalidate();
                gate.requestLayout();
                gate.setPadding((int) ((frames / 6) % 2), 0, 0, 0);
                gate.setBackgroundColor(frames % 12 == 0 ? Color.LTGRAY : Color.WHITE);
                animated.payloadVersion++;
                animated.replaceDrawable();
            }
            if (stress && frames % 11 == 0) {
                // 无背景且 willNotDraw=true 才真正进入 SKIP_DRAW 分支。
                // 只有切 willNotDraw 而保留 background 不能证明该分支。
                boolean skipDraw = (frames / 11) % 2 == 0;
                if (skipDraw) { gate.setBackground(null); gate.setWillNotDraw(true); }
                else { gate.setWillNotDraw(false); gate.setBackgroundColor(Color.WHITE); }
                gate.invalidate();
            }
            Choreographer.getInstance().postFrameCallback(this);
        }
    }

    static class StaticView extends View {
        long draws, attaches, detaches;
        boolean hardware;
        boolean audit;
        String phase = "setup";
        final ArrayList<String> events = new ArrayList<>();
        final Paint paint = new Paint();
        StaticView(Context context) { super(context); setWillNotDraw(false); }
        @Override protected void onDraw(Canvas canvas) {
            note("draw visibility=" + getVisibility() + " alpha=" + getAlpha());
            hardware |= canvas.isHardwareAccelerated(); draws++;
            paint.setColor(Color.rgb(50, 100, 190)); canvas.drawRect(0, 0, getWidth(), getHeight(), paint);
        }
        @Override protected void onAttachedToWindow() { super.onAttachedToWindow(); attaches++; }
        @Override protected void onDetachedFromWindow() { detaches++; super.onDetachedFromWindow(); }
        void note(String event) { if (audit && events != null && events.size() < 90) events.add(phase + ":" + event); }
        @Override public void invalidateDrawable(Drawable value) { note("invalidateDrawable"); super.invalidateDrawable(value); }
        @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
            note("size=" + width + "x" + height + " from=" + oldWidth + "x" + oldHeight);
            super.onSizeChanged(width, height, oldWidth, oldHeight);
        }
        @Override protected void onVisibilityChanged(View view, int visibility) {
            note("ancestorVisibility=" + visibility); super.onVisibilityChanged(view, visibility);
        }
        @Override public void onVisibilityAggregated(boolean visible) {
            note("aggregated=" + visible); super.onVisibilityAggregated(visible);
        }
    }

    static final class AnimatedView extends StaticView {
        DrawScheduledDrawable drawable = new DrawScheduledDrawable(this);
        long animationDraws, animationCallbacks;
        int payloadVersion, drawnPayloadVersion;
        AnimatedView(Context context) { super(context); drawable.setCallback(this); }
        void replaceDrawable() {
            drawable.unscheduleSelf(drawable); drawable.setCallback(null);
            drawable = new DrawScheduledDrawable(this); drawable.setCallback(this);
            drawable.invalidateSelf();
        }
        @Override protected boolean verifyDrawable(Drawable value) { return value == drawable || super.verifyDrawable(value); }
        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas); drawnPayloadVersion = payloadVersion;
            drawable.setBounds(0, 0, getWidth(), getHeight()); drawable.draw(canvas);
        }
        @Override protected void onDetachedFromWindow() {
            drawable.setCallback(null); super.onDetachedFromWindow();
        }
    }

    /** 与实装 Fresco AnimatedDrawable2 一样：仅 draw 排下一次，回调只 invalidate。 */
    static final class DrawScheduledDrawable extends Drawable implements Runnable {
        long draws, scheduled, callbacks;
        final AnimatedView owner;
        final Paint paint = new Paint();
        DrawScheduledDrawable(AnimatedView owner) { this.owner = owner; }
        @Override public void draw(Canvas canvas) {
            draws++; owner.animationDraws++; paint.setColor(draws % 2 == 0 ? Color.RED : Color.GREEN);
            canvas.drawRect(getBounds(), paint); scheduled++;
            scheduleSelf(this, SystemClock.uptimeMillis() + 16);
        }
        @Override public void run() { callbacks++; owner.animationCallbacks++; unscheduleSelf(this); invalidateSelf(); }
        @Override public void setAlpha(int alpha) { paint.setAlpha(alpha); }
        @Override public void setColorFilter(ColorFilter filter) { paint.setColorFilter(filter); }
        @Override public int getOpacity() { return PixelFormat.OPAQUE; }
    }
}
