package org.mizar.playground;

import android.app.Application;
import android.content.Context;
import com.facebook.drawee.backends.pipeline.Fresco;
import com.lynx.service.image.LynxImageService;
import com.lynx.react.bridge.JavaOnlyArray;
import com.lynx.react.bridge.JavaOnlyMap;
import com.lynx.tasm.LynxEnv;
import com.lynx.tasm.LynxError;
import com.lynx.tasm.LynxView;
import com.lynx.tasm.LynxViewBuilder;
import com.lynx.tasm.LynxViewClient;
import com.lynx.tasm.TemplateData;
import com.lynx.tasm.ThreadStrategyForRendering;
import com.lynx.tasm.behavior.LynxIntersectionObserver;
import com.lynx.tasm.behavior.ui.LynxBaseUI;
import com.lynx.tasm.service.LynxServiceCenter;
import java.io.File;
import java.io.FileInputStream;
import java.lang.reflect.Field;
import java.util.Collection;
import java.util.ArrayDeque;
import java.util.Collections;
import java.util.Map;
import org.json.JSONObject;
import org.json.JSONArray;

/** Debug-only real SDK observer fixture. Reflection is measurement only, never production control. */
final class RouteIntersectionAuditScene {
    final LynxView root;
    boolean loaded;
    private boolean stopped;
    String error = "";
    RouteIntersectionAuditScene(Context context, String bundleFile) throws Exception {
        File file = new File(bundleFile);
        if (!file.isAbsolute() || !file.isFile() || file.length() < 16 || file.length() > 4 * 1024 * 1024)
            throw new IllegalArgumentException("Expected bounded compiled intersection audit bundle");
        byte[] bytes;
        try (FileInputStream input = new FileInputStream(file)) { bytes = input.readAllBytes(); }
        Application application = (Application) context.getApplicationContext();
        // This isolated Debug activity does not enter MainActivity's runtime
        // setup. Honour existing consent, but never create it or initialize
        // business plugins, HTTP services, accounts, or the Mizar bridge.
        if (!MizarPrivacyConfig.allowed(application))
            throw new IllegalStateException("Intersection audit requires existing privacy consent");
        if (!Fresco.hasBeenInitialized()) Fresco.initialize(application);
        LynxServiceCenter.inst().registerService(LynxImageService.getInstance());
        // The SDK guarantees an asynchronous main-thread completion callback.
        // Loading before it completes can fail with SDK 10202 on a fresh process.
        LynxEnv.inst().init(application, null, null, null, null, () -> renderWhenReady(bytes));
        LynxViewBuilder builder = new LynxViewBuilder();
        builder.setThreadStrategyForRendering(ThreadStrategyForRendering.ALL_ON_UI);
        root = builder.build(context);
        root.addLynxViewClient(new LynxViewClient() {
            @Override public void onLoadSuccess() { loaded = true; }
            @Override public void onReceivedError(LynxError value) { error = "SDK error " + value.getErrorCode(); }
        });
    }
    private void renderWhenReady(byte[] bytes) {
        if (!stopped) root.renderTemplate(bytes, TemplateData.fromMap(Collections.emptyMap()));
    }
    void stage(int stage) {
        JavaOnlyMap value = new JavaOnlyMap(); value.putInt("stage", stage);
        JavaOnlyArray args = new JavaOnlyArray(); args.pushMap(value);
        root.sendGlobalEvent("mizar:audit:intersection", args);
    }
    JSONObject snapshot() throws Exception {
        JSONObject value = new JSONObject();
        value.put("loaded", loaded); value.put("error", error);
        value.put("newIntersection", root.getLynxContext().getEnableNewIntersectionObserver());
        Object manager = root.getLynxContext().getIntersectionObserverManager();
        value.put("observers", size(manager, "mObservers"));
        value.put("observerTargets", observerTargets(manager));
        Object exposure = root.getLynxContext().getExposure();
        value.put("exposureTargets", exposure == null ? 0 : size(exposure, "mExposureDetailMap"));
        LynxBaseUI image = root.findUIByIdSelector("audit-image");
        value.put("imageIdentity", image == null ? 0 : System.identityHashCode(image));
        value.put("imageHasLayoutchange", image != null && image.getEvents() != null
            && image.getEvents().containsKey("layoutchange"));
        value.put("imageHasIntersection", image != null && image.getEvents() != null
            && image.getEvents().containsKey("intersection"));
        LynxBaseUI activeImage = findActiveImage();
        value.put("imageInActiveTree", activeImage != null);
        value.put("imageActiveIdentity", activeImage == null ? 0 : System.identityHashCode(activeImage));
        value.put("imageFlatten", image != null && image.isFlatten());
        value.put("imageHeight", image == null ? 0 : image.getHeight());
        LynxBaseUI status = root.findUIByIdSelector("audit-status");
        if (status != null && status.getAccessibilityLabel() != null)
            value.put("js", new JSONObject(status.getAccessibilityLabel().toString()));
        return value;
    }
    private LynxBaseUI findActiveImage() {
        // 全局mUIHolder可能暂留已detach、等待安全释放的UI；不能把它误判成活动树节点。
        ArrayDeque<LynxBaseUI> pending = new ArrayDeque<>();
        LynxBaseUI body = root.getLynxContext().getLynxUIOwner().getRootUI();
        if (body != null) pending.add(body);
        int visited = 0;
        while (!pending.isEmpty() && visited++ < 512) {
            LynxBaseUI ui = pending.removeFirst();
            if ("audit-image".equals(ui.getIdSelector())) return ui;
            pending.addAll(ui.getChildren());
        }
        return null;
    }
    private boolean inActiveTree(LynxBaseUI target) {
        if (target == null) return false;
        ArrayDeque<LynxBaseUI> pending = new ArrayDeque<>();
        LynxBaseUI body = root.getLynxContext().getLynxUIOwner().getRootUI();
        if (body != null) pending.add(body);
        int visited = 0;
        while (!pending.isEmpty() && visited++ < 512) {
            LynxBaseUI ui = pending.removeFirst();
            if (ui == target) return true;
            pending.addAll(ui.getChildren());
        }
        return false;
    }
    private JSONArray observerTargets(Object manager) throws Exception {
        JSONArray result = new JSONArray();
        if (manager == null) return result;
        Field field = manager.getClass().getDeclaredField("mObservers");
        field.setAccessible(true);
        int count = 0;
        for (Object value : (Collection<?>) field.get(manager)) {
            if (count++ >= 32) throw new IllegalStateException("Unexpected audit observer count");
            LynxIntersectionObserver observer = (LynxIntersectionObserver) value;
            LynxBaseUI target = observer.getAttachedUI();
            JSONObject entry = new JSONObject();
            entry.put("observerIdentity", System.identityHashCode(observer));
            entry.put("targetIdentity", target == null ? 0 : System.identityHashCode(target));
            entry.put("targetSign", target == null ? -1 : target.getSign());
            // Report only the known isolated fixture ID, never arbitrary page values.
            entry.put("targetId", target != null && "audit-image".equals(target.getIdSelector())
                ? "audit-image" : "(other)");
            entry.put("targetActive", inActiveTree(target));
            result.put(entry);
        }
        return result;
    }
    private static int size(Object object, String field) throws Exception {
        if (object == null) return 0;
        Field f = object.getClass().getDeclaredField(field); f.setAccessible(true);
        Object values = f.get(object);
        return values instanceof Collection ? ((Collection<?>) values).size() : ((Map<?, ?>) values).size();
    }
    void stop() { stopped = true; root.destroy(); }
}
