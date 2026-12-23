package org.mizar.playground;

import android.app.Activity;
import com.lynx.tasm.LynxViewBuilder;

/** Native extensions are registered explicitly by the host, never by an untrusted page. */
final class MizarOfficialPlugins {
    private MizarOfficialPlugins() {}

    interface Plugin {
        default void registerModules() {}
        default void registerViews(LynxViewBuilder builder) {}
        default void permissionResult(Activity activity, int requestCode, String[] permissions, int[] grants) {}
        default void releaseActivity(Activity activity) {}
    }

    private static final Plugin[] PLUGINS = {};

    static void registerModules() {
        for (Plugin plugin : PLUGINS) plugin.registerModules();
    }
    static void registerViews(LynxViewBuilder builder) {
        for (Plugin plugin : PLUGINS) plugin.registerViews(builder);
    }
    static void permissionResult(Activity activity, int requestCode, String[] permissions, int[] grants) {
        for (Plugin plugin : PLUGINS) plugin.permissionResult(activity, requestCode, permissions, grants);
    }
    static void releaseActivity(Activity activity) {
        for (Plugin plugin : PLUGINS) plugin.releaseActivity(activity);
    }
}
