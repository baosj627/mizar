package org.mizar.playground;

import android.content.Context;
import com.lynx.tasm.behavior.Behavior;
import com.lynx.tasm.behavior.LynxContext;
import com.lynx.tasm.behavior.LynxProp;
import com.lynx.tasm.behavior.ui.LynxBaseUI;
import com.lynx.tasm.behavior.ui.LynxUI;
import com.lynx.tasm.behavior.ui.UIShadowProxy;
import com.lynx.tasm.behavior.ui.view.AndroidView;
import com.lynx.tasm.behavior.ui.view.UIView;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/** 仅显式普通路由使用的新容器，不替换 SDK view 或 list 行为。 */
final class MizarRouteSurfaceUI extends UIView {
    private static final Set<String> ORDINARY_TAGS = new HashSet<>(Arrays.asList(
        "mizar-route-view", "view", "lynx-view", "text", "raw-text", "image", "list", "list-item", "list-container",
        "component", "scroll-view", "x-scroll-view", "x-text", "x-view"));

    MizarRouteSurfaceUI(LynxContext context) {
        super(context);
        routeView().setLogicalTreeSafety(this::ordinaryTree);
    }
    private MizarRouteSurfaceView routeView() { return (MizarRouteSurfaceView) getView(); }
    @Override protected AndroidView onCreateView(Context context) { return new MizarRouteSurfaceView(context); }
    @LynxProp(name = "retain-hidden-paint", defaultBoolean = false)
    public void setRetainHiddenPaint(boolean value) { routeView().setRetainHiddenPaint(value); }
    @Override @LynxProp(name = "opacity", defaultFloat = 1.0f)
    public void setAlpha(float alpha) {
        routeView().rememberRetainedCssAlpha(alpha);
        // 仍由SDK处理keyframe/transition与可见帧alpha，不直接抢写动画属性。
        super.setAlpha(alpha);
    }
    @Override public boolean isUserInteractionEnabled() { return getVisibility() && super.isUserInteractionEnabled(); }
    private boolean ordinaryTree() {
        if (getParent() instanceof UIShadowProxy) return false;
        ArrayDeque<LynxBaseUI> pending = new ArrayDeque<>(); pending.add(this);
        int visited = 0;
        while (!pending.isEmpty()) {
            if (++visited > MizarRoutePaintBudget.MAX_NODES) return false;
            LynxBaseUI ui = pending.removeFirst();
            if (!ORDINARY_TAGS.contains(ui.getTagName())) return false;
            if (!MizarRoutePaintBudget.mayEnqueue(visited, pending.size(), ui.getChildren().size())) return false;
            pending.addAll(ui.getChildren());
        }
        return true;
    }
    @Override public void destroy() { routeView().dispose(); super.destroy(); }
    static Behavior behavior() {
        return new Behavior("mizar-route-view", false) {
            @Override public LynxUI createUI(LynxContext context) { return new MizarRouteSurfaceUI(context); }
        };
    }
}
