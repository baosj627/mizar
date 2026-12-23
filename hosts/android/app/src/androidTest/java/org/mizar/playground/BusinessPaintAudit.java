package org.mizar.playground;

import android.app.Activity;
import android.app.Instrumentation;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import com.lynx.tasm.LynxView;
import com.lynx.tasm.behavior.LynxContext;
import java.lang.reflect.Field;
import java.util.ArrayDeque;
import java.util.Collection;
import java.util.IdentityHashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/** AndroidTest-only business wiring audit: bounded counts, no text/URL/account reads or UI actions. */
final class BusinessPaintAudit {
    private static final int MAX_VIEWS = 4096;
    static void run(Instrumentation instrumentation, boolean externalLaunch, String requestedSeconds) {
        Bundle result = new Bundle(); JSONObject report = new JSONObject(); int code = Activity.RESULT_CANCELED;
        try {
            if (!externalLaunch) throw new IllegalArgumentException("Pass externalLaunch=true; shell owns launch and navigation");
            int seconds = requestedSeconds == null ? 40 : Math.max(10, Math.min(60, Integer.parseInt(requestedSeconds)));
            Instrumentation.ActivityMonitor monitor = instrumentation.addMonitor(MainActivity.class.getName(), null, false);
            Bundle ready = new Bundle(); ready.putString("stream", "\nMIZAR_WAIT_EXTERNAL_ACTIVITY: waiting up to 10 seconds for MainActivity\n");
            instrumentation.sendStatus(1, ready);
            Activity activity;
            try { activity = monitor.waitForActivityWithTimeout(10000); }
            finally { instrumentation.removeMonitor(monitor); }
            if (!(activity instanceof MainActivity)) throw new IllegalStateException("MainActivity was not launched by shell within 10 seconds");
            JSONArray samples = new JSONArray(); report.put("samples", samples);
            report.put("scope", "diagnostic counts only; not a performance trace; no business UI actions");
            long started = SystemClock.uptimeMillis();
            for (int index = 0; index < seconds; index++) {
                JSONObject[] snapshot = new JSONObject[1]; Exception[] failure = new Exception[1];
                instrumentation.runOnMainSync(() -> {
                    try { snapshot[0] = snapshot(activity, SystemClock.uptimeMillis() - started); }
                    catch (Exception error) { failure[0] = error; }
                });
                if (failure[0] != null) throw failure[0];
                samples.put(snapshot[0]);
                if (snapshot[0].optBoolean("activityEnded")) break;
                long next = started + (index + 1L) * 1000;
                long remaining = next - SystemClock.uptimeMillis();
                if (remaining > 0) SystemClock.sleep(remaining);
            }
            report.put("completed", true); code = Activity.RESULT_OK;
        } catch (Throwable failure) {
            try { report.put("completed", false); report.put("failureType", failure.getClass().getSimpleName()); }
            catch (Exception ignored) { }
        } finally {
            // Do not finish, navigate, mutate, or inspect business Activity content.
            result.putString("mizarAudit", report.toString());
            result.putString("stream", "\nMizar business paint audit: " + report + "\n");
            instrumentation.finish(code, result);
        }
    }
    private static JSONObject snapshot(Activity activity, long elapsed) throws Exception {
        JSONObject result = new JSONObject(); result.put("elapsedMs", elapsed);
        if (activity.isFinishing() || activity.isDestroyed()) { result.put("activityEnded", true); return result; }
        ArrayDeque<View> pending = new ArrayDeque<>(); pending.add(activity.getWindow().getDecorView());
        IdentityHashMap<LynxContext, Boolean> contexts = new IdentityHashMap<>();
        int views = 0, gates = 0, retained = 0, visible = 0, physicalVisible = 0, observers = 0, exposures = 0, unavailable = 0;
        boolean truncated = false;
        while (!pending.isEmpty() && views < MAX_VIEWS) {
            View view = pending.removeFirst(); views++;
            if (view instanceof MizarRouteSurfaceView) {
                MizarRouteSurfaceView gate = (MizarRouteSurfaceView) view;
                gates++; if (gate.isPaintRetained()) retained++;
                if (gate.requestedVisibility() == View.VISIBLE) visible++;
                if (gate.getVisibility() == View.VISIBLE) physicalVisible++;
            }
            if (view instanceof LynxView) {
                LynxContext context = ((LynxView) view).getLynxContext();
                if (context != null && contexts.put(context, true) == null) {
                    try {
                        observers += count(context.getIntersectionObserverManager(), "mObservers");
                        exposures += count(context.getExposure(), "mExposureDetailMap");
                    } catch (ReflectiveOperationException error) { unavailable++; }
                }
            }
            if (view instanceof ViewGroup) {
                ViewGroup group = (ViewGroup) view;
                for (int index = 0; index < group.getChildCount(); index++) {
                    if (pending.size() + views >= MAX_VIEWS) { truncated = true; break; }
                    pending.addLast(group.getChildAt(index));
                }
            }
        }
        result.put("views", views); result.put("truncated", truncated || !pending.isEmpty());
        result.put("gates", gates); result.put("retained", retained); result.put("requestedVisible", visible);
        result.put("physicalVisible", physicalVisible); result.put("lynxContexts", contexts.size());
        result.put("observers", observers); result.put("exposures", exposures); result.put("observerCountsUnavailable", unavailable);
        return result;
    }
    private static int count(Object object, String name) throws ReflectiveOperationException {
        if (object == null) return 0;
        Field field = object.getClass().getDeclaredField(name); field.setAccessible(true);
        Object values = field.get(object);
        return values instanceof Collection ? ((Collection<?>) values).size() : ((Map<?, ?>) values).size();
    }
}
