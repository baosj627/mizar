package org.mizar.playground;

/** 隐私同意的纯状态机：不引用 Android、Lynx、网络或业务存储。 */
final class MizarPrivacyDecision {
    // SharedPreferences.commit(false) 也可能先改变进程内存；本版本失败后同进程重建仍必须关闭。
    private static final java.util.Set<String> FAILED_VERSIONS = java.util.Collections.synchronizedSet(new java.util.HashSet<String>());
    interface Store { String read(); boolean write(String version); }
    enum Phase { PENDING, ALLOWED, REFUSED, FAILED, DISPOSED }
    private final String version;
    private final Store store;
    private Phase phase;
    private boolean claimed;
    MizarPrivacyDecision(boolean enabled, String version, Store store) {
        this.version = version; this.store = store;
        if (!enabled) { phase = Phase.ALLOWED; return; }
        if (version == null || version.isEmpty() || version.length() > 64 || store == null) { phase = Phase.FAILED; return; }
        if (FAILED_VERSIONS.contains(version)) { phase = Phase.FAILED; return; }
        try { phase = version.equals(store.read()) ? Phase.ALLOWED : Phase.PENDING; }
        catch (RuntimeException unreadable) { FAILED_VERSIONS.add(version); phase = Phase.FAILED; }
    }
    synchronized Phase phase() { return phase; }
    synchronized boolean accept() {
        if (phase != Phase.PENDING) return false;
        if (FAILED_VERSIONS.contains(version)) { phase = Phase.FAILED; return false; }
        try {
            // commit 必须完成且回读版本一致，持久化失败绝不能仅凭内存状态放行。
            if (!store.write(version) || !version.equals(store.read())) { FAILED_VERSIONS.add(version); phase = Phase.FAILED; return false; }
            phase = Phase.ALLOWED; return true;
        } catch (RuntimeException unwritable) { FAILED_VERSIONS.add(version); phase = Phase.FAILED; return false; }
    }
    synchronized boolean claimLaunch() {
        if (FAILED_VERSIONS.contains(version)) { phase = Phase.FAILED; return false; }
        if (phase != Phase.ALLOWED || claimed) return false;
        claimed = true; return true;
    }
    synchronized void refuse() { if (phase == Phase.PENDING || phase == Phase.FAILED) phase = Phase.REFUSED; }
    synchronized void dispose() { phase = Phase.DISPOSED; }
}
