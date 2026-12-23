package org.mizar.playground;

import android.content.ComponentCallbacks2;
import com.facebook.common.memory.MemoryTrimType;
import com.facebook.common.memory.MemoryTrimmable;
import com.facebook.common.memory.MemoryTrimmableRegistry;
import com.lynx.base.memory.MemoryPressureLevel;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * 将系统内存压力交给 Fresco 自己的缓存/池回收策略处理。
 * 常态前台与轻度压力保留已解码图片，不清磁盘缓存，不触碰业务数据。
 */
final class MizarMemoryTrimRegistry implements MemoryTrimmableRegistry {
    private final CopyOnWriteArrayList<MemoryTrimmable> trimmables = new CopyOnWriteArrayList<>();

    @Override
    public void registerMemoryTrimmable(MemoryTrimmable trimmable) {
        if (trimmable != null) trimmables.addIfAbsent(trimmable);
    }

    @Override
    public void unregisterMemoryTrimmable(MemoryTrimmable trimmable) {
        trimmables.remove(trimmable);
    }

    boolean onTrimMemory(int level) {
        MemoryTrimType type = trimTypeFor(level);
        if (type == null) return false;
        trim(type);
        return true;
    }

    void trim(MemoryTrimType type) {
        for (MemoryTrimmable trimmable : trimmables) trimmable.trim(type);
    }

    int registeredCount() {
        return trimmables.size();
    }

    static MemoryTrimType trimTypeFor(int level) {
        if (level >= ComponentCallbacks2.TRIM_MEMORY_MODERATE) {
            // Fresco 的 NativeMemoryCacheTrimStrategy 识别此后台压力类型。
            return MemoryTrimType.OnSystemLowMemoryWhileAppInBackgroundLowSeverity;
        }
        if (level >= ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) {
            return MemoryTrimType.OnAppBackgrounded;
        }
        if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL) {
            return MemoryTrimType.OnSystemMemoryCriticallyLowWhileAppInForeground;
        }
        if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) {
            return MemoryTrimType.OnSystemLowMemoryWhileAppInForeground;
        }
        return null;
    }

    static int lynxPressureFor(int level) {
        if (level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL
                || level >= ComponentCallbacks2.TRIM_MEMORY_COMPLETE) return MemoryPressureLevel.CRITICAL;
        if (level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW
                || level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND) return MemoryPressureLevel.MODERATE;
        return MemoryPressureLevel.NONE;
    }
}
