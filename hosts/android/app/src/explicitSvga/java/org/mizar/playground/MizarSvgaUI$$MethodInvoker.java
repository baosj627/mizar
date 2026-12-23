package org.mizar.playground;
import com.lynx.react.bridge.Callback;
import com.lynx.react.bridge.ReadableMap;
import com.lynx.tasm.behavior.utils.LynxUIMethodInvoker;
/** Current-SDK registration for builds without the optional Lynx processor. */
public final class MizarSvgaUI$$MethodInvoker implements LynxUIMethodInvoker<MizarSvgaUI> {
    @Override public void invoke(MizarSvgaUI ui, String method, ReadableMap args, Callback callback) {
        if ("mizarSvga".equals(method)) ui.mizarSvga(args, callback);
        else callback.invoke(3, "Unknown SVGA view method");
    }
}
