package org.mizar.playground;

import android.Manifest;
import android.app.Activity;
import android.app.Application;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;
import org.json.JSONObject;

/** 仅前台 WGS84 定位；实时采样与显式读取系统近期缓存分开，不申请后台权限。 */
final class MizarLocationService implements Application.ActivityLifecycleCallbacks {
    interface PermissionGate { void request(BridgeResult.Once result); }
    private final MainActivity activity;
    private final Application application;
    private final LocationManager manager;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final PermissionGate permissionGate;
    private final Consumer<Map<String, Object>> emit;
    private final Map<String, Session> sessions = new LinkedHashMap<>();
    private boolean requestingPermission;
    private boolean disposed;
    private int diagnosticSequence;
    private final Map<String, GeocodeJob> geocodes = new LinkedHashMap<>();
    private final java.util.concurrent.ThreadPoolExecutor geocoderExecutor = new java.util.concurrent.ThreadPoolExecutor(1, 1, 0L, java.util.concurrent.TimeUnit.MILLISECONDS, new java.util.concurrent.ArrayBlockingQueue<>(4));
    private static final class GeocodeJob {
        BridgeResult.Once result; Runnable timer; java.util.concurrent.Future<?> future; boolean settled;
        int diagnosticId; long startedNanos;
    }

    private static final class Session {
        String key, id, accuracy;
        boolean watch, established;
        long startedNanos;
        int diagnosticId, received, invalidRejected, staleRejected;
        BridgeResult.Once result;
        Runnable timer, fallbackTimer;
        LocationListener listener;
        final Set<String> providers = new LinkedHashSet<>();
        final Set<String> attemptedProviders = new LinkedHashSet<>();
    }

    MizarLocationService(MainActivity activity, PermissionGate permissionGate, Consumer<Map<String, Object>> emit) {
        this.activity = activity; this.application = activity.getApplication();
        this.manager = (LocationManager) activity.getSystemService(Context.LOCATION_SERVICE);
        this.permissionGate = permissionGate; this.emit = emit;
        application.registerActivityLifecycleCallbacks(this);
    }

    static boolean handles(String action) {
        return "getLocation".equals(action) || "watchLocation".equals(action)
                || "cancelLocationRequest".equals(action) || "unwatchLocation".equals(action)
                || "getLocationState".equals(action) || "getLastKnownLocation".equals(action)
                || "reverseGeocode".equals(action) || "cancelReverseGeocode".equals(action);
    }

    void invoke(String action, JSONObject args, BridgeResult.Once result) {
        if ("getLocationState".equals(action)) {
            if (disposed) { result.complete(BridgeResult.failure("CANCELLED", "Location owner ended.")); return; }
            Map<String, Object> state = new LinkedHashMap<>(); state.put("available", manager != null);
            try { state.put("enabled", locationEnabled()); }
            catch (RuntimeException failure) { result.complete(BridgeResult.failure("SYSTEM_ERROR", "Location state is unavailable.")); return; }
            result.complete(BridgeResult.success(state)); return;
        }
        if ("getLastKnownLocation".equals(action)) { lastKnownLocation(args, result); return; }
        if ("reverseGeocode".equals(action) || "cancelReverseGeocode".equals(action)) { geocode(action, args, result); return; }
        boolean watch = "watchLocation".equals(action) || "unwatchLocation".equals(action);
        Object rawId = args.opt(watch ? "subscriptionId" : "requestId");
        if (!(rawId instanceof String) || ((String) rawId).isEmpty() || ((String) rawId).length() > 128) {
            result.complete(BridgeResult.failure("INVALID_ARGUMENT", "Location id must contain 1 to 128 characters.")); return;
        }
        String id = (String) rawId, key = (watch ? "watch:" : "request:") + id;
        if ("cancelLocationRequest".equals(action) || "unwatchLocation".equals(action)) {
            Session session = sessions.get(key);
            if (session != null) finish(session, "CANCELLED", "Location operation cancelled.", false);
            result.complete(BridgeResult.success(null)); return;
        }
        Object requestedAccuracy = args.opt("accuracy"), requestedTimeout = args.opt("timeout");
        String accuracy = requestedAccuracy == null ? "balanced" : requestedAccuracy instanceof String ? (String) requestedAccuracy : "";
        double timeout = requestedTimeout == null ? 15000 : requestedTimeout instanceof Number ? ((Number) requestedTimeout).doubleValue() : Double.NaN;
        if ((!"balanced".equals(accuracy) && !"high".equals(accuracy)) || !finite(timeout)
                || timeout != Math.floor(timeout) || timeout < 1 || timeout > 120000) {
            result.complete(BridgeResult.failure("INVALID_ARGUMENT", "Invalid location accuracy or timeout.")); return;
        }
        if (disposed || !activity.isLocationForeground()) {
            result.complete(BridgeResult.failure("CANCELLED", "Location is available only while the app is in the foreground.")); return;
        }
        if (sessions.containsKey(key)) { result.complete(BridgeResult.failure("INVALID_ARGUMENT", "Location id is already active.")); return; }
        if (manager == null) { result.complete(BridgeResult.failure("UNSUPPORTED", "System location service is unavailable.")); return; }
        Session session = new Session();
        session.key = key; session.id = id; session.watch = watch; session.accuracy = accuracy; session.result = result;
        session.startedNanos = SystemClock.elapsedRealtimeNanos();
        session.diagnosticId = ++diagnosticSequence;
        diagnostic(session, "start", "mode=" + (watch ? "watch" : "single") + " accuracy=" + accuracy + " timeoutMs=" + (long) timeout);
        session.timer = () -> finish(session, "TIMEOUT", "Initial location timed out.", true);
        sessions.put(key, session); main.postDelayed(session.timer, (long) timeout);
        if (hasLocationPermission()) start(session);
        else if (!requestingPermission) {
            requestingPermission = true;
            permissionGate.request(new BridgeResult.Once(envelope -> {
                requestingPermission = false;
                if (disposed) return;
                for (Session pending : new ArrayList<>(sessions.values())) {
                    if (pending.listener != null) continue;
                    if (hasLocationPermission()) start(pending);
                    else if (envelope.get("error") instanceof Map) {
                        Map<?, ?> failure = (Map<?, ?>) envelope.get("error");
                        finish(pending, String.valueOf(failure.get("code")), String.valueOf(failure.get("message")), true);
                    }
                    else finish(pending, "PERMISSION_DENIED", "Location permission was denied.", true);
                }
            }));
        }
    }

    private boolean hasLocationPermission() {
        return activity.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || activity.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean active(Session session) { return !disposed && sessions.get(session.key) == session; }

    // 诊断只在 Debug 输出阶段和计数，不记录坐标、地址、业务请求标识或异常消息。
    private static void diagnostic(Session session, String phase, String detail) {
        if (!BuildConfig.DEBUG) return;
        Log.d("MizarLocation", "location#" + session.diagnosticId + " phase=" + phase
                + " elapsedMs=" + Math.max(0, (SystemClock.elapsedRealtimeNanos() - session.startedNanos) / 1000000L)
                + " received=" + session.received + " rejectedInvalid=" + session.invalidRejected
                + " rejectedStale=" + session.staleRejected + (detail.isEmpty() ? "" : " " + detail));
    }

    private static String providerLabel(String provider) {
        return "gps".equals(provider) || "network".equals(provider) || "fused".equals(provider) || "passive".equals(provider) ? provider : "other";
    }

    private boolean locationEnabled() {
        return manager != null && (Build.VERSION.SDK_INT >= 28 ? manager.isLocationEnabled()
                : manager.isProviderEnabled(LocationManager.GPS_PROVIDER) || manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER));
    }

    private void lastKnownLocation(JSONObject args, BridgeResult.Once result) {
        Object rawAge = args.opt("maxAge"), rawAccuracy = args.opt("maxAccuracy");
        double age = rawAge instanceof Number ? ((Number) rawAge).doubleValue() : Double.NaN;
        double accuracy = rawAccuracy instanceof Number ? ((Number) rawAccuracy).doubleValue() : Double.NaN;
        if (!finite(age) || age != Math.floor(age) || age < 1 || age > 300000
                || !finite(accuracy) || accuracy <= 0 || accuracy > 10000) {
            result.complete(BridgeResult.failure("INVALID_ARGUMENT", "系统定位缓存需要有效的时效与精度上限。")); return;
        }
        if (disposed || !activity.isLocationForeground()) { result.complete(BridgeResult.failure("CANCELLED", "仅能在前台读取定位缓存。")); return; }
        if (manager == null) { result.complete(BridgeResult.failure("UNSUPPORTED", "系统定位服务不可用。")); return; }
        if (!hasLocationPermission()) { result.complete(BridgeResult.failure("PERMISSION_DENIED", "读取定位缓存需要已有定位权限。")); return; }
        try {
            if (!locationEnabled()) { result.complete(BridgeResult.failure("SYSTEM_ERROR", "系统定位服务未开启。")); return; }
            long now = SystemClock.elapsedRealtimeNanos(), wallNow = System.currentTimeMillis();
            Location best = null;
            // 只读取系统已有样本，不申请权限、不注册监听，也不把任意旧坐标当成当前位置。
            for (String provider : manager.getProviders(true)) {
                Location candidate;
                try { candidate = manager.getLastKnownLocation(provider); }
                catch (RuntimeException unavailable) { continue; }
                if (!validCoordinates(candidate) || candidate.getAccuracy() > accuracy
                        || candidate.getElapsedRealtimeNanos() <= 0 || candidate.getElapsedRealtimeNanos() > now
                        || now - candidate.getElapsedRealtimeNanos() > (long) age * 1000000L
                        || candidate.getTime() <= 0 || candidate.getTime() > wallNow) continue;
                if (best == null || candidate.getElapsedRealtimeNanos() > best.getElapsedRealtimeNanos()
                        || candidate.getElapsedRealtimeNanos() == best.getElapsedRealtimeNanos() && candidate.getAccuracy() < best.getAccuracy()) best = candidate;
            }
            if (!hasLocationPermission()) { result.complete(BridgeResult.failure("PERMISSION_DENIED", "定位权限已失效。")); return; }
            result.complete(BridgeResult.success(best == null ? null : locationInfo(best)));
        } catch (SecurityException denied) { result.complete(BridgeResult.failure("PERMISSION_DENIED", "无法读取系统定位缓存。")); }
        catch (RuntimeException unavailable) { result.complete(BridgeResult.failure("SYSTEM_ERROR", "系统定位缓存读取失败。")); }
    }

    private void start(Session session) {
        if (!active(session)) return;
        if (!activity.isLocationForeground()) { finish(session, "CANCELLED", "App entered background.", true); return; }
        try {
            boolean fine = activity.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            boolean gps = fine && manager.isProviderEnabled(LocationManager.GPS_PROVIDER);
            boolean network = manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
            String provider = "high".equals(session.accuracy) && gps ? LocationManager.GPS_PROVIDER
                    : network ? LocationManager.NETWORK_PROVIDER : gps ? LocationManager.GPS_PROVIDER : null;
            if (provider == null) { finish(session, "SYSTEM_ERROR", "No enabled location provider is available.", true); return; }
            session.listener = new LocationListener() {
                @Override public void onLocationChanged(Location location) { receive(session, location); }
                @Override public void onProviderDisabled(String disabled) { providerDisabled(session, disabled); }
                @Override public void onProviderEnabled(String enabled) {}
                @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
            };
            boolean registered = registerProvider(session, provider);
            if (balancedSingle(session) && LocationManager.NETWORK_PROVIDER.equals(provider)) {
                if (!registered) startGpsFallback(session);
                else {
                    // 网络通道开启不代表一定能返回；仅单次 balanced 请求延迟启用 GPS 补位。
                    session.fallbackTimer = () -> { session.fallbackTimer = null; startGpsFallback(session); };
                    main.postDelayed(session.fallbackTimer, 2500);
                }
            }
            if (active(session) && session.providers.isEmpty()) finish(session, hasLocationPermission() ? "SYSTEM_ERROR" : "PERMISSION_DENIED", "可用定位通道无法启动。", true);
        } catch (SecurityException error) { finish(session, "PERMISSION_DENIED", "Location permission is unavailable.", true); }
        catch (RuntimeException error) { finish(session, "SYSTEM_ERROR", "Location request could not start.", true); }
    }

    private boolean balancedSingle(Session session) { return !session.watch && "balanced".equals(session.accuracy); }

    private boolean registerProvider(Session session, String provider) {
        if (!active(session) || !session.attemptedProviders.add(provider)) return false;
        try {
            if (LocationManager.GPS_PROVIDER.equals(provider)
                    && activity.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
                diagnostic(session, "provider-skipped", "provider=" + providerLabel(provider) + " reason=fine-permission");
                return false;
            }
            if (!manager.isProviderEnabled(provider)) {
                diagnostic(session, "provider-skipped", "provider=" + providerLabel(provider) + " reason=disabled");
                return false;
            }
            // 与既有原生定位保持 1Hz，避免把零间隔持续下传到设备 GNSS HAL；首包不需要等满一个周期。
            manager.requestLocationUpdates(provider, 1000, 0, session.listener, Looper.getMainLooper());
            session.providers.add(provider);
            diagnostic(session, "provider-registered", "provider=" + providerLabel(provider) + " intervalMs=1000");
            return true;
        } catch (RuntimeException unavailable) {
            diagnostic(session, "provider-failed", "provider=" + providerLabel(provider) + " exception=" + unavailable.getClass().getSimpleName());
            return false;
        }
    }

    private void startGpsFallback(Session session) {
        if (!active(session) || !balancedSingle(session)) return;
        if (!activity.isLocationForeground()) { finish(session, "CANCELLED", "应用已进入后台。", true); return; }
        if (!hasLocationPermission()) { finish(session, "PERMISSION_DENIED", "定位权限已失效。", true); return; }
        registerProvider(session, LocationManager.GPS_PROVIDER);
    }

    private void providerDisabled(Session session, String provider) {
        if (!active(session)) return;
        diagnostic(session, "provider-disabled", "provider=" + providerLabel(provider));
        session.providers.remove(provider);
        if (balancedSingle(session) && LocationManager.NETWORK_PROVIDER.equals(provider)) {
            if (session.fallbackTimer != null) { main.removeCallbacks(session.fallbackTimer); session.fallbackTimer = null; }
            startGpsFallback(session);
        }
        // 一个通道失效，不应把仍在工作的另一通道一并取消。
        if (active(session) && session.providers.isEmpty()) finish(session, "SYSTEM_ERROR", "定位通道均已关闭。", true);
    }

    private static boolean validCoordinates(Location location) {
        return location != null && location.hasAccuracy() && finite(location.getLatitude()) && finite(location.getLongitude())
                && Math.abs(location.getLatitude()) <= 90 && Math.abs(location.getLongitude()) <= 180
                && finite(location.getAccuracy()) && location.getAccuracy() >= 0;
    }

    private static Map<String, Object> locationInfo(Location location) {
        return MizarDeviceFragment.map("latitude", location.getLatitude(), "longitude", location.getLongitude(),
                "accuracy", location.getAccuracy(), "altitude", location.hasAltitude() && finite(location.getAltitude()) ? location.getAltitude() : null,
                "altitudeAccuracy", Build.VERSION.SDK_INT >= 26 && location.hasVerticalAccuracy() && finite(location.getVerticalAccuracyMeters()) && location.getVerticalAccuracyMeters() >= 0 ? location.getVerticalAccuracyMeters() : null,
                "heading", location.hasBearing() && finite(location.getBearing()) && location.getBearing() >= 0 && location.getBearing() < 360 ? location.getBearing() : null,
                "speed", location.hasSpeed() && finite(location.getSpeed()) && location.getSpeed() >= 0 ? location.getSpeed() : null,
                "timestamp", location.getTime() > 0 ? location.getTime() : null, "coordinateSystem", "wgs84");
    }

    private void receive(Session session, Location location) {
        if (!active(session)) return;
        if (!activity.isLocationForeground()) { finish(session, "CANCELLED", "App entered background.", true); return; }
        session.received++;
        // 实时 API 继续严格拒绝请求开始之前的样本；缓存只能经显式独立入口读取。
        if (!validCoordinates(location)) {
            session.invalidRejected++;
            if (session.invalidRejected <= 3) diagnostic(session, "sample-rejected", "reason=invalid-sample");
            return;
        }
        if (location.getElapsedRealtimeNanos() < session.startedNanos) {
            session.staleRejected++;
            if (session.staleRejected <= 3) diagnostic(session, "sample-rejected", "reason=before-request");
            return;
        }
        if (!session.watch || !session.established) diagnostic(session, "success", "provider=" + providerLabel(location.getProvider()));
        Map<String, Object> info = locationInfo(location);
        main.removeCallbacks(session.timer);
        if (session.watch) {
            send(MizarDeviceFragment.map("subscriptionId", session.id, "location", info));
            if (!session.established) { session.established = true; session.result.complete(BridgeResult.success(MizarDeviceFragment.map("subscribed", true))); }
        } else {
            remove(session); session.result.complete(BridgeResult.success(info));
        }
    }

    private void remove(Session session) {
        sessions.remove(session.key); main.removeCallbacks(session.timer);
        if (session.fallbackTimer != null) { main.removeCallbacks(session.fallbackTimer); session.fallbackTimer = null; }
        if (session.listener != null) {
            try { manager.removeUpdates(session.listener); } catch (RuntimeException ignored) {}
            session.listener = null;
        }
        session.providers.clear();
    }

    private void finish(Session session, String code, String message, boolean notify) {
        if (sessions.get(session.key) != session) return;
        diagnostic(session, "finish", "code=" + code);
        remove(session);
        if (session.watch && session.established) {
            if (notify) send(MizarDeviceFragment.map("subscriptionId", session.id, "error", MizarDeviceFragment.map("code", code, "message", message)));
        } else session.result.complete(BridgeResult.failure(code, message));
    }

    private void send(Map<String, Object> event) { try { emit.accept(event); } catch (RuntimeException ignored) {} }
    private static boolean finite(double value) { return !Double.isNaN(value) && !Double.isInfinite(value); }

    private void finishGeocode(GeocodeJob job, Map<String, Object> result) {
        if (job.settled) return; job.settled = true; main.removeCallbacks(job.timer);
        if (BuildConfig.DEBUG) {
            Object error = result.get("error");
            String code = error instanceof Map ? String.valueOf(((Map<?, ?>) error).get("code")) : "SUCCESS";
            Log.d("MizarLocation", "geocode#" + job.diagnosticId + " phase=finish code=" + code
                    + " elapsedMs=" + Math.max(0, (SystemClock.elapsedRealtimeNanos() - job.startedNanos) / 1000000L));
        }
        BridgeResult.Once reply = job.result; job.result = null; reply.complete(result);
    }
    private void geocode(String action, JSONObject args, BridgeResult.Once result) {
        String id = args.optString("requestId", "");
        if (id.isEmpty() || id.length() > 128) { result.complete(BridgeResult.failure("INVALID_ARGUMENT", "Invalid geocoder request id.")); return; }
        if ("cancelReverseGeocode".equals(action)) {
            GeocodeJob job = geocodes.get(id);
            if (job != null) finishGeocode(job, BridgeResult.failure("CANCELLED", "Reverse geocode cancelled."));
            result.complete(BridgeResult.success(null)); return;
        }
        if (disposed || !activity.isLocationForeground()) { result.complete(BridgeResult.failure("CANCELLED", "Geocoder requires an active foreground owner.")); return; }
        Object rawLat = args.opt("latitude"), rawLng = args.opt("longitude");
        double lat = args.optDouble("latitude", Double.NaN), lng = args.optDouble("longitude", Double.NaN);
        if (!(rawLat instanceof Number) || !(rawLng instanceof Number) || !finite(lat) || !finite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) { result.complete(BridgeResult.failure("INVALID_ARGUMENT", "Invalid WGS84 coordinates.")); return; }
        if (!android.location.Geocoder.isPresent()) { result.complete(BridgeResult.failure("UNSUPPORTED", "System geocoder is unavailable.")); return; }
        if (geocodes.size() >= 4 || geocodes.containsKey(id)) { result.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "System geocoder is busy.")); return; }
        GeocodeJob job = new GeocodeJob(); job.result = result;
        job.diagnosticId = ++diagnosticSequence; job.startedNanos = SystemClock.elapsedRealtimeNanos();
        if (BuildConfig.DEBUG) Log.d("MizarLocation", "geocode#" + job.diagnosticId + " phase=start");
        job.timer = () -> finishGeocode(job, BridgeResult.failure("TIMEOUT", "System geocoder timed out."));
        geocodes.put(id, job); main.postDelayed(job.timer, 14000);
        try { job.future = geocoderExecutor.submit(() -> {
            Map<String, Object> response;
            try {
                java.util.List<android.location.Address> values = new android.location.Geocoder(activity.getApplicationContext(), java.util.Locale.SIMPLIFIED_CHINESE).getFromLocation(lat, lng, 1);
                if (values == null || values.isEmpty()) response = BridgeResult.failure("SYSTEM_ERROR", "System geocoder returned no address.");
                else {
                    android.location.Address address = values.get(0); Map<String,Object> data = new LinkedHashMap<>();
                    String province = address.getAdminArea() == null ? "" : address.getAdminArea();
                    String city = address.getLocality() == null ? "" : address.getLocality();
                    if (city.isEmpty() && java.util.Arrays.asList("北京市", "天津市", "上海市", "重庆市").contains(province)) city = province;
                    data.put("province", province); data.put("city", city); data.put("district", address.getSubLocality() == null ? "" : address.getSubLocality());
                    String formatted = address.getMaxAddressLineIndex() >= 0 ? address.getAddressLine(0) : "";
                    data.put("address", formatted == null ? "" : formatted); data.put("formattedAddress", formatted == null ? "" : formatted);
                    response = BridgeResult.success(data);
                }
            } catch (Exception failure) { response = BridgeResult.failure("SYSTEM_ERROR", "System reverse geocoding failed."); }
            final Map<String,Object> value = response;
            main.post(() -> { geocodes.remove(id); finishGeocode(job, disposed || !activity.isLocationForeground() ? BridgeResult.failure("CANCELLED", "Geocoder owner ended.") : value); });
        }); } catch (java.util.concurrent.RejectedExecutionException failure) { geocodes.remove(id); finishGeocode(job, BridgeResult.failure("RESOURCE_EXHAUSTED", "System geocoder is busy.")); }
    }

    void dispose() {
        if (disposed) return;
        disposed = true;
        for (GeocodeJob job : new ArrayList<>(geocodes.values())) finishGeocode(job, BridgeResult.failure("CANCELLED", "Location owner ended."));
        geocoderExecutor.shutdownNow();
        for (Session session : new ArrayList<>(sessions.values())) finish(session, "CANCELLED", "Runtime disposed.", true);
        application.unregisterActivityLifecycleCallbacks(this);
    }

    @Override public void onActivityStopped(Activity owner) {
        if (owner == activity) for (GeocodeJob job : new ArrayList<>(geocodes.values())) finishGeocode(job, BridgeResult.failure("CANCELLED", "App entered background."));
        if (owner == activity) for (Session session : new ArrayList<>(sessions.values())) finish(session, "CANCELLED", "App entered background.", true);
    }
    @Override public void onActivityDestroyed(Activity owner) { if (owner == activity) dispose(); }
    @Override public void onActivityCreated(Activity owner, Bundle state) {}
    @Override public void onActivityStarted(Activity owner) {}
    @Override public void onActivityResumed(Activity owner) {}
    @Override public void onActivityPaused(Activity owner) {}
    @Override public void onActivitySaveInstanceState(Activity owner, Bundle state) {}
}
