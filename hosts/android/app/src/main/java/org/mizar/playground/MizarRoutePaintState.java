package org.mizar.playground;

/** 纯状态机：CSS 请求始终保留；安全条件撤回后，本次隐藏周期不重新启用缓存。 */
final class MizarRoutePaintState {
    static final int VISIBLE = 0, INVISIBLE = 4, GONE = 8;
    private int visibility = VISIBLE;
    private float alpha = 1f;
    private boolean retained, fallback;

    void visibility(int value, boolean eligible) {
        boolean wasHidden = visibility != VISIBLE;
        visibility = value;
        if (value == VISIBLE) { retained = false; fallback = false; return; }
        if (!wasHidden) fallback = false;
        if (value != INVISIBLE || !eligible) fallback = true;
        retained = value == INVISIBLE && eligible && !fallback;
    }
    void alpha(float value) { alpha = value; }
    void fallback() { if (visibility != VISIBLE) { retained = false; fallback = true; } }
    boolean retained() { return retained; }
    boolean hidden() { return visibility != VISIBLE; }
    int requestedVisibility() { return visibility; }
    int actualVisibility() { return retained ? VISIBLE : visibility; }
    float actualAlpha() { return retained ? 0f : alpha; }
}
