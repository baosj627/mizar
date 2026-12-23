package org.mizar.playground;

import android.content.Context;
import android.graphics.Color;
import android.graphics.Rect;
import android.view.Choreographer;
import android.view.ViewGroup;
import android.widget.FrameLayout;

/** 测真实生产候选类；只有布局由 fixture 模拟 Lynx UIGroup，绘制门禁不复制。 */
final class RouteSurfaceCandidateScene {
    final PulseRoot root;
    final CandidateView gate;
    final FrameLayout content;
    final RouteSurfaceAuditActivity.AnimatedView animated;
    final RouteSurfaceAuditActivity.StaticView stable;
    final MizarRouteSurfaceUI sdkUI;
    final MizarRouteSurfaceView sdkView;
    boolean hammerRoot;
    boolean logicalSafe = true;

    RouteSurfaceCandidateScene(Context context) {
        root = new PulseRoot(context); root.setFocusableInTouchMode(true);
        gate = new CandidateView(context); gate.setBackgroundColor(Color.WHITE);
        gate.setRetainHiddenPaint(true); gate.setLogicalTreeSafety(() -> logicalSafe);
        content = new FrameLayout(context);
        animated = new RouteSurfaceAuditActivity.AnimatedView(context);
        stable = new RouteSurfaceAuditActivity.StaticView(context);
        stable.setBackgroundColor(Color.LTGRAY);
        FrameLayout.LayoutParams animatedParams = new FrameLayout.LayoutParams(240, 120);
        animatedParams.leftMargin = 20; animatedParams.topMargin = 20;
        content.addView(animated, animatedParams);
        FrameLayout.LayoutParams stableParams = new FrameLayout.LayoutParams(240, 120);
        stableParams.leftMargin = 20; stableParams.topMargin = 180;
        content.addView(stable, stableParams);
        gate.addView(content, new ViewGroup.LayoutParams(-1, -1));
        root.addView(gate, new FrameLayout.LayoutParams(-1, -1));
        root.sibling = new RouteSurfaceAuditActivity.StaticView(context);
        FrameLayout.LayoutParams siblingParams = new FrameLayout.LayoutParams(50, 50);
        siblingParams.leftMargin = 290; root.addView(root.sibling, siblingParams);
        // 用实际SDK UIView与生成的PropsSetter测试CSS属性链，不复制SDK的alpha比较逻辑。
        com.lynx.tasm.behavior.LynxContext lynxContext = new com.lynx.tasm.behavior.LynxContext(context, context.getResources().getDisplayMetrics()) {
            @Override public void handleException(Exception error) { throw new IllegalStateException("SDK setter fixture failed", error); }
            @Override public void handleException(Exception error, org.json.JSONObject info) { handleException(error); }
            @Override public void handleException(Exception error, int code) { handleException(error); }
            @Override public void handleException(Exception error, int code, org.json.JSONObject info) { handleException(error); }
        };
        // 独立UIView没有模板owner/JS runtime；初始化SDK的空弱引用，保留其真实setter/动画实现。
        lynxContext.setLynxUIOwner(null); lynxContext.setJSProxy(null);
        sdkUI = new MizarRouteSurfaceUI(lynxContext);
        sdkUI.setSign(70001, "mizar-route-view"); sdkUI.setRetainHiddenPaint(true);
        sdkView = (MizarRouteSurfaceView) sdkUI.getView();
        FrameLayout.LayoutParams sdkParams = new FrameLayout.LayoutParams(40, 40);
        sdkParams.leftMargin = 350; sdkParams.topMargin = 30;
        root.addView(sdkView, sdkParams);
        root.requestFocus();
    }
    void stop() { root.running = false; gate.dispose(); sdkUI.destroy(); }

    static final class LateChildren extends FrameLayout {
        LateChildren(Context context) { super(context); }
        void addWithoutLayout(android.view.View child) {
            addViewInLayout(child, -1, new FrameLayout.LayoutParams(40, 40), true);
        }
    }

    static final class CandidateView extends MizarRouteSurfaceView {
        CandidateView(Context context) { super(context); setWillNotDraw(false); }
        @Override protected void onMeasure(int width, int height) {
            super.onMeasure(width, height);
            for (int i = 0; i < getChildCount(); i++) getChildAt(i).measure(
                MeasureSpec.makeMeasureSpec(getMeasuredWidth(), MeasureSpec.EXACTLY),
                MeasureSpec.makeMeasureSpec(getMeasuredHeight(), MeasureSpec.EXACTLY));
        }
        @Override protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
            super.onLayout(changed, left, top, right, bottom);
            for (int i = 0; i < getChildCount(); i++) getChildAt(i).layout(0, 0, right - left, bottom - top);
        }
    }
    final class PulseRoot extends FrameLayout implements Choreographer.FrameCallback {
        boolean running;
        long frames;
        RouteSurfaceAuditActivity.StaticView sibling;
        PulseRoot(Context context) { super(context); setBackgroundColor(Color.WHITE); }
        @Override protected void onAttachedToWindow() {
            super.onAttachedToWindow(); running = true; Choreographer.getInstance().postFrameCallback(this);
        }
        @Override protected void onDetachedFromWindow() {
            running = false; Choreographer.getInstance().removeFrameCallback(this); super.onDetachedFromWindow();
        }
        @Override public void doFrame(long time) {
            if (!running) return;
            frames++; invalidate(); if (sibling != null) sibling.invalidate();
            if (hammerRoot) {
                // 覆盖 Lynx afterPropsUpdated 的根 invalidate 及其它 public 重载。
                gate.invalidate(); gate.invalidate(new Rect(0, 0, 50, 50)); gate.invalidate(0, 0, 60, 60);
                if (frames % 6 == 0) { animated.payloadVersion++; animated.replaceDrawable(); }
            }
            Choreographer.getInstance().postFrameCallback(this);
        }
    }
}
