package org.mizar.playground;

import android.annotation.SuppressLint;
import android.app.ActivityManager;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Rect;
import android.os.Build;
import android.view.MotionEvent;
import android.view.SurfaceView;
import android.view.TextureView;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.accessibility.AccessibilityManager;
import android.webkit.WebView;
import android.widget.EditText;
import com.lynx.tasm.behavior.ui.view.AndroidView;
import java.util.ArrayDeque;
import java.util.function.BooleanSupplier;

/** Android 普通路由的可撤回绘制保留。没有截图、位图缓存或额外 hardware layer。 */
class MizarRouteSurfaceView extends AndroidView {
    private final MizarRoutePaintState paintState = new MizarRoutePaintState();
    private final AccessibilityManager accessibility;
    private final boolean platformEligible;
    private final AccessibilityManager.AccessibilityStateChangeListener accessibilityListener = enabled -> reconsiderSafety();
    private final AccessibilityManager.TouchExplorationStateChangeListener explorationListener = enabled -> reconsiderSafety();
    private BooleanSupplier logicalTreeSafe;
    private boolean allowed, disposed, listening;
    private boolean presentationSync;
    private boolean isolated;
    private int originalImportance, originalDescendantFocus;

    MizarRouteSurfaceView(Context context) {
        super(context);
        accessibility = (AccessibilityManager) context.getSystemService(Context.ACCESSIBILITY_SERVICE);
        platformEligible = supported(context);
    }
    static boolean supported(Context context) {
        if (Build.VERSION.SDK_INT < 26) return false;
        ActivityManager manager = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
        return manager != null && !manager.isLowRamDevice();
    }
    void setLogicalTreeSafety(BooleanSupplier check) { logicalTreeSafe = check; reconsiderSafety(); }
    void setRetainHiddenPaint(boolean value) {
        allowed = value;
        // 不把首次已隐藏且从未绘制的页面升级成缓存页。
        if (!value) fallBack();
    }
    boolean isPaintRetained() { return paintState.retained(); }
    int requestedVisibility() { return paintState.requestedVisibility(); }
    void rememberRetainedCssAlpha(float alpha) {
        // SDK在物理alpha已为0时可能省略View.setAlpha(0)，仍须保存CSS的新目标。
        if (paintState.retained()) paintState.alpha(alpha);
    }

    private boolean eligible() {
        if (!platformEligible || !allowed || disposed || !isAttachedToWindow() || !isHardwareAccelerated()
            || getWidth() <= 0 || getHeight() <= 0 || hasFocus() || accessibility == null
            || accessibility.isEnabled() || accessibility.isTouchExplorationEnabled()) return false;
        try { if (logicalTreeSafe == null || !logicalTreeSafe.getAsBoolean()) return false; }
        catch (RuntimeException staleTree) { return false; }
        return nativeTreeSafe(this);
    }
    private static boolean nativeTreeSafe(View root) {
        ArrayDeque<View> pending = new ArrayDeque<>(); pending.add(root);
        int visited = 0;
        while (!pending.isEmpty()) {
            if (++visited > MizarRoutePaintBudget.MAX_NODES) return false;
            View view = pending.removeFirst();
            if (unsafe(view)) return false;
            if (view instanceof ViewGroup) {
                ViewGroup group = (ViewGroup) view;
                int children = group.getChildCount();
                if (!MizarRoutePaintBudget.mayEnqueue(visited, pending.size(), children)) return false;
                for (int index = 0; index < children; index++) pending.addLast(group.getChildAt(index));
            }
        }
        return true;
    }
    private static boolean unsafe(View view) {
        return view instanceof SurfaceView || view instanceof TextureView || view instanceof WebView || view instanceof EditText;
    }
    private void reconsiderSafety() {
        if (paintState != null && paintState.retained() && !eligible()) fallBack();
    }
    private void fallBack() {
        if (paintState == null || !paintState.hidden()) return;
        paintState.fallback(); applyPresentation();
    }

    @Override public void setVisibility(int value) {
        if (paintState == null || presentationSync) { super.setVisibility(value); return; }
        boolean wasRetained = paintState.retained();
        paintState.visibility(value, value == INVISIBLE && eligible());
        applyPresentation();
        if (wasRetained && value == VISIBLE) super.invalidate();
    }
    @Override public void setAlpha(float value) {
        if (paintState == null || presentationSync) { super.setAlpha(value); return; }
        paintState.alpha(value); super.setAlpha(paintState.actualAlpha());
    }
    private void applyPresentation() {
        presentationSync = true;
        try {
            if (paintState.retained() && !isolated) {
                originalImportance = getImportantForAccessibility();
                originalDescendantFocus = getDescendantFocusability();
                isolated = true;
                super.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
                super.setDescendantFocusability(FOCUS_BLOCK_DESCENDANTS);
            } else if (!paintState.retained() && isolated) {
                isolated = false;
                super.setImportantForAccessibility(originalImportance);
                super.setDescendantFocusability(originalDescendantFocus);
            }
            // SDK LynxUI 的 mSetVisibleByCSS 仍然使用原 CSS 值；只改变安全候选的物理绘制。
            super.setVisibility(paintState.actualVisibility());
            super.setAlpha(paintState.actualAlpha());
        } finally { presentationSync = false; }
    }
    @Override public void setImportantForAccessibility(int value) {
        if (isolated && !presentationSync) { originalImportance = value; super.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS); }
        else super.setImportantForAccessibility(value);
    }
    @Override public void setDescendantFocusability(int value) {
        if (isolated && !presentationSync) { originalDescendantFocus = value; super.setDescendantFocusability(FOCUS_BLOCK_DESCENDANTS); }
        else super.setDescendantFocusability(value);
    }

    // 不能把隐藏根重录为空：HWUI 会因此释放旧子 RenderNode 的显示列表。
    // 延迟 root.invalidate（含 Lynx afterPropsUpdated）；子 View 的 dirty 状态不清除。
    private boolean deferPaint() { return paintState != null && paintState.retained(); }
    private boolean deferInvalidation() {
        if (!deferPaint()) return false;
        // 深层 native/自定义 UI 可在不 requestLayout 的情况下加入，不能只查直接 child。
        // 仅迟到脏回执时有界复查；不是每帧轮询。fallback 先清 retained，避免可见性回调递归。
        if (!eligible()) { fallBack(); return false; }
        return true;
    }
    @Override public void invalidate() { if (!deferInvalidation()) super.invalidate(); }
    @Override public void invalidate(Rect dirty) { if (!deferInvalidation()) super.invalidate(dirty); }
    @Override public void invalidate(int left, int top, int right, int bottom) { if (!deferInvalidation()) super.invalidate(left, top, right, bottom); }
    @SuppressLint("MissingSuperCall")
    @Override public void onDescendantInvalidated(View child, View target) {
        if (deferInvalidation()) return;
        super.onDescendantInvalidated(child, target);
    }
    @SuppressWarnings("deprecation")
    @Override public ViewParent invalidateChildInParent(int[] location, Rect dirty) {
        return deferInvalidation() ? null : super.invalidateChildInParent(location, dirty);
    }
    @Override public void draw(Canvas canvas) { if (!deferPaint()) super.draw(canvas); }
    @Override protected void dispatchDraw(Canvas canvas) { if (!deferPaint()) super.dispatchDraw(canvas); }
    @Override public boolean dispatchTouchEvent(MotionEvent event) {
        return paintState.requestedVisibility() == VISIBLE && super.dispatchTouchEvent(event);
    }
    @Override public boolean requestFocus(int direction, Rect previouslyFocusedRect) {
        if (paintState != null && paintState.hidden()) return false;
        return super.requestFocus(direction, previouslyFocusedRect);
    }
    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        if (width != oldWidth || height != oldHeight) fallBack();
        super.onSizeChanged(width, height, oldWidth, oldHeight);
    }
    @Override protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
        if (deferPaint()) {
            if (changed) fallBack();
            else reconsiderSafety();
        }
        super.onLayout(changed, left, top, right, bottom);
    }
    @Override public void onViewAdded(View child) {
        super.onViewAdded(child);
        if (deferPaint() && !nativeTreeSafe(child)) fallBack();
    }
    @Override protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        if (accessibility != null && !disposed && !listening) {
            accessibility.addAccessibilityStateChangeListener(accessibilityListener);
            accessibility.addTouchExplorationStateChangeListener(explorationListener);
            listening = true;
        }
    }
    @Override protected void onDetachedFromWindow() {
        stopListening(); fallBack(); super.onDetachedFromWindow();
    }
    private void stopListening() {
        if (accessibility != null && listening) {
            accessibility.removeAccessibilityStateChangeListener(accessibilityListener);
            accessibility.removeTouchExplorationStateChangeListener(explorationListener);
            listening = false;
        }
    }
    void dispose() { disposed = true; stopListening(); fallBack(); logicalTreeSafe = null; }
}
