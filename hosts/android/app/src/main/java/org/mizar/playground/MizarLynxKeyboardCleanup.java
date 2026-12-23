package org.mizar.playground;

import android.os.Build;
import android.util.Log;
import com.lynx.tasm.LynxView;
import com.lynx.tasm.behavior.KeyboardEvent;
import java.lang.reflect.Field;
import java.lang.reflect.Method;

/** Compatibility for Lynx 4.2: XElement registers IME insets callbacks at layout,
 * but LynxView.destroy() calls stop() only if an input ever started monitoring.
 * The static dispatcher otherwise keeps the orphaned window via its own key. */
final class MizarLynxKeyboardCleanup {
    private MizarLynxKeyboardCleanup() {}

    static void beforeDestroy(LynxView owner) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        try {
            KeyboardEvent event = owner.getKeyboardEvent();
            if (event == null || event.isStart()) return;
            // The public stop() also ignores an unstarted event. Retire only this
            // event's context; never start a monitor dialog or clear a shared map.
            Field field = KeyboardEvent.class.getDeclaredField("mKeyboardAvoidingContext");
            field.setAccessible(true);
            Object context = field.get(event);
            if (context == null) return;
            Method stop = field.getType().getDeclaredMethod("stop");
            stop.setAccessible(true);
            stop.invoke(context);
        } catch (ReflectiveOperationException | RuntimeException | LinkageError incompatible) {
            Log.w("MizarRuntime", "Lynx IME layout cleanup unavailable; keeping SDK destroy.");
        }
    }
}
