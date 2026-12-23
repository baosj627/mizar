package org.mizar.playground;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.util.JsonReader;
import android.util.JsonToken;
import android.util.LruCache;
import android.view.View;
import com.lynx.tasm.behavior.Behavior;
import com.lynx.tasm.behavior.LynxContext;
import com.lynx.tasm.behavior.LynxProp;
import com.lynx.tasm.behavior.ui.LynxUI;
import java.io.IOException;
import java.io.StringReader;

/** One decorative display list for a route's placeholder; no active frame callbacks. */
public final class MizarRouteSkeletonUI extends LynxUI<MizarRouteSkeletonUI.SkeletonView> {
    private MizarRouteSkeletonUI(LynxContext context) { super(context); }

    static Behavior behavior() {
        return new Behavior("mizar-route-skeleton", false) {
            @Override public LynxUI createUI(LynxContext context) {
                return new MizarRouteSkeletonUI(context);
            }
        };
    }

    @Override protected SkeletonView createView(Context context) { return new SkeletonView(context); }
    @Override public boolean isUserInteractionEnabled() { return false; }

    @LynxProp(name = "rects")
    public void setRects(String json) { mView.setRects(json); }

    // Only publish complete, read-only batches. A cache hit never retains a View or Context.
    static final class Geometry {
        private static final int STRIDE = 6;
        private static final LruCache<String, Geometry> CACHE = new LruCache<>(8);
        private final float density;
        private final float[] rects;
        private final int end;

        private Geometry(float density, float[] rects, int end) {
            this.density = density;
            this.rects = rects;
            this.end = end;
        }

        static Geometry resolve(String json, float density) {
            if (json == null || json.isEmpty() || json.length() > 8192) return null;
            Geometry cached = CACHE.get(json);
            if (cached != null && cached.density == density) return cached;
            float[] rects = new float[32 * STRIDE];
            int end = decode(json, density, rects);
            if (end == 0) return null;
            Geometry geometry = new Geometry(density, rects, end);
            CACHE.put(json, geometry);
            return geometry;
        }

        // Wire: [x, y, width, height, radius, rgb, ...].
        private static int decode(String json, float density, float[] rects) {
            try (JsonReader reader = new JsonReader(new StringReader(json))) {
                reader.beginArray();
                int i = 0;
                while (reader.hasNext()) {
                    if (i == rects.length) return 0;
                    for (int field = 0; field < STRIDE; field++) {
                        if (reader.peek() != JsonToken.NUMBER) return 0;
                        double value = reader.nextDouble();
                        if (field == 5) {
                            if (value < 0 || value > 0xffffff || value != (int) value) return 0;
                            rects[i + field] = (float) value; // All 24-bit RGB integers fit exactly.
                        } else {
                            if (!(value >= (field < 2 ? -16384 : 0) && value <= 16384)) return 0;
                            rects[i + field] = (float) value * density;
                        }
                    }
                    rects[i + 2] += rects[i];
                    rects[i + 3] += rects[i + 1];
                    i += STRIDE;
                }
                reader.endArray();
                return reader.peek() == JsonToken.END_DOCUMENT ? i : 0;
            } catch (IOException | IllegalStateException | NumberFormatException invalid) {
                return 0;
            }
        }

        void draw(Canvas canvas, Paint paint) {
            for (int i = 0; i < end; i += STRIDE) {
                paint.setColor(0xff000000 | (int) rects[i + 5]);
                float radius = rects[i + 4];
                canvas.drawRoundRect(rects[i], rects[i + 1], rects[i + 2], rects[i + 3], radius, radius, paint);
            }
        }
    }

    static final class SkeletonView extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private Geometry geometry;

        SkeletonView(Context context) {
            super(context);
            setClickable(false);
            setFocusable(false);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }

        void setRects(String json) {
            Geometry next = Geometry.resolve(json, getResources().getDisplayMetrics().density);
            if (geometry == next) return;
            geometry = next;
            invalidate();
        }

        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            if (geometry != null) geometry.draw(canvas, paint);
        }
    }
}
