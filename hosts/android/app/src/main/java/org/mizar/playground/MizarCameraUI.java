package org.mizar.playground;

import android.content.Context;
import com.lynx.tasm.behavior.Behavior;
import com.lynx.tasm.behavior.LynxContext;
import com.lynx.tasm.behavior.StylesDiffMap;
import com.lynx.tasm.behavior.ui.LynxUI;
import com.lynx.tasm.event.LynxCustomEvent;
import java.util.Map;

/** Native embedded camera. Adapted from MizarCameraUI's LynxUI/event registration pattern. */
public final class MizarCameraUI extends LynxUI<MizarCameraView> {
    MizarCameraUI(LynxContext context) {
        super(context);
        mView.setScope(context, detail -> {
            LynxCustomEvent event = new LynxCustomEvent(getSign(), "camerastate");
            for (Map.Entry<String, Object> entry : detail.entrySet()) event.addDetail(entry.getKey(), entry.getValue());
            try { getLynxContext().getEventEmitter().sendCustomEvent(event); } catch (RuntimeException ignored) { /* A detached renderer is not a live consumer. */ }
        });
    }
    @Override protected MizarCameraView createView(Context context) { return new MizarCameraView(context); }
    @Override public void updatePropertiesInterval(StylesDiffMap props) {
        super.updatePropertiesInterval(props);
        if (props != null && props.hasKey("camera-token")) {
            try { mView.setToken(props.isNull("camera-token") ? null : props.getString("camera-token")); }
            catch (RuntimeException invalid) { mView.invalidToken(); }
        }
    }
    @Override public void destroy() { mView.destroyCamera(); super.destroy(); }
    static Behavior behavior() {
        return new Behavior("mizar-camera", false) {
            @Override public LynxUI createUI(LynxContext context) { return new MizarCameraUI(context); }
        };
    }
}
