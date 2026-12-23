package org.mizar.playground;

/** Production asynchronous state; a logical stop is not provider/camera/photo-I/O completion. */
final class CameraPreviewState {
    final String sessionId;
    private String phase = "starting";
    private boolean providerPending, cameraPending, photoPending;
    private int workPending;
    private volatile boolean stopped; // Bounded ImageCapture output checks cancellation from its writer thread.
    CameraPreviewState(String sessionId) { this.sessionId = sessionId; }
    String phase() { return phase; }
    boolean live() { return !stopped; }
    boolean matches(String id) { return sessionId.equals(id); }
    void providerStarted() { providerPending = true; }
    void providerFinished() { providerPending = false; }
    void cameraBound() { cameraPending = true; }
    void cameraClosed() { cameraPending = false; }
    boolean beginRebind() { if(stopped||photoPending||!("previewing".equals(phase)||"recording".equals(phase)))return false;phase="starting";return true; }
    void recordingStarted() { if(!stopped)phase="recording"; }
    void workStarted() { workPending++; }
    void workFinished() { if(workPending<=0)throw new IllegalStateException("Unbalanced camera work");workPending--; }
    boolean previewReady() {
        if (stopped || !cameraPending || !"starting".equals(phase)) return false;
        phase = "previewing"; return true;
    }
    boolean beginPhoto() {
        if (stopped || photoPending || !"previewing".equals(phase)) return false;
        photoPending = true; phase = "capturing"; return true;
    }
    boolean canCommitPhoto() { return !stopped && photoPending; }
    void photoFinished() { photoPending = false; if (!stopped) phase = "previewing"; }
    boolean stop() { if (stopped) return false; stopped = true; phase = "stopping"; return true; }
    boolean physicalPending() { return providerPending || cameraPending || photoPending || workPending!=0; }
    boolean settled(boolean permissionPending, boolean partialFilePending) {
        return stopped && !physicalPending() && !permissionPending && !partialFilePending;
    }
}
