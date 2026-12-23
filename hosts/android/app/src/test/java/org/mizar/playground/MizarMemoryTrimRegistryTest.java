package org.mizar.playground;

import static org.junit.Assert.*;

import android.content.ComponentCallbacks2;
import com.facebook.common.memory.MemoryTrimType;
import com.facebook.common.memory.MemoryTrimmable;
import com.lynx.base.memory.MemoryPressureLevel;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;

public class MizarMemoryTrimRegistryTest {
    @Test
    public void mapsSystemPressureToFrescoPolicyWithoutTrimmingHealthyForeground() {
        assertNull(MizarMemoryTrimRegistry.trimTypeFor(0));
        assertNull(MizarMemoryTrimRegistry.trimTypeFor(ComponentCallbacks2.TRIM_MEMORY_RUNNING_MODERATE));
        assertEquals(MemoryTrimType.OnSystemLowMemoryWhileAppInForeground,
                MizarMemoryTrimRegistry.trimTypeFor(ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW));
        assertEquals(MemoryTrimType.OnSystemMemoryCriticallyLowWhileAppInForeground,
                MizarMemoryTrimRegistry.trimTypeFor(ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL));
        assertEquals(MemoryTrimType.OnAppBackgrounded,
                MizarMemoryTrimRegistry.trimTypeFor(ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN));
        assertEquals(MemoryTrimType.OnAppBackgrounded,
                MizarMemoryTrimRegistry.trimTypeFor(ComponentCallbacks2.TRIM_MEMORY_BACKGROUND));
        assertEquals(MemoryTrimType.OnSystemLowMemoryWhileAppInBackgroundLowSeverity,
                MizarMemoryTrimRegistry.trimTypeFor(ComponentCallbacks2.TRIM_MEMORY_MODERATE));
        assertEquals(MemoryTrimType.OnSystemLowMemoryWhileAppInBackgroundLowSeverity,
                MizarMemoryTrimRegistry.trimTypeFor(ComponentCallbacks2.TRIM_MEMORY_COMPLETE));
    }

    @Test
    public void mapsLynxPressureWithoutClearingEngineCachesOnNormalBackground() {
        assertEquals(MemoryPressureLevel.NONE, MizarMemoryTrimRegistry.lynxPressureFor(0));
        assertEquals(MemoryPressureLevel.NONE,
                MizarMemoryTrimRegistry.lynxPressureFor(ComponentCallbacks2.TRIM_MEMORY_RUNNING_MODERATE));
        assertEquals(MemoryPressureLevel.MODERATE,
                MizarMemoryTrimRegistry.lynxPressureFor(ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW));
        assertEquals(MemoryPressureLevel.CRITICAL,
                MizarMemoryTrimRegistry.lynxPressureFor(ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL));
        assertEquals(MemoryPressureLevel.NONE,
                MizarMemoryTrimRegistry.lynxPressureFor(ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN));
        assertEquals(MemoryPressureLevel.MODERATE,
                MizarMemoryTrimRegistry.lynxPressureFor(ComponentCallbacks2.TRIM_MEMORY_BACKGROUND));
        assertEquals(MemoryPressureLevel.MODERATE,
                MizarMemoryTrimRegistry.lynxPressureFor(ComponentCallbacks2.TRIM_MEMORY_MODERATE));
        assertEquals(MemoryPressureLevel.CRITICAL,
                MizarMemoryTrimRegistry.lynxPressureFor(ComponentCallbacks2.TRIM_MEMORY_COMPLETE));
    }

    @Test
    public void trimsRegisteredCachesOnceAndStopsAfterUnregister() {
        MizarMemoryTrimRegistry registry = new MizarMemoryTrimRegistry();
        List<MemoryTrimType> bitmapTrims = new ArrayList<>(), poolTrims = new ArrayList<>();
        MemoryTrimmable bitmap = bitmapTrims::add, pool = poolTrims::add;
        registry.registerMemoryTrimmable(bitmap);
        registry.registerMemoryTrimmable(bitmap);
        registry.registerMemoryTrimmable(pool);
        registry.registerMemoryTrimmable(null);
        assertEquals(2, registry.registeredCount());
        assertFalse(registry.onTrimMemory(ComponentCallbacks2.TRIM_MEMORY_RUNNING_MODERATE));
        assertTrue(bitmapTrims.isEmpty());
        assertTrue(poolTrims.isEmpty());
        assertTrue(registry.onTrimMemory(ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL));
        assertEquals(1, bitmapTrims.size());
        assertEquals(MemoryTrimType.OnSystemMemoryCriticallyLowWhileAppInForeground, poolTrims.get(0));
        registry.unregisterMemoryTrimmable(pool);
        registry.onTrimMemory(ComponentCallbacks2.TRIM_MEMORY_COMPLETE);
        assertEquals(2, bitmapTrims.size());
        assertEquals(1, poolTrims.size());
    }

    @Test
    public void lowMemoryAndRegistrationChangesDuringTrimAreSafe() {
        MizarMemoryTrimRegistry registry = new MizarMemoryTrimRegistry();
        List<MemoryTrimType> recorded = new ArrayList<>();
        MemoryTrimmable nextCache = recorded::add;
        MemoryTrimmable firstCache = new MemoryTrimmable() {
            @Override public void trim(MemoryTrimType type) {
                recorded.add(type);
                registry.unregisterMemoryTrimmable(this);
                registry.registerMemoryTrimmable(nextCache);
            }
        };
        registry.registerMemoryTrimmable(firstCache);
        registry.trim(MemoryTrimType.OnSystemMemoryCriticallyLowWhileAppInForeground);
        assertEquals(1, recorded.size());
        assertEquals(1, registry.registeredCount());
        registry.trim(MemoryTrimType.OnSystemMemoryCriticallyLowWhileAppInForeground);
        assertEquals(2, recorded.size());
        assertEquals(MemoryTrimType.OnSystemMemoryCriticallyLowWhileAppInForeground, recorded.get(1));
    }
}
