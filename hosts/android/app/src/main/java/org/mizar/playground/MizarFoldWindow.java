package org.mizar.playground;

import android.app.Activity;
import android.graphics.Rect;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Build;
import android.util.Log;
import android.view.Display;
import android.view.View;
import android.view.WindowInsets;
import androidx.core.content.ContextCompat;
import androidx.core.util.Consumer;
import androidx.window.java.layout.WindowInfoTrackerCallbackAdapter;
import androidx.window.layout.DisplayFeature;
import androidx.window.layout.FoldingFeature;
import androidx.window.layout.WindowInfoTracker;
import androidx.window.layout.WindowLayoutInfo;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 只读取当前 Activity 窗口的折叠特征；不以厂商、宽高比或历史开合状态推断内屏。 */
final class MizarFoldWindow {
    private WindowInfoTrackerCallbackAdapter tracker;
    private Consumer<WindowLayoutInfo> listener;
    private WindowLayoutInfo latest;
    private long generation;
    private Activity owner;
    private SensorManager sensors;
    private SensorEventListener hinge;
    private boolean closed;

    void start(Activity activity, Runnable changed) {
        if (owner != null) return;
        owner = activity;
        final long token = ++generation;
        try {
            tracker = new WindowInfoTrackerCallbackAdapter(WindowInfoTracker.getOrCreate(activity));
            listener = info -> {
                if (token != generation) return;
                latest = info; // 空特征同样覆盖旧回执：外屏、普通手机和未横跨折痕的窗口不可猜为展开。
                changed.run();
            };
            tracker.addWindowLayoutInfoListener(activity, ContextCompat.getMainExecutor(activity), listener);
        } catch (RuntimeException | LinkageError error) {
            Log.w("MizarHost", "系统无法提供当前窗口的折叠状态。");
        }
        // 外屏通常没有跨窗口的 FoldingFeature。仅消费前台真实单铰链传感器的闭合读数，
        // 不按 ROM 状态编号、厂商或当前窗口尺寸判断。普通设备不注册，开合中不逐帧通知。
        if (Build.VERSION.SDK_INT < 30) return;
        try {
            sensors = activity.getSystemService(SensorManager.class);
            List<Sensor> available = sensors == null ? null : sensors.getSensorList(Sensor.TYPE_HINGE_ANGLE);
            if (available == null || available.size() != 1) return;
            hinge = new SensorEventListener() {
                public void onAccuracyChanged(Sensor sensor, int accuracy) {}
                public void onSensorChanged(SensorEvent event) {
                    if (token != generation || event.values.length == 0) return;
                    boolean next = closedAngle(event.values[0]);
                    if (closed != next) { closed = next; changed.run(); }
                }
            };
            if (!sensors.registerListener(hinge, available.get(0), SensorManager.SENSOR_DELAY_NORMAL)) hinge = null;
        } catch (RuntimeException unavailable) {
            Log.w("MizarHost", "当前窗口无法读取合盖传感器。");
        }
    }

    void stop() {
        ++generation;
        if (sensors != null && hinge != null) sensors.unregisterListener(hinge);
        sensors = null; hinge = null; closed = false; owner = null;
        WindowInfoTrackerCallbackAdapter previous = tracker;
        Consumer<WindowLayoutInfo> callback = listener;
        tracker = null; listener = null; latest = null;
        if (previous != null && callback != null) {
            try { previous.removeWindowLayoutInfoListener(callback); }
            catch (RuntimeException | LinkageError unavailable) { Log.w("MizarHost", "折叠状态监听已失效。"); }
        }
    }

    void append(Map<String, Object> result, View view, WindowInsets insets, double density) {
        if (insets == null || (latest == null && !closed)) return;
        List<DisplayFeature> features = latest == null ? java.util.Collections.emptyList() : latest.getDisplayFeatures();
        // 普通屏也会收到空布局回执，无折叠特征时不必沿视图树换算坐标。
        if (features.isEmpty() && !closed) return;
        int[] origin = new int[2];
        view.getLocationInWindow(origin);
        Rect viewport = new Rect(origin[0], origin[1], origin[0] + view.getWidth(), origin[1] + view.getHeight());
        View decor = view.getRootView();
        String posture = null;
        List<Map<String, Object>> occlusions = new ArrayList<>();
        for (DisplayFeature feature : features) {
            if (!(feature instanceof FoldingFeature)) continue;
            FoldingFeature fold = (FoldingFeature) feature;
            Rect bounds = fold.getBounds();
            // 内外屏/旋转时，系统可能先发新折痕、后布局新窗口。两者不是同一尺寸时不混用。
            if (!matchesWindow(bounds.width(), bounds.height(), decor.getWidth(), decor.getHeight())) continue;
            // 大多数连续内屏是一条零宽或零高折痕，不能用 Rect.intersect 判断是否跨过它。
            if (!crossesViewport(bounds.left, bounds.top, bounds.right, bounds.bottom,
                    viewport.left, viewport.top, viewport.right, viewport.bottom)) continue;
            if (fold.getState() == FoldingFeature.State.HALF_OPENED) posture = "partiallyOpen";
            else if (posture == null && fold.getState() == FoldingFeature.State.FLAT) posture = "fullyOpen";
            if (fold.getOcclusionType() == FoldingFeature.OcclusionType.FULL) addOcclusion(occlusions, bounds, viewport, density);
        }
        // 设备级读数仅属于其当前默认内置屏的整窗；投屏、画中画及分屏不能借此充当外屏。
        if (posture == null && closed && owner != null && Build.VERSION.SDK_INT >= 30 && view.getDisplay() != null
                && view.getDisplay().getDisplayId() == Display.DEFAULT_DISPLAY
                && !owner.isInMultiWindowMode() && !owner.isInPictureInPictureMode()) posture = "closed";
        if (posture == null) return;
        result.put("foldPosture", posture);
        if (Build.VERSION.SDK_INT >= 28 && insets.getDisplayCutout() != null)
            for (Rect hole : insets.getDisplayCutout().getBoundingRects()) addOcclusion(occlusions, hole, viewport, density);
        result.put("safeAreaOcclusions", occlusions);
    }

    // 仅留极小的机械零位公差；半开、翻转到 360°、NaN 与传感器异常值均不是合盖。
    static boolean closedAngle(float degrees) { return degrees >= 0f && degrees <= 1f; }

    static boolean crossesViewport(int left, int top, int right, int bottom, int x0, int y0, int x1, int y1) {
        // 折痕在窗口边缘或窗口外时，普通分屏窗口不能冒充展开内屏。
        return (right > left || bottom > top) && right > x0 && left < x1 && bottom > y0 && top < y1;
    }

    static boolean matchesWindow(int width, int height, int windowWidth, int windowHeight) {
        // 与 Jetpack 的有效折痕定义一致：只横跨当前窗口的一条轴。
        return windowWidth > 0 && windowHeight > 0 && width >= 0 && height >= 0
                && (width == windowWidth && height < windowHeight || height == windowHeight && width < windowWidth);
    }

    private static void addOcclusion(List<Map<String, Object>> list, Rect bounds, Rect viewport, double density) {
        Rect clipped = new Rect(bounds);
        if (!clipped.intersect(viewport)) return;
        Map<String, Object> rect = new LinkedHashMap<>();
        rect.put("left", (clipped.left - viewport.left) / density);
        rect.put("top", (clipped.top - viewport.top) / density);
        rect.put("right", (clipped.right - viewport.left) / density);
        rect.put("bottom", (clipped.bottom - viewport.top) / density);
        list.add(rect);
    }
}
