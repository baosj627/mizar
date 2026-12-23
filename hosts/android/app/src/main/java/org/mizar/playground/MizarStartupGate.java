package org.mizar.playground;

/** Main-thread startup receipt state. No OTA journal mutation and no synthetic frame proof. */
final class MizarStartupGate {
    private Object owner;
    private long generation;
    private boolean loaded, firstScreen, frontendReady, previewReady, previewSettled, drawn, otaRendered, failed, settled, disposed;

    long start(Object nextOwner, boolean waitForOta) {
        if (disposed || nextOwner == null) return generation;
        owner = nextOwner; generation++;
        loaded = firstScreen = frontendReady = previewReady = previewSettled = drawn = failed = settled = false;
        otaRendered = !waitForOta;
        return generation;
    }
    long generation() { return generation; }
    boolean current(Object candidate, long token) { return !disposed && candidate != null && owner == candidate && generation == token; }
    private boolean accepting(Object candidate) { return current(candidate, generation) && !failed && !settled; }
    boolean loaded(Object candidate) { if (!accepting(candidate)) return false; loaded = true; return true; }
    boolean firstScreen(Object candidate) { if (!accepting(candidate)) return false; firstScreen = true; return true; }
    boolean frontendReady(Object candidate) { if (!accepting(candidate)) return false; frontendReady = true; return true; }
    boolean previewReady(Object candidate) { if (!accepting(candidate)) return false; previewReady = true; return true; }
    boolean previewSettled(Object candidate) { return current(candidate, generation) && (previewSettled || settled) && !failed; }
    boolean otaRendered(Object candidate) { if (!accepting(candidate)) return false; otaRendered = true; return true; }
    boolean canObserve(Object candidate, long token) { return current(candidate, token) && !failed && !settled && loaded && firstScreen && (frontendReady || previewReady); }
    boolean drawn(Object candidate, long token) { if (!canObserve(candidate, token)) return false; drawn = true; return true; }
    boolean canReveal(Object candidate, long token, boolean foreground) { return canObserve(candidate, token) && frontendReady && drawn && otaRendered && foreground; }
    // 首屏占位只允许移除遮罩，不完成业务启动门禁，也不绕过 OTA 确认。
    boolean canPreview(Object candidate, long token, boolean foreground) { return canObserve(candidate, token) && previewReady && !previewSettled && drawn && foreground; }
    boolean previewed(Object candidate, long token, boolean foreground) { if (!canPreview(candidate, token, foreground)) return false; previewSettled = true; return true; }
    boolean revealed(Object candidate, long token, boolean foreground) { if (!canReveal(candidate, token, foreground)) return false; settled = true; return true; }
    boolean failed(Object candidate, long token) { if (!current(candidate, token) || failed || settled) return false; failed = true; return true; }
    boolean settled(Object candidate) { return current(candidate, generation) && settled && !failed; }
    // 仅超时时读取；不记录 URL、页面内容、账号或设备信息。
    String readinessSummary() {
        return "loaded=" + loaded + " firstScreen=" + firstScreen + " frontendReady=" + frontendReady
                + " previewReady=" + previewReady + " drawn=" + drawn + " otaRendered=" + otaRendered;
    }
    void dispose() { if (disposed) return; disposed = true; generation++; owner = null; }
}
