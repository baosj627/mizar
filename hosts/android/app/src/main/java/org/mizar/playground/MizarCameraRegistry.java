package org.mizar.playground;

import android.app.Activity;
import com.lynx.tasm.behavior.LynxContext;
import org.json.*;
import java.util.*;

/** Main-thread-only native camera lookup, scoped to the actual Lynx renderer and its runtime. */
final class MizarCameraRegistry {
    static final List<String> OPERATIONS = new ArrayList<>(Arrays.asList("startCameraPreview", "stopCameraPreview", "takeCameraPhoto"));
    static { OPERATIONS.addAll(MizarCameraEngine.OPERATIONS); }
    private static final ScopedCameraRegistry<LynxContext, Object, MizarCameraView> VIEWS = new ScopedCameraRegistry<>();
    static boolean claim(LynxContext context, Object runtime) { return VIEWS.claim(context, runtime); }
    static boolean register(LynxContext context, String token, MizarCameraView view) { return VIEWS.register(context, token, view); }
    static void remove(LynxContext context, String token, MizarCameraView view) { VIEWS.remove(context, token, view); }
    static void dispose(LynxContext context, Object runtime) {
        for (MizarCameraView view : VIEWS.close(context, runtime)) view.destroyCamera();
    }
    static void hostStopped(Activity host) {
        for (MizarCameraView view : VIEWS.all()) if (view.host() == host) view.background();
    }
    static void invoke(LynxContext context, Object runtime, MizarDeviceFragment files, String action, String json, BridgeResult.Once done) {
        try {
            if (json == null || json.length() > 4096 || !StorageMigration.validJson(json)) throw new JSONException("Invalid JSON");
            JSONObject object = new JSONObject(json); Map<String, Object> args = new LinkedHashMap<>();
            Iterator<String> keys = object.keys(); while (keys.hasNext()) { String key = keys.next(); args.put(key, object.opt(key)); }
            if(MizarCameraEngine.handles(action)) {
                MizarCameraEngine.Arguments request=MizarCameraEngine.arguments(action,args);
                MizarCameraView view=VIEWS.resolve(context,runtime,request.viewId);
                if(view==null){done.complete(BridgeResult.failure("NOT_INITIALIZED","Camera view is not registered in this runtime."));return;}
                view.control(request,files,done);return;
            }
            CameraPreviewPolicy.Arguments request = CameraPreviewPolicy.arguments(action, args);
            boolean stopping = "stopCameraPreview".equals(action);
            MizarCameraView view = stopping ? VIEWS.resolveForStop(context, runtime, request.viewId) : VIEWS.resolve(context, runtime, request.viewId);
            // destroyCamera keeps a pending view mapped until real cleanup. A
            // missing stop target therefore owns no preview in this exact scope.
            if (view == null) {
                done.complete(stopping ? BridgeResult.success(MizarDeviceFragment.map("stopped", true))
                        : BridgeResult.failure("NOT_INITIALIZED", "Camera view is not registered in this runtime.")); return;
            }
            if ("startCameraPreview".equals(action)) view.start(request, files, done);
            else if ("stopCameraPreview".equals(action)) view.stop(request.sessionId, done);
            else view.takePhoto(request, done);
        } catch (CameraPreviewPolicy.Failure invalid) { done.complete(BridgeResult.failure(invalid.code, invalid.getMessage())); }
        catch (JSONException invalid) { done.complete(BridgeResult.failure("INVALID_ARGUMENT", "Camera arguments must be a bounded JSON object.")); }
        catch (RuntimeException error) { done.complete(BridgeResult.failure("SYSTEM_ERROR", "Camera operation could not complete.")); }
    }
}
