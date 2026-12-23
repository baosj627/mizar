package org.mizar.playground;

import android.content.Context;
import java.lang.reflect.InvocationTargetException;

/** 固定、已审计的可选 SDK 延迟入口。新接入 SDK 必须单独审查其 manifest 自动启动行为。 */
final class MizarPrivacyInitializers {
    private MizarPrivacyInitializers() {}
    static void initialize(Context context) {
        if (!MizarPrivacyConfig.allowed(context)) throw new IllegalStateException("隐私同意尚未完成");
        // ProcessLifecycle/ProfileInstaller 是允许的纯本地基础启动；Emoji 字体加载推迟到这里。
        try {
            Class<?> emoji = Class.forName("androidx.emoji2.text.EmojiCompatInitializer", false, context.getClassLoader());
            Class<?> initializer = Class.forName("androidx.startup.AppInitializer", false, context.getClassLoader());
            Object owner = initializer.getMethod("getInstance", Context.class).invoke(null, context);
            initializer.getMethod("initializeComponent", Class.class).invoke(owner, emoji);
        } catch (ClassNotFoundException absent) {
            // 产品未包含此可选组件，不引入新依赖。
        } catch (ReflectiveOperationException failed) { throw failure(failed); }
    }
    private static IllegalStateException failure(ReflectiveOperationException error) {
        Throwable cause = error instanceof InvocationTargetException ? ((InvocationTargetException) error).getTargetException() : error;
        return new IllegalStateException("隐私同意后的原生组件初始化失败", cause);
    }
}
