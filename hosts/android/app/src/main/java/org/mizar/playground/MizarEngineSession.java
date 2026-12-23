package org.mizar.playground;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/** 每个 LynxView 独立的引擎证据；加载成功或构建配置都不冒充实际运行时。 */
final class MizarEngineSession {
    static final class Failure extends IllegalStateException {
        final String code;
        Failure(String code) { super(code); this.code = code; }
    }

    private final String requested;
    private String actual = "unknown";
    private boolean retired;
    private String failure;

    MizarEngineSession(String requested) {
        if (!"primjs".equals(requested) && !"v8".equals(requested)) {
            throw new IllegalArgumentException("Android JavaScript engine must be primjs or v8");
        }
        this.requested = requested;
    }

    String requested() { return requested; }
    boolean requestsV8() { return "v8".equals(requested); }

    synchronized void requireBridge(boolean loaded) {
        if (retired || failure != null) throw new Failure("MIZAR_ENGINE_SESSION_CLOSED");
        if (requestsV8() && !loaded) {
            failure = "MIZAR_ENGINE_LOAD_FAILED";
            throw new Failure(failure);
        }
    }

    /** 只接受 Lynx RuntimeLifecycleListener 给出的固定类型，不接收业务上报。 */
    synchronized boolean attached(String sdkRuntimeType) {
        if (retired || failure != null) return false;
        String observed = "quickjs".equals(sdkRuntimeType) ? "primjs"
                : "v8".equals(sdkRuntimeType) ? "v8" : "unknown";
        if (!"unknown".equals(actual) && !actual.equals(observed)) {
            actual = observed;
            failure = "MIZAR_ENGINE_CHANGED";
            return false;
        }
        actual = observed;
        if (!requested.equals(actual)) {
            failure = "MIZAR_ENGINE_MISMATCH";
            return false;
        }
        return true;
    }

    synchronized boolean failed() { return failure != null; }
    synchronized String failureCode() { return failure == null ? "MIZAR_ENGINE_UNAVAILABLE" : failure; }
    synchronized void retire() { retired = true; actual = "unknown"; }

    synchronized Map<String, Object> snapshot(String lynxVersion) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("mainThreadEngine", "primjs");
        result.put("requestedBackgroundEngine", requested);
        result.put("backgroundEngine", retired ? "unknown" : actual);
        result.put("engineVerified", !retired && failure == null && requested.equals(actual));
        result.put("lynxVersion", lynxVersion);
        return Collections.unmodifiableMap(result);
    }
}

