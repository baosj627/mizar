package org.mizar.playground;

import android.app.Application;
import com.facebook.drawee.backends.pipeline.Fresco;
import com.facebook.imagepipeline.core.ImagePipelineConfig;
import com.facebook.imagepipeline.memory.PoolConfig;
import com.facebook.imagepipeline.memory.PoolFactory;
import com.facebook.common.memory.MemoryTrimType;
import com.lynx.base.memory.MemoryPressureLevel;
import com.lynx.service.image.LynxImageService;
import com.lynx.service.log.LynxLogService;
import com.lynx.tasm.LynxEnv;
import com.lynx.tasm.base.LLog;
import com.lynx.tasm.service.ILynxTrailService;
import com.lynx.tasm.service.LynxServiceCenter;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

public final class MizarApplication extends Application {
    // 只响应系统内存压力/应用退后台，不在切页或图片加载时清理缓存。
    private MizarMemoryTrimRegistry memoryTrimRegistry;
    private boolean runtimeInitialized, runtimeInitializationStarted;

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (!runtimeInitialized) return;
        memoryTrimRegistry.onTrimMemory(level);
        int pressure = MizarMemoryTrimRegistry.lynxPressureFor(level);
        if (pressure != MemoryPressureLevel.NONE) LynxEnv.inst().trimMemory(pressure);
    }

    @Override
    public void onLowMemory() {
        super.onLowMemory();
        if (!runtimeInitialized) return;
        memoryTrimRegistry.trim(MemoryTrimType.OnSystemMemoryCriticallyLowWhileAppInForeground);
        LynxEnv.inst().trimMemory(MemoryPressureLevel.CRITICAL);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        // 同意前只保留系统 Application 生命周期，不初始化业务引擎、图片或插件。
    }

    synchronized void initializeAfterPrivacyConsent() {
        if (runtimeInitialized) return;
        if (runtimeInitializationStarted || !MizarPrivacyConfig.allowed(this))
            throw new IllegalStateException("原生引擎尚未获得隐私同意或已初始化失败");
        runtimeInitializationStarted = true;
        MizarPrivacyInitializers.initialize(this);
        memoryTrimRegistry = new MizarMemoryTrimRegistry();
        // Lynx's official image service needs its Fresco pipeline before the
        // engine initializes, including locally embedded PNG/data URI images.
        PoolFactory imagePool = new PoolFactory(PoolConfig.newBuilder()
                .setMemoryTrimmableRegistry(memoryTrimRegistry).build());
        Fresco.initialize(this, ImagePipelineConfig.newBuilder(this)
                .setPoolFactory(imagePool).setMemoryTrimmableRegistry(memoryTrimRegistry).build());
        LynxServiceCenter.inst().registerService(LynxImageService.getInstance());
        LynxServiceCenter.inst().registerService(MizarLynxHttpService.create());
        LynxServiceCenter.inst().registerService(LynxLogService.INSTANCE);
        if (!LynxServiceCenter.inst().hasService(ILynxTrailService.class)) {
            LynxServiceCenter.inst().registerService(new MizarRuntimeFlags());
        }
        LynxEnv.inst().init(this, null, null, null);
        // Release 不为每次触摸、模块调用和 UI 提交生成 Info 日志，保留告警与错误。
        if (!BuildConfig.DEBUG && LLog.getMinimumLoggingLevel() < LLog.WARN) {
            LLog.setMinimumLoggingLevel(LLog.WARN);
        }
        LynxEnv.inst().registerModule("MizarRuntime", MizarRuntimeModule.class);
        MizarOfficialPlugins.registerModules();
        runtimeInitialized = true;
        if (BuildConfig.DEBUG) MizarDebugMemory.start(this);
    }

    // 保留宿主自己的 Trail；仅在无外部实现时提供框架默认值。
    private static final class MizarRuntimeFlags implements ILynxTrailService {
        private static final Map<String, Object> VALUES;
        static {
            Map<String, Object> flags = new HashMap<>();
            flags.put("fix_list_callback_leak", "true");
            // 4.3.0：节点移除后的延迟外存上报会在 VM 调用之外触发 ROS 全堆扫栈。
            // 关掉该额外路径；不影响 VM 自身回收、Fresco 和系统 trimMemory。
            flags.put("enable_fiber_element_memory_report", "false");
            // 旧热更新模板可能没有 disableQuickTracingGC；构造 QuickContext 时也走 RC。
            flags.put("DISABLE_TRACING_GC", "true");
            // Mizar 的 Android 模板采用引用计数，不能复用默认预建的 5 个跟踪式 LepusNG 上下文。
            // 只关闭预热；旧模板仍可按需创建上下文，不影响后台 V8。
            flags.put("global_quick_context_pool_size", "0");
            VALUES = Collections.unmodifiableMap(flags);
        }

        @Override public String stringValueForTrailKey(String key) {
            return (String) VALUES.get(key);
        }

        @Override public Object objectValueForTrailKey(String key) {
            return stringValueForTrailKey(key);
        }

        @Override public Map<String, Object> getAllValues() {
            return VALUES;
        }
    }
}
