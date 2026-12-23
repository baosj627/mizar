package org.mizar.playground;

import android.app.Activity;
import android.app.Dialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.BooleanSupplier;
import org.json.JSONException;
import org.json.JSONObject;

/** 仅查询两家固定地图并交接路线；不读取当前位置，不接收任意包名、URL 或 Intent。 */
final class MizarMapNavigation {
    static final List<String> OPERATIONS = Arrays.asList("navigateToLocation", "cancelMapNavigation");
    private static final String AMAP = "com.autonavi.minimap", BAIDU = "com.baidu.BaiduMap";
    private static MizarMapNavigation physicalOwner;
    private final Activity activity;
    private final BooleanSupplier foreground;
    private final Handler main = new Handler(Looper.getMainLooper());
    private Request current;
    private boolean disposed;

    private static final class Destination {
        final String id, name, coordinateSystem;
        final double latitude, longitude;
        final long timeout;
        Destination(String id, String name, String coordinateSystem, double latitude, double longitude, long timeout) {
            this.id = id; this.name = name; this.coordinateSystem = coordinateSystem;
            this.latitude = latitude; this.longitude = longitude; this.timeout = timeout;
        }
    }
    private static final class Candidate {
        final String name, provider;
        final Intent intent;
        Candidate(String name, String provider, Intent intent) { this.name = name; this.provider = provider; this.intent = intent; }
    }
    private static final class Query {
        final boolean installed;
        final Candidate candidate;
        Query(boolean installed, Candidate candidate) { this.installed = installed; this.candidate = candidate; }
    }
    private static final class Request {
        final Destination destination;
        final BridgeResult.Once reply;
        final long deadline;
        Dialog dialog;
        Runnable timeout;
        Map<String, Object> result;
        boolean terminal, launched;
        Request(Destination destination, BridgeResult.Once reply) {
            this.destination = destination; this.reply = reply;
            deadline = SystemClock.elapsedRealtime() + destination.timeout;
        }
    }
    private static final class Failure extends Exception {
        final String code, message;
        Failure(String code, String message) { this.code = code; this.message = message; }
    }

    MizarMapNavigation(Activity activity, BooleanSupplier foreground) { this.activity = activity; this.foreground = foreground; }
    static boolean handles(String action) { return OPERATIONS.contains(action); }
    private static void fields(JSONObject args, String... names) throws JSONException {
        for (Iterator<String> it = args.keys(); it.hasNext();) if (!Arrays.asList(names).contains(it.next())) throw new JSONException("未知导航字段");
    }
    private static String text(JSONObject args, String key, int bytes) throws JSONException {
        Object value = args.opt(key);
        if (!(value instanceof String)) throw new JSONException("导航文本字段无效");
        String result = (String) value;
        if (result.getBytes(StandardCharsets.UTF_8).length > bytes || result.matches("(?s).*[\\x00-\\x1f\\x7f-\\x9f].*")) throw new JSONException("导航文本超出限制");
        for (int index = 0; index < result.length(); index++) {
            char unit = result.charAt(index);
            if (Character.isHighSurrogate(unit)) { if (++index >= result.length() || !Character.isLowSurrogate(result.charAt(index))) throw new JSONException("导航文本编码无效"); }
            else if (Character.isLowSurrogate(unit)) throw new JSONException("导航文本编码无效");
        }
        return result;
    }
    private static String requestId(JSONObject args) throws JSONException {
        Object id = args.opt("requestId");
        if (!(id instanceof String) || !((String) id).matches("[A-Za-z0-9_.:-]{1,160}")) throw new JSONException("导航请求标识无效");
        return (String) id;
    }
    private static Destination destination(JSONObject args) throws JSONException {
        fields(args, "requestId", "latitude", "longitude", "coordinateSystem", "name", "address", "title", "timeout");
        String id = requestId(args), name = text(args, "name", 1000), address = text(args, "address", 1000);
        text(args, "title", 80);
        Object lat = args.opt("latitude"), lng = args.opt("longitude"), rawTimeout = args.opt("timeout");
        if (!(lat instanceof Number) || !(lng instanceof Number) || !(rawTimeout instanceof Number)) throw new JSONException("导航数值无效");
        double latitude = ((Number) lat).doubleValue(), longitude = ((Number) lng).doubleValue(), timeout = ((Number) rawTimeout).doubleValue();
        if (!Double.isFinite(latitude) || Math.abs(latitude) > 90 || !Double.isFinite(longitude) || Math.abs(longitude) > 180
            || !Double.isFinite(timeout) || timeout < 1 || timeout > 600000 || timeout != Math.rint(timeout)) throw new JSONException("导航数值超出范围");
        String coordinateSystem = text(args, "coordinateSystem", 8);
        if (!Arrays.asList("wgs84", "gcj02").contains(coordinateSystem)) throw new JSONException("导航坐标系无效");
        if (name.trim().isEmpty()) name = address.trim().isEmpty() ? "目的地" : address.trim();
        // 百度 destination 的二级协议使用 |、:、, 分段；不能让店名重新定义坐标或名称字段。
        name = name.trim().replace('|', '｜').replace(':', '：').replace(',', '，');
        return new Destination(id, name, coordinateSystem, latitude, longitude, (long) timeout);
    }
    private static Map<String, Object> data(Object... pairs) {
        Map<String, Object> result = new LinkedHashMap<>();
        for (int index = 0; index < pairs.length; index += 2) result.put((String) pairs[index], pairs[index + 1]);
        return result;
    }
    private static String number(double value) { return String.format(Locale.US, "%.6f", value); }
    /** 与框架既有转换相同的近似 WGS84→GCJ02；不是 GPS 精度声明。 */
    private static double[] gcj02(Destination value) {
        double lat = value.latitude, lng = value.longitude;
        if ("gcj02".equals(value.coordinateSystem) || lng < 72.004 || lng > 137.8347 || lat < .8293 || lat > 55.8271) return new double[]{lat, lng};
        double x = lng - 105, y = lat - 35, pi = Math.PI;
        double a = -100 + 2*x + 3*y + .2*y*y + .1*x*y + .2*Math.sqrt(Math.abs(x));
        double b = 300 + x + 2*y + .1*x*x + .1*x*y + .1*Math.sqrt(Math.abs(x));
        a += (20*Math.sin(6*x*pi) + 20*Math.sin(2*x*pi))*2/3 + (20*Math.sin(y*pi) + 40*Math.sin(y*pi/3))*2/3 + (160*Math.sin(y*pi/12) + 320*Math.sin(y*pi/30))*2/3;
        b += (20*Math.sin(6*x*pi) + 20*Math.sin(2*x*pi))*2/3 + (20*Math.sin(x*pi) + 40*Math.sin(x*pi/3))*2/3 + (150*Math.sin(x*pi/12) + 300*Math.sin(x*pi/30))*2/3;
        double r = lat/180*pi, magic = 1 - .006693421622965943*Math.pow(Math.sin(r), 2), sqrt = Math.sqrt(magic);
        return new double[]{lat + a*180/((6378245*(1 - .006693421622965943)/(magic*sqrt))*pi), lng + b*180/(6378245/sqrt*Math.cos(r)*pi)};
    }
    private static Intent amap(Destination value, boolean legacy) {
        double[] point = gcj02(value);
        Uri.Builder uri = new Uri.Builder().scheme(legacy ? "androidamap" : "amapuri").authority("route");
        if (!legacy) uri.path("/plan/");
        uri.appendQueryParameter("sourceApplication", "mizar").appendQueryParameter("dlat", number(point[0])).appendQueryParameter("dlon", number(point[1]))
            .appendQueryParameter("dname", value.name).appendQueryParameter("dev", "0").appendQueryParameter("t", "0").appendQueryParameter("m", "0");
        return new Intent(Intent.ACTION_VIEW, uri.build()).addCategory(Intent.CATEGORY_DEFAULT).setPackage(AMAP);
    }
    private static Intent baidu(Destination value) {
        Uri uri = new Uri.Builder().scheme("baidumap").authority("map").path("/direction")
            .appendQueryParameter("origin", "我的位置")
            .appendQueryParameter("destination", "latlng:" + number(value.latitude) + "," + number(value.longitude) + "|name:" + value.name)
            .appendQueryParameter("coord_type", value.coordinateSystem).appendQueryParameter("mode", "driving").appendQueryParameter("src", "andr.mizar.app").build();
        return new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_DEFAULT).setPackage(BAIDU);
    }
    private static Intent web(Destination value) {
        double[] point = gcj02(value);
        Uri uri = new Uri.Builder().scheme("https").authority("uri.amap.com").path("/navigation")
            .appendQueryParameter("to", number(point[1]) + "," + number(point[0]) + "," + value.name)
            .appendQueryParameter("mode", "car").appendQueryParameter("callnative", "0").appendQueryParameter("src", "mizar").build();
        return new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE);
    }
    private boolean canHandle(PackageManager manager, Intent intent, String packageName) {
        ResolveInfo resolved = manager.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY);
        return resolved != null && resolved.activityInfo != null && packageName.equals(resolved.activityInfo.packageName)
            && resolved.activityInfo.enabled && resolved.activityInfo.exported;
    }
    private Query query(Destination value, boolean isBaidu) throws Failure {
        String packageName = isBaidu ? BAIDU : AMAP;
        PackageManager manager = activity.getPackageManager();
        try {
            // Manifest 只声明这两个包的 queries，不扫描设备应用。拒绝查询不能当作“没有安装”。
            ApplicationInfo installed = manager.getApplicationInfo(packageName, 0);
            if (!installed.enabled) return new Query(true, null);
            Intent intent = isBaidu ? baidu(value) : amap(value, false);
            if (!canHandle(manager, intent, packageName) && !isBaidu) intent = amap(value, true);
            return new Query(true, canHandle(manager, intent, packageName) ? new Candidate(isBaidu ? "百度地图" : "高德地图", isBaidu ? "baidu" : "amap", intent) : null);
        } catch (PackageManager.NameNotFoundException absent) { return new Query(false, null); }
        catch (SecurityException denied) { throw new Failure("PERMISSION_DENIED", "系统不允许查询地图应用，请检查应用状态"); }
        catch (RuntimeException error) { throw new Failure("SYSTEM_ERROR", "无法确认地图应用是否可用"); }
    }
    private void check() throws Failure {
        if (disposed || activity == null || activity.isFinishing() || activity.isDestroyed() || !foreground.getAsBoolean()) throw new Failure("CANCELLED", "导航页面已离开前台");
    }
    private void check(Request request) throws Failure {
        check();
        if (current != request || request.terminal) throw new Failure("CANCELLED", "导航请求已失效");
        if (SystemClock.elapsedRealtime() >= request.deadline) throw new Failure("TIMEOUT", "地图选择等待超时，请重新点击导航");
    }
    static void cancelWithoutOwner(JSONObject args, BridgeResult.Once reply) {
        try { fields(args, "requestId"); requestId(args); reply.complete(BridgeResult.success(null)); }
        catch (JSONException invalid) { reply.complete(BridgeResult.failure("INVALID_ARGUMENT", "导航取消参数无效")); }
    }
    void invoke(String action, JSONObject args, BridgeResult.Once reply) {
        if ("cancelMapNavigation".equals(action)) {
            try { fields(args, "requestId"); String id = requestId(args); if (current != null && current.destination.id.equals(id)) finish(current, BridgeResult.failure("CANCELLED", "导航请求已取消")); reply.complete(BridgeResult.success(null)); }
            catch (JSONException invalid) { reply.complete(BridgeResult.failure("INVALID_ARGUMENT", "导航取消参数无效")); }
            return;
        }
        Request request = null;
        try {
            if (!"navigateToLocation".equals(action)) throw new Failure("UNSUPPORTED", "不支持此导航操作");
            Destination value = destination(args); check();
            if (physicalOwner != null) throw new Failure("RESOURCE_EXHAUSTED", "已有地图选择正在进行");
            request = new Request(value, reply); current = request; physicalOwner = this;
            final Request owned = request;
            request.timeout = () -> finish(owned, BridgeResult.failure("TIMEOUT", "地图选择等待超时"));
            main.postDelayed(request.timeout, value.timeout);
            Query baidu = query(value, true), amap = query(value, false);
            check(request);
            List<Candidate> candidates = new ArrayList<>();
            if (baidu.candidate != null) candidates.add(baidu.candidate);
            if (amap.candidate != null) candidates.add(amap.candidate);
            if (candidates.isEmpty()) {
                if (baidu.installed || amap.installed) throw new Failure("UNSUPPORTED", "已安装的地图应用暂不支持路线规划，请检查地图版本或启用状态");
                launch(request, new Candidate("高德网页路线", "amap", web(value)), "browser");
            } else if (candidates.size() == 1) launch(request, candidates.get(0), "external");
            else {
                Dialog dialog = chooser(owned, candidates);
                request.dialog = dialog;
                dialog.setOnCancelListener(ignored -> finish(owned, BridgeResult.failure("CANCELLED", "已取消地图选择")));
                dialog.setOnDismissListener(ignored -> { if (!owned.terminal) { owned.terminal = true; owned.result = BridgeResult.failure("CANCELLED", "已取消地图选择"); } complete(owned); });
                check(request); dialog.show(); styleWindow(dialog);
            }
        } catch (JSONException invalid) { reply.complete(BridgeResult.failure("INVALID_ARGUMENT", "导航目的地参数无效")); }
        catch (Exception error) {
            String code = error instanceof Failure ? ((Failure) error).code : error instanceof SecurityException ? "PERMISSION_DENIED" : "SYSTEM_ERROR";
            String message = error instanceof Failure ? ((Failure) error).message : "导航地图未能打开";
            if (request == null) reply.complete(BridgeResult.failure(code, message)); else finish(request, BridgeResult.failure(code, message));
        }
    }
    private int dp(float value) { return Math.round(value * activity.getResources().getDisplayMetrics().density); }
    private GradientDrawable surface(int color, int radius) {
        GradientDrawable result = new GradientDrawable(); result.setColor(color); result.setCornerRadius(dp(radius)); return result;
    }
    private TextView label(String value, float size, int color, boolean medium) {
        TextView text = new TextView(activity); text.setText(value); text.setTextSize(size); text.setTextColor(color);
        if (medium) text.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        return text;
    }
    private void pressable(View view, int color, int radius) {
        view.setBackground(new RippleDrawable(ColorStateList.valueOf(0x12000000), surface(color, radius), surface(Color.WHITE, radius)));
        view.setClickable(true); view.setFocusable(true);
    }
    /** 通用导航箭头，不依赖网络图片，也不冒充任何地图厂商品牌图标。 */
    private final class NavigationMark extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final int color; private final boolean chevron;
        NavigationMark(int color, boolean chevron) {
            super(MizarMapNavigation.this.activity); this.color = color; this.chevron = chevron;
            setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        }
        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas); canvas.save(); canvas.scale(getWidth() / 44f, getHeight() / 44f);
            paint.setColor(color); Path path = new Path();
            if (chevron) {
                paint.setStyle(Paint.Style.STROKE); paint.setStrokeWidth(3); paint.setStrokeCap(Paint.Cap.ROUND); paint.setStrokeJoin(Paint.Join.ROUND);
                path.moveTo(17, 12); path.lineTo(27, 22); path.lineTo(17, 32);
            } else {
                paint.setStyle(Paint.Style.FILL);
                path.moveTo(12, 21); path.lineTo(32, 12); path.lineTo(23, 33); path.lineTo(20, 24); path.close();
            }
            canvas.drawPath(path, paint); canvas.restore();
        }
    }
    private Dialog chooser(Request request, List<Candidate> candidates) {
        Dialog dialog = new Dialog(activity); dialog.requestWindowFeature(Window.FEATURE_NO_TITLE); dialog.setCanceledOnTouchOutside(true);
        LinearLayout sheet = new LinearLayout(activity); sheet.setOrientation(LinearLayout.VERTICAL);
        sheet.setPadding(dp(20), dp(10), dp(20), dp(20)); sheet.setBackground(surface(0xffF6F7FA, 26));
        View handle = new View(activity); handle.setBackground(surface(0xffD8DEE7, 2));
        LinearLayout.LayoutParams handleLayout = new LinearLayout.LayoutParams(dp(36), dp(4)); handleLayout.gravity = Gravity.CENTER_HORIZONTAL;
        handleLayout.bottomMargin = dp(20); sheet.addView(handle, handleLayout);
        TextView heading = label("选择导航地图", 20, 0xff20242B, true);
        sheet.addView(heading, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        TextView destination = label("导航至 " + request.destination.name, 13, 0xff87909E, false);
        destination.setMaxLines(2); destination.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams destinationLayout = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        destinationLayout.topMargin = dp(6); destinationLayout.bottomMargin = dp(20); sheet.addView(destination, destinationLayout);
        // 小屏、横屏或大字体时只滚动候选列表，取消按钮始终留在面板内。
        final int listMaximum = Math.max(dp(76), Math.round(activity.getResources().getDisplayMetrics().heightPixels * .74f) - dp(180));
        ScrollView list = new ScrollView(activity) {
            @Override protected void onMeasure(int widthSpec, int heightSpec) {
                int bound = MeasureSpec.getMode(heightSpec) == MeasureSpec.UNSPECIFIED ? listMaximum : Math.min(listMaximum, MeasureSpec.getSize(heightSpec));
                super.onMeasure(widthSpec, MeasureSpec.makeMeasureSpec(bound, MeasureSpec.AT_MOST));
            }
        };
        list.setFillViewport(false); list.setVerticalScrollBarEnabled(false); list.setOverScrollMode(View.OVER_SCROLL_NEVER);
        LinearLayout rows = new LinearLayout(activity); rows.setOrientation(LinearLayout.VERTICAL);
        list.addView(rows, new ScrollView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        for (int index = 0; index < candidates.size(); index++) {
            Candidate candidate = candidates.get(index);
            boolean baidu = "baidu".equals(candidate.provider);
            int accent = baidu ? 0xffED5B62 : 0xff3478F6, tint = baidu ? 0xffFFF0F1 : 0xffEDF4FF;
            LinearLayout row = new LinearLayout(activity); row.setGravity(Gravity.CENTER_VERTICAL); row.setPadding(dp(16), dp(14), dp(16), dp(14));
            row.setMinimumHeight(dp(76)); pressable(row, Color.WHITE, 16);
            row.setContentDescription(candidate.name + "，打开 App 规划路线");
            row.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
            NavigationMark mark = new NavigationMark(accent, false); mark.setBackground(surface(tint, 14));
            row.addView(mark, new LinearLayout.LayoutParams(dp(44), dp(44)));
            LinearLayout copy = new LinearLayout(activity); copy.setOrientation(LinearLayout.VERTICAL);
            LinearLayout.LayoutParams copyLayout = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1);
            copyLayout.leftMargin = dp(14); copyLayout.rightMargin = dp(10);
            TextView name = label(candidate.name, 17, 0xff20242B, true); name.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            copy.addView(name);
            TextView hint = label("打开 App 规划路线", 12, 0xff87909E, false); hint.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            LinearLayout.LayoutParams hintLayout = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            hintLayout.topMargin = dp(4); copy.addView(hint, hintLayout); row.addView(copy, copyLayout);
            row.addView(new NavigationMark(0xffB8C0CC, true), new LinearLayout.LayoutParams(dp(18), dp(18)));
            row.setOnClickListener(ignored -> launch(request, candidate, "external"));
            LinearLayout.LayoutParams rowLayout = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            if (index > 0) rowLayout.topMargin = dp(10); rows.addView(row, rowLayout);
        }
        sheet.addView(list, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        TextView cancel = label("取消", 16, 0xff667080, true); cancel.setGravity(Gravity.CENTER); cancel.setMinimumHeight(dp(52));
        cancel.setPadding(dp(12), dp(14), dp(12), dp(14)); pressable(cancel, Color.WHITE, 16);
        cancel.setOnClickListener(ignored -> finish(request, BridgeResult.failure("CANCELLED", "已取消地图选择")));
        LinearLayout.LayoutParams cancelLayout = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        cancelLayout.topMargin = dp(16); sheet.addView(cancel, cancelLayout);
        sheet.setOnApplyWindowInsetsListener((view, insets) -> {
            int bottom = Build.VERSION.SDK_INT >= 30 ? insets.getInsets(WindowInsets.Type.systemBars()).bottom : insets.getSystemWindowInsetBottom();
            sheet.setPadding(dp(20), dp(10), dp(20), Math.max(dp(20), bottom + dp(12))); return insets;
        });
        dialog.setContentView(sheet);
        return dialog;
    }
    private void styleWindow(Dialog dialog) {
        Window window = dialog.getWindow(); if (window == null) return;
        window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND | WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        WindowManager.LayoutParams layout = window.getAttributes(); layout.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL; layout.dimAmount = .36f;
        layout.width = Math.min(activity.getResources().getDisplayMetrics().widthPixels, dp(560)); layout.height = ViewGroup.LayoutParams.WRAP_CONTENT;
        window.setAttributes(layout);
        // 旧系统不支持深色导航栏图标，保留深底，避免白色系统按键落在浅色面板上。
        window.setNavigationBarColor(Build.VERSION.SDK_INT >= 26 ? Color.TRANSPARENT : 0xff20242B);
        window.getDecorView().setPadding(0, 0, 0, 0);
        int flags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE;
        if (Build.VERSION.SDK_INT >= 26) flags |= View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        window.getDecorView().setSystemUiVisibility(flags);
        if (Build.VERSION.SDK_INT >= 30) window.setDecorFitsSystemWindows(false);
        window.getDecorView().requestApplyInsets();
    }
    private void launch(Request request, Candidate candidate, String presentation) {
        try {
            check(request); request.launched = true;
            activity.startActivity(candidate.intent);
            // startActivity 的正常 onPause 不应覆盖已被系统接受的外部交接。
            finish(request, BridgeResult.success(data("opened", true, "provider", candidate.provider, "presentation", presentation)));
        } catch (Exception error) {
            request.launched = false;
            String code = error instanceof Failure ? ((Failure) error).code : error instanceof ActivityNotFoundException ? "UNSUPPORTED" : error instanceof SecurityException ? "PERMISSION_DENIED" : "SYSTEM_ERROR";
            String message = error instanceof Failure ? ((Failure) error).message : "所选地图未能打开，请确认地图应用仍已安装并可用";
            // 检测后卸载、启动被拒绝或用户取消都不偷偷改走另一家/网页。
            finish(request, BridgeResult.failure(code, message));
        }
    }
    private void finish(Request request, Map<String, Object> result) {
        if (current != request || request.terminal) return;
        request.terminal = true; request.result = result;
        if (request.timeout != null) main.removeCallbacks(request.timeout);
        if (request.dialog != null && request.dialog.isShowing()) {
            try { request.dialog.dismiss(); }
            catch (RuntimeException error) { request.reply.complete(BridgeResult.failure("SYSTEM_ERROR", "地图选择窗口关闭未确认")); }
            // 等真实 onDismiss 才释放窗口租约；不能将未知的关闭状态伪装成已清理。
        } else complete(request);
    }
    private void complete(Request request) {
        if (current != request) return;
        if (request.timeout != null) main.removeCallbacks(request.timeout);
        if (request.dialog != null) { request.dialog.setOnDismissListener(null); request.dialog.setOnCancelListener(null); request.dialog = null; }
        current = null; if (physicalOwner == this) physicalOwner = null;
        request.reply.complete(request.result == null ? BridgeResult.failure("CANCELLED", "导航请求已结束") : request.result);
    }
    void background() { if (current != null && !current.launched) finish(current, BridgeResult.failure("CANCELLED", "导航页面已离开前台")); }
    void dispose() {
        disposed = true; background();
        // Activity 真正销毁后不再可能留有它的选择窗口。
        if (current != null && activity.isDestroyed()) complete(current);
    }
}
