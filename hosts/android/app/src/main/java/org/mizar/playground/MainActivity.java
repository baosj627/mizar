package org.mizar.playground;

import android.app.Activity;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.DisplayCutout;
import android.view.View;
import android.view.ViewTreeObserver;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.TextView;
import com.lynx.react.bridge.JavaOnlyArray;
import com.lynx.react.bridge.JavaOnlyMap;
import com.lynx.jsbridge.RuntimeLifecycleListener;
import com.lynx.tasm.LynxEnv;
import com.lynx.tasm.LynxGroup;
import com.lynx.tasm.LynxView;
import com.lynx.tasm.LynxViewBuilder;
import com.lynx.tasm.LynxViewClient;
import com.lynx.tasm.ThreadStrategyForRendering;
import com.lynx.tasm.behavior.Behavior;
import com.lynx.xelement.XElementBehaviors;
import java.util.LinkedHashMap;
import java.util.Map;

public final class MainActivity extends Activity {
    public static final String DEV_URL_EXTRA = "mizar_dev_url";
    private LynxView lynxView;
    private MizarEngineSession engineSession;
    private final MizarAppStateEvents appState = new MizarAppStateEvents(System::currentTimeMillis);
    private final MizarAppEnterEvents appEnter = new MizarAppEnterEvents(System::currentTimeMillis);
    private boolean appEnterBackground, appEnterDelivered;
    private final MizarSystemPreferencesHost systemPreferences = new MizarSystemPreferencesHost(this);
    private WindowGreyLayout windowGrey;
    private MizarBundleHost bundleHost;
    private MizarStartupSplash startupSplash;
    private String selectedBundleURL;
    private MizarDevelopmentLaunch developmentLaunch;
    private LocalTemplateProvider templateProvider;
    private int developmentFallbacks;
    private boolean enteredBackground;
    private LynxViewClient currentStateClient;
    // This state is owned by Activity lifecycle, never inferred from JS mounted.
    private boolean nativeHidden = true;
    private boolean locationForeground;
    private boolean nativeDestroyed;
    private boolean frontendLoaded;
    private MizarPrivacyPrompt privacyPrompt;
    private boolean privacyReleased, activityResumed, activityStarted;
    private final MizarFoldWindow foldWindow = new MizarFoldWindow();
    private Boolean reducedMotion;
    private Boolean lightMotion;
    private android.database.ContentObserver motionObserver;
    private void refreshMotionPreference() {
        try {
            reducedMotion = android.provider.Settings.Global.getFloat(getContentResolver(),
                    android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f;
        } catch (SecurityException ignored) { reducedMotion = null; }
        // Match the live material budget. Read system services on resume/preference
        // changes only, never from the layout-driven window snapshot.
        lightMotion = null;
        try {
            android.app.ActivityManager manager = (android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE);
            if (manager != null) {
                int memoryClass = manager.getMemoryClass();
                lightMotion = manager.isLowRamDevice() || (memoryClass > 0 && memoryClass < 192);
            }
        } catch (RuntimeException ignored) { /* The power hint can still be available. */ }
        try {
            android.os.PowerManager power = (android.os.PowerManager) getSystemService(POWER_SERVICE);
            if (power != null && power.isPowerSaveMode()) lightMotion = true;
        } catch (RuntimeException ignored) { /* Keep the memory hint, if known. */ }
    }
    private void watchMotionPreference() {
        refreshMotionPreference();
        if (motionObserver != null) return;
        android.database.ContentObserver observer = new android.database.ContentObserver(new android.os.Handler(android.os.Looper.getMainLooper())) {
            @Override public void onChange(boolean selfChange) {
                if (motionObserver != this) return;
                refreshMotionPreference(); windowControlChanged();
            }
        };
        try {
            getContentResolver().registerContentObserver(android.provider.Settings.Global.getUriFor(
                    android.provider.Settings.Global.ANIMATOR_DURATION_SCALE), false, observer);
            motionObserver = observer;
        } catch (SecurityException ignored) { /* 回到前台时仍重新读取。 */ }
    }
    private void stopMotionPreference() {
        android.database.ContentObserver observer = motionObserver;
        motionObserver = null;
        if (observer != null) getContentResolver().unregisterContentObserver(observer);
    }
    private Intent privacyLaunchIntent;
    private final java.util.ArrayList<Intent> pendingPrivacyIntents = new java.util.ArrayList<>();
    private MizarBackGestureDispatcher.Registration backGestureRegistration;
    private final MizarBackGestureEvents backGestureEvents = new MizarBackGestureEvents(new MizarBackGestureEvents.Sink() {
        @Override public void gesture(Map<String, Object> payload) {
            if (canDispatchBack()) sendNativeEvent("MizarBackGesture", JavaOnlyMap.from(payload));
        }
        @Override public void requested(Map<String, Object> payload) {
            if (canDispatchBack()) sendNativeEvent("MizarBackRequested", JavaOnlyMap.from(payload));
        }
    });
    private float lastNativeFontScale;
    private int lastNativeNightMode;
    private final android.util.DisplayMetrics physicalDisplayMetrics = new android.util.DisplayMetrics();
    private Map<String, Object> lastWindowSnapshot;
    private int lastWindowOrientation = Configuration.ORIENTATION_UNDEFINED;
    private Map<String, Object> lastKeyboardSnapshot;
    private ViewTreeObserver.OnGlobalLayoutListener initialLayoutListener;
    private final Runnable windowChanged = () -> emitWindowChanged(false);
    private final Runnable replayNativeState = () -> {
        emitVisibilityChanged();
        emitWindowChanged(true);
    };
    private final View.OnLayoutChangeListener windowLayoutListener =
            (view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> emitWindowChanged(false);
    private LynxViewClient nativeStateClient(LynxView owner) { return new LynxViewClient() {
        @Override public void onPageStart(String url) { if (lynxView == owner) { retireBackGestureRegistration(); frontendLoaded = false; } }
        @Override public void onLoadSuccess() {
            if (lynxView != owner || nativeDestroyed) return;
            if (engineSession != null && engineSession.failed()) return;
            frontendLoaded = true;
            if (startupSplash != null) startupSplash.loaded(owner);
            refreshBackGestureRegistration();
            if (templateProvider != null) templateProvider.loaded();
            if (developmentLaunch != null) {
                if (templateProvider != null && templateProvider.usedFallback()) developmentLaunch.failed();
                else developmentLaunch.loaded();
            }
            forwardNativeConfiguration(owner, getResources().getConfiguration());
            queueNativeStateReplay();
        }
        @Override public void onFirstScreen() {
            if (lynxView == owner && engineSession != null && engineSession.failed()) return;
            if (lynxView == owner && !nativeDestroyed && developmentLaunch != null) developmentLaunch.firstScreen();
            if (lynxView == owner && !nativeDestroyed && templateProvider != null) templateProvider.firstScreen();
            if (startupSplash != null) startupSplash.firstScreen(owner);
            if (bundleHost != null) bundleHost.firstScreen(owner);
        }
        @Override public void onLoadFailed(String message) {
            if (BuildConfig.DEBUG && lynxView == owner) Log.e("MizarDevLaunch", boundedLaunchError(message));
            if (lynxView == owner) { retireBackGestureRegistration(); frontendLoaded = false; if (!nativeDestroyed && developmentLaunch != null) developmentLaunch.failed(); }
            if (lynxView == owner && templateProvider != null) templateProvider.failed();
            if (fallbackDevelopmentBundle(owner)) return;
            if (startupSplash != null) startupSplash.failed(owner);
            if (bundleHost != null) bundleHost.failed(owner, "load failure");
        }
        @Override public void onReceivedError(com.lynx.tasm.LynxError error) {
            if (error != null && lynxView == owner && !nativeDestroyed) {
                String message = error.getSummaryMessage();
                if (message == null || message.isEmpty()) message = "Lynx runtime error";
                if (BuildConfig.DEBUG) Log.e("MizarDevLaunch", boundedLaunchError(message));
                try { sendNativeEvent("MizarRuntimeDiagnostic", JavaOnlyMap.from(MizarLynxDiagnostics.packet(message))); }
                catch (RuntimeException ignored) { /* The original SDK/fatal handling below must remain intact. */ }
            }
            if (error != null && error.isFatal() && lynxView == owner) { retireBackGestureRegistration(); frontendLoaded = false; if (!nativeDestroyed && developmentLaunch != null) developmentLaunch.failed(); if (templateProvider != null) templateProvider.failed(); if (fallbackDevelopmentBundle(owner)) return; if (startupSplash != null) startupSplash.failed(owner); if (bundleHost != null) bundleHost.failed(owner, "fatal load error"); }
        }
        @Override public void onDestroy() { if (lynxView == owner) { retireBackGestureRegistration(); frontendLoaded = false; } }

        @Override public void onRuntimeReady() {
            if (lynxView == owner && engineSession != null && engineSession.failed()) return;
            if (lynxView == owner) queueNativeStateReplay();
        }
    }; }

    private static String boundedLaunchError(String message) {
        if (message == null || message.isEmpty()) return "Lynx bundle load failed.";
        return message.substring(0, Math.min(2048, message.length())).replaceAll("[\\x00-\\x1f\\x7f]", " ");
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setBackgroundDrawableResource(android.R.color.white);
        privacyLaunchIntent = getIntent();
        privacyPrompt = new MizarPrivacyPrompt(this);
        privacyPrompt.begin(this::startAfterPrivacy);
    }

    private void startAfterPrivacy() {
        if (privacyReleased || nativeDestroyed || isFinishing() || isDestroyed()) return;
        try { ((MizarApplication) getApplication()).initializeAfterPrivacyConsent(); }
        catch (RuntimeException | LinkageError failed) {
            new android.app.AlertDialog.Builder(this).setTitle("启动暂不可用")
                    .setMessage("原生组件初始化失败，请退出后重新启动。")
                    .setPositiveButton("退出", (dialog, which) -> finishAndRemoveTask())
                    .setOnCancelListener(dialog -> finishAndRemoveTask()).show().setCanceledOnTouchOutside(false);
            return;
        }
        privacyReleased = true;
        if (activityStarted) foldWindow.start(this, this::windowControlChanged);
        // Retain API31's actual exit view; never suspend the Lynx drawing tree.
        startupSplash = new MizarStartupSplash(this, new MizarStartupSplash.Host() {
            public LynxView current() { return lynxView; }
            public boolean foreground() { return isBundleForeground(); }
            public void previewed(LynxView view) { if (lynxView == view && !nativeDestroyed && bundleHost != null) bundleHost.preview(view); }
            public void contentReady(LynxView view) { if (lynxView == view && !nativeDestroyed && bundleHost != null) bundleHost.contentReady(view); }
            public void retry() { rebuildBundle(bundleHost == null ? null : MizarBundleUpdater.shared(MainActivity.this).readCurrentBundle()); }
            public void presented(LynxView view) {
                if (lynxView == view && !nativeDestroyed && bundleHost != null) bundleHost.presented(view);
                if (lynxView == view && !nativeDestroyed && developmentLaunch != null) developmentLaunch.presented();
                if (lynxView == view && !nativeDestroyed && templateProvider != null) templateProvider.presented();
            }
        }, privacyPrompt != null && privacyPrompt.wasPresented());
        // The system starting window owns launch branding (including pre-31).
        // Keep the live Activity neutral while Lynx prepares the custom screen.
        getWindow().setBackgroundDrawableResource(android.R.color.white);
        Intent launchIntent = privacyLaunchIntent != null ? privacyLaunchIntent : getIntent();
        MizarLocalNotifications.capture(launchIntent);
        captureAppEntry(true, launchIntent);
        privacyLaunchIntent = null;
        for (Intent pending : pendingPrivacyIntents) {
            MizarLocalNotifications.capture(pending); captureAppEntry(false, pending);
        }
        pendingPrivacyIntents.clear();
        Configuration initialConfiguration = getResources().getConfiguration();
        lastNativeFontScale = initialConfiguration.fontScale;
        lastNativeNightMode = initialConfiguration.uiMode & Configuration.UI_MODE_NIGHT_MASK;
        // The page owns safe-area padding. Native layout covers the full viewport once.
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams layout = getWindow().getAttributes();
            layout.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(layout);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        }

        final String bundleUrl;
        try {
            bundleUrl = DevBundlePolicy.select(BuildConfig.DEBUG,
                    getIntent().getStringExtra(DEV_URL_EXTRA), BuildConfig.MIZAR_DEV_URL,
                    () -> MizarDevelopmentCache.hasReady(this));
        } catch (IllegalArgumentException error) {
            TextView errorView = new TextView(this);
            errorView.setText("Mizar: " + error.getMessage());
            setContentView(errorView);
            startupSplash.dispose(); startupSplash = null;
            return;
        }

        selectedBundleURL = bundleUrl;
        if (supportsBundleUpdates() && privacyPrompt != null && privacyPrompt.wasPresented()) {
            MizarBundleUpdater.shared(this).selectLocalStartup();
        }
        developmentLaunch = MizarDevelopmentLaunch.create(BuildConfig.DEBUG, bundleUrl,
                android.os.Process.myPid(), bytes -> MizarDevelopmentLaunch.writeAndroid(getCacheDir(), bytes));
        try { lynxView = createBuilder().build(this); }
        catch (MizarEngineSession.Failure unavailable) { showEngineFailure(null, engineSession); return; }
        observeRuntimeEngine(lynxView, engineSession);
        currentStateClient = nativeStateClient(lynxView);
        lynxView.addLynxViewClient(currentStateClient);
        attachHostGeometry(lynxView);
        windowGrey = new WindowGreyLayout(this);
        windowGrey.addView(lynxView, new android.widget.FrameLayout.LayoutParams(-1, -1));
        setContentView(windowGrey);
        if (supportsBundleUpdates()) bundleHost = new MizarBundleHost(this, new MizarBundleHost.Host() {
            public LynxView current() { return lynxView; }
            public android.widget.FrameLayout root() { return windowGrey; }
            public void rebuild(byte[] bytes) { rebuildBundle(bytes); }
            public void rendered(LynxView view) { if (startupSplash != null) startupSplash.otaRendered(view); }
        });
        // All products and development URLs own a startup guard, not just OTA.
        startupSplash.begin(lynxView, windowGrey, bundleHost != null);
        lynxView.requestApplyInsets();
        renderMeasured(lynxView, null, true);
        locationForeground = activityStarted;
        // 用户在 onResume 之后同意时补发一次前台生命周期；旧包立即放行仍由系统正常调用。
        if (activityResumed) resumeAfterPrivacy();
    }

    private LynxViewBuilder createBuilder() {
        LynxViewBuilder builder = new LynxViewBuilder();
        // 当前桥节点释放尚无异步 TASM/布局消费完成的原生 ACK，list 回收已出现 freed Element* 崩溃。
        // 稳定性优先，冷启动与重建暂用 ALL_ON_UI 渲染/布局，不盲启 MULTI_THREADS 或 PART_ON_LAYOUT。
        // 后台 JS 引擎、窗口化、图片准入等优化保持不变；不是把全部 JavaScript 搬到 UI 线程。
        builder.setThreadStrategyForRendering(ThreadStrategyForRendering.ALL_ON_UI);
        engineSession = new MizarEngineSession(BuildConfig.MIZAR_JS_ENGINE);
        if (engineSession.requestsV8()) {
            // JNI_OnLoad 注册真实 V8 provider；只加载 bridge 文件不算运行时验收。
            engineSession.requireBridge(LynxEnv.inst().tryToLoadV8Bridge(false));
            builder.setLynxGroup(new LynxGroup.LynxGroupBuilder()
                    .setGroupName("mizar-v8").setID(LynxGroup.SINGNLE_GROUP)
                    .setEnableV8(true).setEnableWhiteBoard(false).build());
        }
        templateProvider = new LocalTemplateProvider(this);
        builder.setTemplateProvider(templateProvider);
        for (Behavior behavior : new XElementBehaviors().create()) {
            if (!behavior.getName().equals("input") && !behavior.getName().equals("x-input")) {
                builder.addBehavior(behavior);
            }
        }
        builder.addBehavior(MizarInput.behavior("input"));
        builder.addBehavior(MizarInput.behavior("x-input"));
        builder.addBehavior(MizarRouteSurfaceUI.behavior());
        builder.addBehavior(MizarRouteSkeletonUI.behavior());
        if (BuildConfig.MIZAR_MODULE_CAMERA) builder.addBehavior(MizarCameraUI.behavior());
        if (BuildConfig.MIZAR_MODULE_VIDEO_PLAYER) builder.addBehavior(MizarVideoUI.behavior());
        if (BuildConfig.MIZAR_MODULE_SVGA) builder.addBehavior(MizarSvgaUI.behavior());
        MizarOfficialPlugins.registerViews(builder);
        return builder;
    }
    private void observeRuntimeEngine(LynxView owner, MizarEngineSession session) {
        owner.addRuntimeLifecycleListener(new RuntimeLifecycleListener() {
            @Override public void onRuntimeAttach(long ignoredNapiEnv, String runtimeType) {
                boolean verified = session.attached(runtimeType);
                // 只记录固定引擎标识，不暴露 NAPI 指针或业务内容。
                if (verified) Log.i("MizarEngine", "requested=" + session.requested()
                        + " actual=" + session.snapshot(LynxEnv.inst().getLynxVersion()).get("backgroundEngine")
                        + " verified=true");
                else owner.post(() -> showEngineFailure(owner, session));
            }
            @Override public void onRuntimeDetach() { session.retire(); }
        });
    }
    private void showEngineFailure(LynxView owner, MizarEngineSession session) {
        if (session == null || session != engineSession || nativeDestroyed || isFinishing()
                || (owner != null && owner != lynxView)) return;
        String code = session.failureCode();
        Log.e("MizarEngine", code + " requested=" + session.requested());
        session.retire();
        retireBackGestureRegistration();
        frontendLoaded = false;
        if (developmentLaunch != null) { developmentLaunch.failed(); developmentLaunch.retire(); developmentLaunch = null; }
        if (templateProvider != null) { templateProvider.failed(); templateProvider.retire(); templateProvider = null; }
        if (startupSplash != null) { startupSplash.dispose(); startupSplash = null; }
        if (bundleHost != null) { bundleHost.dispose(); bundleHost = null; }
        LynxView failed = lynxView; lynxView = null;
        if (failed != null) {
            MizarRuntimeModule.retireBridgeHost(failed.getLynxContext());
            failed.removeCallbacks(windowChanged); failed.removeCallbacks(replayNativeState);
            failed.removeOnLayoutChangeListener(windowLayoutListener); failed.setOnApplyWindowInsetsListener(null);
            if (initialLayoutListener != null && failed.getViewTreeObserver().isAlive()) failed.getViewTreeObserver().removeOnGlobalLayoutListener(initialLayoutListener);
            if (currentStateClient != null) failed.removeLynxViewClient(currentStateClient);
            if (windowGrey != null) windowGrey.removeView(failed);
            MizarLynxKeyboardCleanup.beforeDestroy(failed);
            failed.destroy();
        }
        initialLayoutListener = null; currentStateClient = null;
        TextView error = new TextView(this);
        int padding = Math.round(24 * getResources().getDisplayMetrics().density);
        error.setPadding(padding, padding * 3, padding, padding);
        error.setText("Android JavaScript 引擎未就绪\n\n"
                + "当前基座未能启用所选引擎，已停止加载，不会静默切换到其他引擎。\n\n"
                + "请重新构建基座，或在 mizar.config.ts 中将 native.android.javascriptEngine 改为 primjs。\n\n"
                + "错误：" + code);
        setContentView(error);
    }
    private void attachHostGeometry(LynxView owner) {
        owner.addOnLayoutChangeListener(windowLayoutListener);
        owner.setOnApplyWindowInsetsListener((view, insets) -> {
            // Observe without consuming insets/padding or causing another layout pass.
            // Post once so getRootWindowInsets has the newly applied system value.
            view.removeCallbacks(windowChanged);
            view.post(windowChanged);
            return insets;
        });
    }
    private void renderMeasured(LynxView owner, byte[] bytes, boolean startup) {
        // Wait for measured host bounds; the bundle can call getWindowInfo immediately.
        initialLayoutListener = new ViewTreeObserver.OnGlobalLayoutListener() {
            @Override public void onGlobalLayout() {
                if (lynxView != owner || nativeDestroyed) { if (owner.getViewTreeObserver().isAlive()) owner.getViewTreeObserver().removeOnGlobalLayoutListener(this); return; }
                if (owner.getWidth() == 0 || owner.getHeight() == 0) return;
                owner.getViewTreeObserver().removeOnGlobalLayoutListener(this);
                initialLayoutListener = null;
                if (startup && bundleHost != null) { bundleHost.prepare(selected -> renderSelected(owner, selected)); if (startupSplash != null) startupSplash.protect(); }
                else renderSelected(owner, bytes);
            }
        };
        owner.getViewTreeObserver().addOnGlobalLayoutListener(initialLayoutListener);
    }

    private void renderSelected(LynxView owner, byte[] bytes) {
        if (lynxView != owner || nativeDestroyed || isFinishing()) return;
        if (engineSession != null && engineSession.failed()) { showEngineFailure(owner, engineSession); return; }
        MizarHostConfig hostConfig = MizarHostConfig.read(this);
        Map<String, Object> runtimeOwner = new LinkedHashMap<>();
        runtimeOwner.put("appId", hostConfig.appId);
        runtimeOwner.put("environment", hostConfig.environment);
        Map<String, Object> globals = new LinkedHashMap<>(); globals.put("mizarRuntimeOwner", runtimeOwner);
        globals.put("mizarRouteSkeleton", 1);
        // Lynx 4.2 首个曝光节点可能并发初始化观察器，遗留收不到首绘的旧监听。
        // 在主线程提交模板前为当前根节点初始化一次；监听与销毁仍由 SDK 管理。
        com.lynx.tasm.behavior.LynxContext context = owner.getLynxContext();
        if (context != null && context.getUIBody() != null && context.getExposure() == null) {
            context.initUIExposure();
        }
        owner.updateGlobalProps(com.lynx.tasm.TemplateData.fromMap(globals));
        if (bundleHost != null && !bundleHost.started(owner)) bytes = null;
        if (bytes != null) owner.renderTemplateWithBaseUrl(bytes, java.util.Collections.emptyMap(), DevBundlePolicy.ASSET_NAME);
        else owner.renderTemplateUrl(selectedBundleURL, "");
    }
    private void rebuildBundle(byte[] bytes) {
        if (nativeDestroyed || isFinishing()) return;
        if (engineSession != null) engineSession.retire();
        if (templateProvider != null) templateProvider.retire();
        retireBackGestureRegistration();
        LynxView old = lynxView; lynxView = null;
        if (old != null) {
            // SDK4.1 calls the installed card destroyLifetime cleanup. A queued
            // MizarDestroy event races JSProxy.destroy()->mArgsMap.clear().
            MizarRuntimeModule.retireBridgeHost(old.getLynxContext());
            old.removeCallbacks(windowChanged); old.removeCallbacks(replayNativeState);
            old.removeOnLayoutChangeListener(windowLayoutListener); old.setOnApplyWindowInsetsListener(null);
            if (initialLayoutListener != null && old.getViewTreeObserver().isAlive()) old.getViewTreeObserver().removeOnGlobalLayoutListener(initialLayoutListener);
            initialLayoutListener = null;
            if (currentStateClient != null) old.removeLynxViewClient(currentStateClient);
            MizarLynxKeyboardCleanup.beforeDestroy(old);
            windowGrey.removeView(old); old.destroy();
        }
        frontendLoaded = false; lastWindowSnapshot = null; lastKeyboardSnapshot = null;
        try { lynxView = createBuilder().build(this); }
        catch (MizarEngineSession.Failure unavailable) { showEngineFailure(null, engineSession); return; }
        observeRuntimeEngine(lynxView, engineSession);
        currentStateClient = nativeStateClient(lynxView);
        lynxView.addLynxViewClient(currentStateClient); attachHostGeometry(lynxView);
        windowGrey.addView(lynxView, 0, new android.widget.FrameLayout.LayoutParams(-1, -1));
        if (startupSplash != null) startupSplash.begin(lynxView, windowGrey, bundleHost != null);
        renderMeasured(lynxView, bytes, false);
    }
    private boolean fallbackDevelopmentBundle(LynxView owner) {
        if (engineSession != null && engineSession.failed()) return false;
        if (!BuildConfig.DEBUG || lynxView != owner || nativeDestroyed || developmentFallbacks >= 2
                || DevBundlePolicy.ASSET_NAME.equals(selectedBundleURL)) return false;
        developmentFallbacks++;
        String fallbackURL = DevBundlePolicy.CACHED_DEVELOPMENT.equals(selectedBundleURL)
                ? DevBundlePolicy.ASSET_NAME : DevBundlePolicy.CACHED_DEVELOPMENT;
        // Never destroy a LynxView from inside its own SDK callback.
        owner.post(() -> {
            if (lynxView != owner || nativeDestroyed || isFinishing()) return;
            if (developmentLaunch != null) developmentLaunch.retire();
            developmentLaunch = null;
            selectedBundleURL = fallbackURL;
            rebuildBundle(null);
        });
        return true;
    }
    boolean supportsBundleUpdates() { return "app".equals(BuildConfig.FLAVOR) && DevBundlePolicy.ASSET_NAME.equals(selectedBundleURL) && !MizarHostConfig.bundleBaseUrl(this).isEmpty(); }
    android.view.View ownedViewport(Object context) { return !nativeDestroyed&&lynxView!=null&&lynxView.getLynxContext()==context?lynxView:null; }
    void invokeRuntimeInfo(Object context, String json, BridgeResult.Once result) {
        if (ownedViewport(context) == null || engineSession == null || isFinishing()) {
            result.complete(BridgeResult.failure("CANCELLED", "Runtime engine owner is no longer current.")); return;
        }
        try {
            if (json == null || json.length() > 4096 || !StorageMigration.validJson(json)
                    || new org.json.JSONObject(json).length() != 0) throw new org.json.JSONException("Invalid runtime query");
            result.complete(BridgeResult.success(engineSession.snapshot(LynxEnv.inst().getLynxVersion())));
        } catch (org.json.JSONException invalid) {
            result.complete(BridgeResult.failure("INVALID_ARGUMENT", "Runtime information requires an empty object."));
        }
    }
    void invokeBundleUpdate(Object context, String action, String json, BridgeResult.Once result) { if (bundleHost == null) result.complete(BridgeResult.failure("UNSUPPORTED", "Configure the App's trusted bundle update directory first.")); else bundleHost.invoke(context, action, json, result); }
    void invokeStartupReady(Object context, String json, BridgeResult.Once result) {
        invokeStartupReceipt(context, json, result, false);
    }
    void invokeStartupPreview(Object context, String json, BridgeResult.Once result) {
        invokeStartupReceipt(context, json, result, true);
    }
    private void invokeStartupReceipt(Object context, String json, BridgeResult.Once result, boolean preview) {
        if (startupSplash == null || ownedViewport(context) != lynxView || lynxView == null || isFinishing()) { result.complete(BridgeResult.failure("CANCELLED", "Startup runtime is no longer current.")); return; }
        try {
            if (json == null || json.length() > 4096 || !StorageMigration.validJson(json) || new org.json.JSONObject(json).length() != 0) throw new org.json.JSONException("Invalid startup receipt");
            if (preview) startupSplash.frontendPreview(lynxView, result);
            else startupSplash.frontendReady(lynxView, result);
        } catch (org.json.JSONException invalid) { result.complete(BridgeResult.failure("INVALID_ARGUMENT", "Startup receipt requires an empty object.")); }
    }

    @Override
    public void onEnterAnimationComplete() {
        super.onEnterAnimationComplete();
        if (startupSplash != null) startupSplash.windowEntered();
    }

    @Override
    protected void onResume() {
        super.onResume();
        activityResumed = true;
        if (!privacyReleased) return;
        resumeAfterPrivacy();
    }

    private void resumeAfterPrivacy() {
        watchMotionPreference();
        appState.transition("foreground");
        systemPreferences.refresh();
        if (appEnterBackground && !appEnterDelivered) appEnter.resume();
        appEnterBackground = false; appEnterDelivered = false;
        nativeHidden = false;
        refreshBackGestureRegistration();
        if (bundleHost != null) bundleHost.resumed();
        if (startupSplash != null) startupSplash.foreground();
        if (enteredBackground) { enteredBackground = false; if (bundleHost != null) bundleHost.foreground(); }
        if (lynxView != null && !nativeDestroyed) {
            MizarRuntimeModule.performanceBridgeHost(lynxView.getLynxContext(),false);
            lynxView.onEnterForeground();
            emitVisibilityChanged();
            emitWindowChanged(false);
        }
    }

    @Override protected void onStart() {
        super.onStart(); activityStarted = true; locationForeground = privacyReleased;
        if (privacyReleased) foldWindow.start(this, this::windowControlChanged);
    }
    @Override protected void onStop() { foldWindow.stop(); activityStarted = false; if (!privacyReleased) { locationForeground = false; super.onStop(); return; } appState.transition("background"); appEnterBackground = true; appEnterDelivered = false; if (!isChangingConfigurations()) enteredBackground = true; locationForeground = false; MizarCameraRegistry.hostStopped(this); MizarOfficialPlugins.releaseActivity(this); if (lynxView != null) MizarRuntimeModule.backgroundBridgeHost(lynxView.getLynxContext()); super.onStop(); }
    MizarAppStateEvents appStateEvents() { return appState; }
    MizarAppEnterEvents appEnterEvents() { return appEnter; }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent); setIntent(intent);
        if (!privacyReleased) {
            // 不丢失等待同意期间的 deep link/通知；未同意时不进入插件回调。
            if (pendingPrivacyIntents.size() >= 32) pendingPrivacyIntents.remove(0);
            pendingPrivacyIntents.add(intent); return;
        }
        MizarLocalNotifications.capture(intent);
        captureAppEntry(false, intent);
        if (appEnterBackground) appEnterDelivered = true;
    }
    private void captureAppEntry(boolean launch, Intent intent) {
        String url = null, action = null, path = null; boolean complete = true;
        Map<String, Object> parameters = new LinkedHashMap<>();
        try {
            if (intent == null) { complete = false; parameters = null; }
            else {
                url = intent.getDataString(); action = intent.getAction();
                if (url != null && MizarAppEnterEvents.text(url, 8192, 8192) && intent.getData() != null) path = intent.getData().getPath();
                Bundle extras = intent.getExtras();
                if (extras != null) {
                    if (extras.size() > 64) { parameters = null; complete = false; }
                    else for (String key : extras.keySet()) {
                        try { parameters.put(key, extras.get(key)); }
                        catch (RuntimeException unreadable) { complete = false; }
                    }
                }
            }
        } catch (RuntimeException unreadable) { parameters = null; complete = false; }
        appEnter.capture(launch, url, action, path, null, parameters, complete);
    }
    MizarSystemPreferencesEvents systemPreferenceEvents() { return systemPreferences.events(); }
    boolean isLocationForeground() { return privacyReleased && locationForeground && !isFinishing() && !isDestroyed(); }
    boolean isBundleForeground() { return privacyReleased && !nativeHidden && !isFinishing() && !isDestroyed(); }
    WindowGreyLayout windowGreyLayout() { return windowGrey; }

    @Override
    protected void onPause() {
        stopMotionPreference();
        activityResumed = false;
        if (!privacyReleased) { super.onPause(); return; }
        retireBackGestureRegistration();
        appState.transition("inactive");
        nativeHidden = true;
        MizarWindowControls.background(this);
        if (bundleHost != null) bundleHost.background();
        if (startupSplash != null) startupSplash.background();
        if (lynxView != null && !nativeDestroyed) {
            MizarRuntimeModule.performanceBridgeHost(lynxView.getLynxContext(),true);
            emitVisibilityChanged();
            lynxView.onEnterBackground();
        }
        super.onPause();
    }

    @Override
    public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        if (!privacyReleased) { if (privacyPrompt != null) privacyPrompt.configurationChanged(); return; }
        systemPreferences.refresh();
        if (lynxView != null && !nativeDestroyed) {
            if (frontendLoaded) forwardNativeConfiguration(lynxView, configuration);
            // Rotation/density changes can precede the view's new measured bounds.
            lynxView.removeCallbacks(windowChanged);
            lynxView.post(windowChanged);
        }
    }

    private void forwardNativeConfiguration(LynxView owner, Configuration configuration) {
        if (lynxView != owner || nativeDestroyed) return;
        // Pinned Lynx 4.1 does not override View.onConfigurationChanged. Use
        // its actual public environment updates when opting out of recreation;
        // never recalculate font pixels or override Mizar's app-selected theme.
        float scale = configuration.fontScale;
        if (!Float.isNaN(scale) && !Float.isInfinite(scale) && scale > 0 && Float.compare(scale, lastNativeFontScale) != 0) {
            try { owner.updateFontScale(scale); lastNativeFontScale = scale; }
            catch (RuntimeException failure) { Log.w("MizarRuntime", "Native font configuration could not update."); }
        }
        int night = configuration.uiMode & Configuration.UI_MODE_NIGHT_MASK;
        if (night != lastNativeNightMode && (night == Configuration.UI_MODE_NIGHT_YES || night == Configuration.UI_MODE_NIGHT_NO)) {
            try {
                owner.updateColorScheme(night == Configuration.UI_MODE_NIGHT_YES ? com.lynx.tasm.LynxColorScheme.DARK : com.lynx.tasm.LynxColorScheme.LIGHT);
                lastNativeNightMode = night;
            } catch (RuntimeException failure) { Log.w("MizarRuntime", "Native color configuration could not update."); }
        }
    }

    private void queueNativeStateReplay() {
        if (lynxView == null || nativeDestroyed) return;
        // Initial events may precede frontend subscriptions. Re-send actual current
        // state after SDK callbacks, without manufacturing a page-ready signal.
        lynxView.removeCallbacks(replayNativeState);
        lynxView.post(replayNativeState);
    }

    private void emitVisibilityChanged() {
        if (nativeDestroyed) return;
        JavaOnlyMap visibility = new JavaOnlyMap();
        visibility.putBoolean("hidden", nativeHidden);
        sendNativeEvent("MizarVisibilityChanged", visibility);
    }

    private void emitWindowChanged(boolean replay) {
        if (lynxView == null || nativeDestroyed) return;
        WindowInsets insets = lynxView.getRootWindowInsets();
        Map<String, Object> keyboard = getKeyboardInfoSnapshot(insets);
        if (keyboard != null && (replay || !keyboard.equals(lastKeyboardSnapshot))) {
            lastKeyboardSnapshot = keyboard;
            JavaOnlyMap event = new JavaOnlyMap();
            event.putDouble("height", ((Number) keyboard.get("height")).doubleValue());
            event.putDouble("duration", 0);
            event.putBoolean("viewportResized", (Boolean) keyboard.get("viewportResized"));
            sendNativeEvent("MizarKeyboardChanged", event);
        }
        Map<String, Object> snapshot = getWindowInfoSnapshot(insets);
        int orientation = getResources().getConfiguration().orientation;
        if (snapshot == null || (!replay && snapshot.equals(lastWindowSnapshot) && orientation == lastWindowOrientation)) return;
        if (frontendLoaded) synchronizeLynxDisplay(lynxView, physicalDisplayMetrics);
        lastWindowSnapshot = snapshot;
        lastWindowOrientation = orientation;
        // JS obtains the authoritative geometry through MizarRuntime.getWindowInfo.
        sendNativeEvent("MizarWindowChanged", new JavaOnlyMap());
    }

    @SuppressWarnings("deprecation") // 与 Lynx Android 曝光系统采用同一个 Display.getRealMetrics 坐标系。
    static void synchronizeLynxDisplay(LynxView owner, android.util.DisplayMetrics physical) {
        android.view.Display display = owner.getDisplay();
        if (display == null || owner.getLynxContext() == null) return;
        display.getRealMetrics(physical);
        android.util.DisplayMetrics previous = owner.getLynxContext().getScreenMetrics();
        // 折叠时 Activity 不重建。JS 的窗口快照更新并不会刷新 Lynx 内部用于曝光的屏幕矩形。
        // 不传分栏宽度、扣过状态栏的高度或键盘视口，也不在尺寸未变时重排。
        if (previous != null && physical.widthPixels > 0 && physical.heightPixels > 0
                && (previous.widthPixels != physical.widthPixels || previous.heightPixels != physical.heightPixels)) {
            owner.updateScreenMetrics(physical.widthPixels, physical.heightPixels);
        }
    }

    void windowControlChanged() {
        if (lynxView == null || nativeDestroyed) return;
        lynxView.removeCallbacks(windowChanged);
        lynxView.post(windowChanged);
    }
    private void sendNativeEvent(String event, JavaOnlyMap payload) {
        if (lynxView == null || nativeDestroyed) return;
        try {
            LynxView owner = lynxView;
            MizarRuntimeModule.deliverHostEvent(owner.getLynxContext(), () -> owner.sendGlobalEvent(event, JavaOnlyArray.of(payload)));
        } catch (RuntimeException error) {
            // Native state is retained for initial replay. Runtime shutdown delivery
            // is best effort; it must not crash Activity lifecycle or be faked in JS.
            Log.w("MizarHost", "Native event consumer is unavailable: " + event);
        }
    }

    /** Must be read on the UI thread, where the bridge schedules this operation. */
    Map<String, Object> getWindowInfoSnapshot() {
        return lynxView == null ? null : getWindowInfoSnapshot(lynxView.getRootWindowInsets());
    }
    private Map<String, Object> getWindowInfoSnapshot(WindowInsets insets) {
        if (lynxView == null || lynxView.getWidth() == 0 || lynxView.getHeight() == 0) return null;
        double density = getResources().getDisplayMetrics().density;
        Map<String, Object> info = new LinkedHashMap<>();
        info.put("windowWidth", lynxView.getWidth() / density);
        info.put("windowHeight", lynxView.getHeight() / density);
        info.put("pixelRatio", density);
        if (reducedMotion != null) info.put("reducedMotion", reducedMotion);
        if (lightMotion != null) info.put("lightMotion", lightMotion);
        if (insets == null) {
            info.put("safeAreaInsets", null);
            return info;
        }

        int top, right, bottom, left;
        if (Build.VERSION.SDK_INT >= 30) {
            Insets safe = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            top = safe.top;
            right = safe.right;
            bottom = safe.bottom;
            left = safe.left;
            // 仅右上角确有局部遮挡且下方可用才报告；横向刘海、右侧系统导航条本身不是页面 Dock。
            DisplayCutout cutout = insets.getDisplayCutout();
            if (cutout != null && cutout.getSafeInsetRight() > 0) {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars());
                android.graphics.Rect corner = cutout.getBoundingRectRight();
                int[] offset = new int[2];
                lynxView.getLocationInWindow(offset);
                int w = lynxView.getWidth(), h = lynxView.getHeight();
                int cutLeft = corner.left - offset[0], cutRight = corner.right - offset[0], cutBottom = corner.bottom - offset[1];
                if (!corner.isEmpty() && cutLeft >= w * 0.65 && cutLeft < w && cutRight > w - 80 * density
                        && cutBottom > 0 && cutBottom <= h / 3 && bars.right == 0) {
                    Map<String, Object> dock = new LinkedHashMap<>();
                    dock.put("top", Math.max(bars.top - offset[1], cutBottom) / density);
                    dock.put("bottom", bars.bottom / density);
                    dock.put("right", 0);
                    info.put("trailingBarRegion", dock);
                }
            }
        } else {
            // Legacy systemWindowInsetBottom can include IME height; stable system-bar
            // insets do not. The viewport still uses the actual current view height.
            top = insets.getStableInsetTop();
            right = insets.getStableInsetRight();
            bottom = insets.getStableInsetBottom();
            left = insets.getStableInsetLeft();
            // Hidden legacy bars must not retain their stable padding. Normal
            // defaults are unchanged, and the display-cutout max below remains.
            int chrome = getWindow().getDecorView().getSystemUiVisibility();
            if ((chrome & View.SYSTEM_UI_FLAG_FULLSCREEN) != 0 || (getWindow().getAttributes().flags & WindowManager.LayoutParams.FLAG_FULLSCREEN) != 0) top = 0;
            if ((chrome & View.SYSTEM_UI_FLAG_HIDE_NAVIGATION) != 0) { right = 0; bottom = 0; left = 0; }
            if (Build.VERSION.SDK_INT >= 28) {
                DisplayCutout cutout = insets.getDisplayCutout();
                if (cutout != null) {
                    top = Math.max(top, cutout.getSafeInsetTop());
                    right = Math.max(right, cutout.getSafeInsetRight());
                    bottom = Math.max(bottom, cutout.getSafeInsetBottom());
                    left = Math.max(left, cutout.getSafeInsetLeft());
                }
            }
        }
        Map<String, Object> safe = new LinkedHashMap<>();
        safe.put("top", top / density);
        safe.put("right", right / density);
        safe.put("bottom", bottom / density);
        safe.put("left", left / density);
        info.put("safeAreaInsets", safe);
        foldWindow.append(info, lynxView, insets, density);
        return info;
    }

    Map<String, Object> getKeyboardInfoSnapshot() {
        return lynxView == null ? null : getKeyboardInfoSnapshot(lynxView.getRootWindowInsets());
    }
    private Map<String, Object> getKeyboardInfoSnapshot(WindowInsets insets) {
        if (Build.VERSION.SDK_INT < 30 || insets == null) return null;
        int height = insets.isVisible(WindowInsets.Type.ime()) ? insets.getInsets(WindowInsets.Type.ime()).bottom : 0;
        // 无键盘时不需要向系统查询整窗尺寸，仍保留收起时的零高度事件。
        boolean resized = height > 0 && getWindowManager().getCurrentWindowMetrics().getBounds().height()
                - lynxView.getHeight() >= height - insets.getInsets(WindowInsets.Type.systemBars()).bottom - 2;
        return MizarDeviceFragment.map("height", height / (double) getResources().getDisplayMetrics().density, "duration", 0, "viewportResized", resized);
    }

    private boolean canDispatchBack() {
        return lynxView != null && !nativeDestroyed && frontendLoaded && !nativeHidden && !isFinishing();
    }

    private void refreshBackGestureRegistration() {
        if (backGestureRegistration != null || !canDispatchBack()) return;
        LynxView owner = lynxView;
        backGestureRegistration = MizarBackGestureDispatcher.register(this, backGestureEvents,
                () -> lynxView == owner && canDispatchBack());
    }

    private void retireBackGestureRegistration() {
        if (backGestureRegistration == null) return;
        MizarBackGestureDispatcher.Registration registration = backGestureRegistration;
        backGestureRegistration = null;
        registration.close();
    }

    @Override public void onBackPressed() {
        if (!privacyReleased) { if (privacyPrompt != null) privacyPrompt.refuse(); else finishAndRemoveTask(); return; }
        if (canDispatchBack()) backGestureEvents.invokeLegacy(backGestureRegistration != null);
        else super.onBackPressed();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (!privacyReleased) return;
        MizarOfficialPlugins.permissionResult(this, requestCode, permissions, grantResults);
    }

    @Override
    protected void onDestroy() {
        foldWindow.stop();
        stopMotionPreference();
        if (privacyPrompt != null) privacyPrompt.dispose(); privacyPrompt = null;
        privacyLaunchIntent = null; pendingPrivacyIntents.clear();
        if (!privacyReleased) {
            nativeDestroyed = true; appState.retire(); systemPreferences.close(); appEnter.retire();
            super.onDestroy(); return;
        }
        if (engineSession != null) engineSession.retire();
        MizarOfficialPlugins.releaseActivity(this);
        retireBackGestureRegistration();
        if (startupSplash != null) startupSplash.dispose(); startupSplash = null;
        if (developmentLaunch != null) developmentLaunch.retire(); developmentLaunch = null;
        if (templateProvider != null) templateProvider.retire(); templateProvider = null;
        MizarWindowControls.retire(this);
        appState.retire();
        systemPreferences.close();
        appEnter.retire();
        if (bundleHost != null) bundleHost.dispose(); bundleHost = null;
        MizarCameraRegistry.hostStopped(this);
        frontendLoaded = false;
        if (lynxView != null) {
            // Retire this exact SDK context before destroying it. JS performs
            // its real cleanup through the pinned card destroyLifetime hook;
            // native owned I/O/media cleanup also starts independently here.
            MizarRuntimeModule.retireBridgeHost(lynxView.getLynxContext());
            nativeDestroyed = true;
            lynxView.removeCallbacks(windowChanged);
            lynxView.removeCallbacks(replayNativeState);
            lynxView.removeOnLayoutChangeListener(windowLayoutListener);
            lynxView.setOnApplyWindowInsetsListener(null);
            if (currentStateClient != null) lynxView.removeLynxViewClient(currentStateClient);
            if (initialLayoutListener != null && lynxView.getViewTreeObserver().isAlive()) {
                lynxView.getViewTreeObserver().removeOnGlobalLayoutListener(initialLayoutListener);
            }
            initialLayoutListener = null;
            lastWindowSnapshot = null;
            MizarLynxKeyboardCleanup.beforeDestroy(lynxView);
            lynxView.destroy();
            lynxView = null;
        }
        nativeDestroyed = true;
        super.onDestroy();
    }
}
