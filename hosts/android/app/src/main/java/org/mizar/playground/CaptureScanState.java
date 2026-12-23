package org.mizar.playground;

/** Main/UI and analyzer gate. Cancellation never pretends an OS picker/decoder has settled. */
final class CaptureScanState {
    private boolean cancelled, picker, decoder;
    private int generation;
    synchronized boolean beginPicker() {
        if (cancelled || picker || decoder) return false;
        picker = true; generation++; return true;
    }
    synchronized boolean pickerReturned() {
        if (!picker) return false;
        picker = false; return true;
    }
    synchronized boolean beginDecode() {
        if (cancelled || picker || decoder) return false;
        decoder = true; return true;
    }
    synchronized void decoderFinished() { decoder = false; }
    synchronized void cancel() { cancelled = true; generation++; }
    synchronized boolean pickerPending() { return picker; }
    synchronized boolean pending() { return picker || decoder; }
    synchronized boolean paused() { return cancelled || pending(); }
    synchronized int generation() { return generation; }
    synchronized boolean acceptsFrame(int version) { return !paused() && generation == version; }
}
