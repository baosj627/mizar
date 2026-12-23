package org.mizar.playground;

/** The actual recording owns its slot through Finalize AND metadata processing, even after cancellation. */
final class CaptureVideoState {
    private enum Phase { IDLE, WRITING, FINALIZING, COMPLETE }
    private Phase phase = Phase.IDLE;
    private boolean cancelled;

    boolean begin() { if (phase != Phase.IDLE || cancelled) return false; phase = Phase.WRITING; return true; }
    void cancel() { cancelled = true; }
    boolean beginFinalize() { if (phase != Phase.WRITING) return false; phase = Phase.FINALIZING; return true; }
    boolean canRegister() { return phase == Phase.FINALIZING && !cancelled; }
    void startFailed() { if (phase == Phase.WRITING) phase = Phase.COMPLETE; }
    void finishMetadata() { if (phase == Phase.FINALIZING) phase = Phase.COMPLETE; }
    boolean pending() { return phase == Phase.WRITING || phase == Phase.FINALIZING; }
}
