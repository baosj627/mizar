package org.mizar.playground;

import android.app.Application;

/** 正式版不包含内存采集入口、目录监视或任何诊断 I/O。 */
final class MizarDebugMemory {
    static void start(Application ignored) {}
}
