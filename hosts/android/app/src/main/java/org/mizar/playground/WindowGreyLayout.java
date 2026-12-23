package org.mizar.playground;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.Paint;
import android.widget.FrameLayout;
import java.util.IdentityHashMap;
import java.util.HashSet;
import java.util.Set;

/** Public Canvas compositing, never screenshots or private filters. */
public final class WindowGreyLayout extends FrameLayout {
    private final Paint grey = new Paint();
    private final IdentityHashMap<Object, Set<String>> owners = new IdentityHashMap<>();
    public WindowGreyLayout(Context context) {
        super(context);
        ColorMatrix matrix = new ColorMatrix(); matrix.setSaturation(0);
        grey.setColorFilter(new ColorMatrixColorFilter(matrix));
    }
    public boolean enabled() { return !owners.isEmpty() && getWidth() > 0 && getHeight() > 0 && (long)getWidth() * getHeight() <= 16_000_000L; }
    public void setOwner(Object runtime, String owner, boolean enabled) {
        if (enabled) {
            if (getWidth() <= 0 || getHeight() <= 0 || (long)getWidth() * getHeight() > 16_000_000L) throw new IllegalArgumentException("Host framebuffer exceeds grayscale budget");
            Set<String> ids = owners.get(runtime);
            if (ids == null) { ids = new HashSet<>(); owners.put(runtime, ids); }
            if (ids.size() >= 64 && !ids.contains(owner)) throw new IllegalArgumentException("Too many grayscale leases");
            ids.add(owner);
        } else {
            Set<String> ids = owners.get(runtime);
            if (ids != null) { ids.remove(owner); if (ids.isEmpty()) owners.remove(runtime); }
        }
        invalidate();
    }
    public void releaseRuntime(Object runtime) { owners.remove(runtime); invalidate(); }
    @Override protected void dispatchDraw(Canvas canvas) {
        if (!enabled()) { super.dispatchDraw(canvas); return; }
        int saved = canvas.saveLayer(0, 0, getWidth(), getHeight(), grey);
        try { super.dispatchDraw(canvas); } finally { canvas.restoreToCount(saved); }
    }
    @Override protected void onDetachedFromWindow() { owners.clear(); super.onDetachedFromWindow(); }
}
